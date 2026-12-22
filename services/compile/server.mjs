/**
 * WireLab — compile service.
 *
 * Turns a Lab sketch into an Intel HEX file with the official arduino-cli, for the in-browser
 * virtual board (and for uploads). Only the Lab's own server calls it: every compile request must carry the
 * shared secret in COMPILE_TOKEN. No npm dependencies.
 *
 *   GET  /health   → { ok, ready, boards, cli, queue }
 *   POST /compile  { board: "uno" | "nano", files: [{ name, content }] }
 *                  → { ok: true, hex, size: { flash, flashMax, ram, ramMax }, warnings[], log, cached }
 *                  | { ok: false, errors: [{ file, line, column, message }], warnings[], log }
 *
 * Safety: in the container the compiler runs as a separate unprivileged user (COMPILE_UID) with a
 * minimal environment (no secrets), one build at a time, under a time limit, in a throw-away folder. Sketches can't include files by
 * absolute or parent paths, computed #include, or embed files with .incbin / #embed — so code can't
 * read anything on the server. Compiling never runs the student's code.
 */

import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { chown, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT) || 10000;
const TOKEN = process.env.COMPILE_TOKEN || "";
const CLI = process.env.ARDUINO_CLI || "arduino-cli";
const WORK = process.env.COMPILE_WORK_DIR || path.join(os.tmpdir(), "wirelab-compile");
// In the container the server runs as root and every compile runs as this separate, unprivileged
// user — so a compile can't read the server's environment (where COMPILE_TOKEN lives).
const RUN_AS = process.env.COMPILE_UID && process.getuid?.() === 0 ? { uid: Number(process.env.COMPILE_UID), gid: Number(process.env.COMPILE_GID || process.env.COMPILE_UID) } : null;

export const BOARDS = {
  uno: { fqbn: "arduino:avr:uno", flashMax: 32256, ramMax: 2048 },
  nano: { fqbn: "arduino:avr:nano", flashMax: 30720, ramMax: 2048 }
};

export const LIMITS = {
  bodyBytes: 700_000,
  files: 20,
  fileBytes: 200 * 1024,
  totalBytes: 600 * 1024,
  timeoutMs: 60_000,
  queue: 6,
  cacheEntries: 200,
  logChars: 20_000
};

const FILE_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}\.(ino|h|hpp|cpp|c)$/;

/* ───────────── checks on the source ───────────── */

/** Why a sketch can't be compiled here (null if it can). */
export function unsafeSource(files) {
  for (const f of files) {
    const src = f.content;
    for (const m of src.matchAll(/^[ \t]*#[ \t]*(include|include_next|import)\b[ \t]*(.*)$/gm)) {
      const arg = m[2].trim();
      const q = /^[<"]([^>"]*)[>"]/.exec(arg);
      if (!q) return `${f.name}: #${m[1]} must name a file in "quotes" or <brackets>.`;
      const p = q[1];
      if (p.startsWith("/") || p.startsWith("\\") || /^[A-Za-z]:/.test(p) || p.includes("..") || p.startsWith("~")) {
        return `${f.name}: #include "${p}" points outside the sketch. Include libraries by name, like <Servo.h>.`;
      }
    }
    if (/^[ \t]*#[ \t]*embed\b/m.test(src)) return `${f.name}: #embed isn't allowed here.`;
    // Assembler directives that pull in other files.
    if (/\.(incbin|include)\b/i.test(src)) return `${f.name}: .incbin / .include isn't allowed here.`;
  }
  return null;
}

/** Normalise and validate the request's files; returns { main, files } or throws a message. */
export function prepareFiles(input) {
  if (!Array.isArray(input) || !input.length) throw new Error("Add a sketch file first.");
  if (input.length > LIMITS.files) throw new Error(`Up to ${LIMITS.files} files.`);
  let total = 0;
  const names = new Set();
  const files = [];
  for (const f of input) {
    const name = String(f?.name || "");
    const content = typeof f?.content === "string" ? f.content : "";
    if (!/\.(ino|h|hpp|cpp|c)$/i.test(name)) continue; // notes, txt: not part of the build
    if (!FILE_RE.test(name)) throw new Error(`File name "${name.slice(0, 64)}" isn't allowed.`);
    if (names.has(name.toLowerCase())) throw new Error(`Duplicate file "${name}".`);
    names.add(name.toLowerCase());
    const bytes = Buffer.byteLength(content);
    if (bytes > LIMITS.fileBytes) throw new Error(`"${name}" is too large.`);
    total += bytes;
    files.push({ name, content });
  }
  if (total > LIMITS.totalBytes) throw new Error("The sketch is too large.");
  const ino = files.filter((f) => f.name.toLowerCase().endsWith(".ino"));
  if (!ino.length) throw new Error("Add a .ino sketch file.");
  // arduino-cli needs the main file named after its folder: the first .ino becomes sketch.ino.
  const main = ino[0];
  return { main: main.name, files };
}

/* ───────────── compiler output ───────────── */

const DIAG_RE = /^(.+?):(\d+):(?:(\d+):)? (fatal error|error|warning): (.*)$/;

/**
 * Turn gcc / arduino-cli output into [{ file, line, column, message, severity }] using the Lab's
 * file names, and a log with server paths removed.
 */
export function parseDiagnostics(text, { sketchDir, realDir, main }) {
  const out = [];
  const nameOf = (p) => {
    const base = path.basename(p);
    if (p.startsWith(`${sketchDir}/`) || (realDir && p.startsWith(`${realDir}/`))) return base === "sketch.ino" ? main : base;
    return null; // a library or core file: keep the message, but not the server path
  };
  for (const line of String(text || "").split("\n")) {
    const m = DIAG_RE.exec(line.trim());
    if (!m) continue;
    const file = nameOf(m[1]);
    out.push({
      file: file || path.basename(m[1]),
      inSketch: Boolean(file),
      line: Number(m[2]),
      column: m[3] ? Number(m[3]) : null,
      severity: m[4] === "warning" ? "warning" : "error",
      message: m[5]
    });
  }
  return out;
}

export function cleanLog(text, { sketchDir, realDir, main }) {
  let s = String(text || "");
  for (const d of [realDir, sketchDir]) {
    if (!d) continue;
    s = s.split(`${d}/sketch.ino`).join(main);
    s = s.split(`${d}/`).join("");
  }
  // Any other absolute path (core, libraries, temp folders) → just its file name.
  s = s.replace(/(?:\/[\w.+@-]+){2,}\/([\w.+@-]+)/g, "$1");
  return s.length > LIMITS.logChars ? `${s.slice(0, LIMITS.logChars)}\n…` : s;
}

/* ───────────── running arduino-cli ───────────── */

function run(args, { timeoutMs = LIMITS.timeoutMs, cwd, tmp } = {}) {
  return new Promise((resolve) => {
    // Minimal environment: no COMPILE_TOKEN or anything else from the host.
    const env = {
      PATH: process.env.PATH,
      HOME: process.env.COMPILE_HOME || process.env.HOME || os.tmpdir(),
      LANG: "C.UTF-8",
      // ctags (prototype generation) needs a temp folder; each compile gets its own.
      TMPDIR: tmp || os.tmpdir()
    };
    for (const k of ["ARDUINO_DIRECTORIES_DATA", "ARDUINO_DIRECTORIES_USER", "ARDUINO_DIRECTORIES_DOWNLOADS", "ARDUINO_BUILD_CACHE_PATH"]) if (process.env[k]) env[k] = process.env[k];
    const child = spawn(CLI, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"], ...(RUN_AS || {}) });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      if (stdout.length < 2_000_000) stdout += d;
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < 2_000_000) stderr += d;
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(e.message), timedOut });
    });
  });
}

/** Sizes from arduino-cli's JSON (bytes used and available). */
function sizesFrom(json, board) {
  const sec = json?.builder_result?.executable_sections_size || [];
  const text = sec.find((s) => s.name === "text");
  const data = sec.find((s) => s.name === "data");
  return { flash: text?.size ?? null, flashMax: text?.max_size ?? board.flashMax, ram: data?.size ?? null, ramMax: data?.max_size ?? board.ramMax };
}

export async function compile({ board, files }) {
  const b = BOARDS[board];
  if (!b) return { status: 400, body: { ok: false, error: "Running code on screen works with the Uno and Nano for now." } };
  let prepared;
  try {
    prepared = prepareFiles(files);
  } catch (e) {
    return { status: 400, body: { ok: false, error: e.message } };
  }
  const unsafe = unsafeSource(prepared.files);
  if (unsafe) return { status: 400, body: { ok: false, error: unsafe } };

  await mkdir(WORK, { recursive: true });
  const dir = await mkdtemp(path.join(WORK, "job-"));
  const sketchDir = path.join(dir, "sketch");
  const outDir = path.join(dir, "out");
  const buildDir = path.join(dir, "build");
  const tmpDir = path.join(dir, "tmp");
  try {
    await mkdir(sketchDir);
    await mkdir(tmpDir);
    for (const f of prepared.files) await writeFile(path.join(sketchDir, f.name === prepared.main ? "sketch.ino" : f.name), f.content);
    if (RUN_AS) {
      await mkdir(outDir);
      await mkdir(buildDir);
      for (const p of [dir, sketchDir, outDir, buildDir, tmpDir, ...prepared.files.map((f) => path.join(sketchDir, f.name === prepared.main ? "sketch.ino" : f.name))]) await chown(p, RUN_AS.uid, RUN_AS.gid);
    }
    const res = await run(["compile", "--fqbn", b.fqbn, "--build-path", buildDir, "--output-dir", outDir, "--warnings", "default", "--json", sketchDir], { tmp: tmpDir });
    const ctx = { sketchDir, realDir: await realpath(sketchDir).catch(() => null), main: prepared.main };
    if (res.timedOut) return { status: 200, body: { ok: false, errors: [{ file: prepared.main, line: null, column: null, message: "Compiling took too long and was stopped.", severity: "error" }], warnings: [], log: "" } };
    let json = null;
    try {
      json = JSON.parse(res.stdout);
    } catch {
      /* not JSON: arduino-cli itself failed */
    }
    const raw = `${json?.compiler_out || ""}${json?.compiler_err || ""}${json ? "" : res.stdout}${res.stderr}`;
    const diags = parseDiagnostics(raw, ctx);
    const log = cleanLog(raw, ctx);
    const warnings = diags.filter((d) => d.severity === "warning");
    if (res.code !== 0 || !json?.success) {
      const errors = diags.filter((d) => d.severity === "error");
      if (!errors.length) {
        // Not a problem in the sketch (a missing library is, and comes with a message): the tool itself failed.
        const detail = cleanLog(json?.error || res.stderr || res.stdout || "", ctx).trim();
        if (/No such file or directory|not found|undefined reference|multiple definition/i.test(raw)) {
          errors.push({ file: prepared.main, line: null, column: null, message: detail.split("\n").slice(-3).join(" ") || "The sketch didn't compile.", severity: "error" });
        } else {
          console.error("[compile] arduino-cli failed:", detail.slice(0, 2000));
          return { status: 503, body: { ok: false, error: "The compiler couldn't run just now. Try again in a minute." } };
        }
      }
      return { status: 200, body: { ok: false, errors, warnings, log } };
    }
    const hex = await readFile(path.join(outDir, "sketch.ino.hex"), "utf8");
    return { status: 200, body: { ok: true, hex, size: sizesFrom(json, b), warnings, log } };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/* ───────────── queue + cache ───────────── */

const cache = new Map(); // key → body (most recent last)
let busy = false;
const waiting = [];

export async function compileQueued(req) {
  const key = createHash("sha256").update(JSON.stringify([req.board, (req.files || []).map((f) => [f?.name, f?.content])])).digest("hex");
  if (cache.has(key)) {
    const body = cache.get(key);
    cache.delete(key);
    cache.set(key, body);
    return { status: 200, body: { ...body, cached: true } };
  }
  if (busy && waiting.length >= LIMITS.queue) return { status: 503, body: { ok: false, error: "The compiler is busy. Try again in a few seconds." } };
  if (busy) await new Promise((resolve) => waiting.push(resolve));
  busy = true;
  try {
    const out = await compile(req);
    // Only real results are kept: a successful build, or errors the sketch itself caused.
    if (out.status === 200 && (out.body.ok || out.body.errors?.length)) {
      cache.set(key, out.body);
      if (cache.size > LIMITS.cacheEntries) cache.delete(cache.keys().next().value);
    }
    return { status: out.status, body: { ...out.body, cached: false } };
  } finally {
    busy = false;
    waiting.shift()?.();
  }
}

/* ───────────── HTTP ───────────── */

function authorised(req) {
  if (!TOKEN) return false; // not configured → nobody compiles
  const got = Buffer.from(String(req.headers.authorization || "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(TOKEN);
  return got.length === want.length && timingSafeEqual(got, want);
}

const send = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

let ready = false;
let cliVersion = null;

async function warmUp() {
  const v = await run(["version", "--json"], { timeoutMs: 20_000 });
  try {
    cliVersion = JSON.parse(v.stdout).VersionString || null;
  } catch {
    cliVersion = null;
  }
  // First build of the core takes the longest; do it before students wait for it. Ready only if it worked.
  const out = await compileQueued({ board: "uno", files: [{ name: "warm.ino", content: "void setup() {}\nvoid loop() {}\n" }] });
  ready = out.status === 200 && out.body.ok === true;
  if (!ready) console.error("[compile] warm-up compile failed — check the image:", JSON.stringify(out.body).slice(0, 500));
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && (req.url === "/health" || req.url === "/")) {
        return send(res, 200, { ok: true, ready, boards: Object.keys(BOARDS), cli: cliVersion, queue: waiting.length + (busy ? 1 : 0), configured: Boolean(TOKEN) });
      }
      if (req.method === "POST" && req.url === "/compile") {
        if (!authorised(req)) return send(res, 401, { ok: false, error: "Not allowed." });
        let size = 0;
        const chunks = [];
        for await (const c of req) {
          size += c.length;
          if (size > LIMITS.bodyBytes) return send(res, 413, { ok: false, error: "The sketch is too large." });
          chunks.push(c);
        }
        let body;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return send(res, 400, { ok: false, error: "Invalid request." });
        }
        const out = await compileQueued({ board: body.board, files: body.files });
        return send(res, out.status, out.body);
      }
      return send(res, 404, { ok: false, error: "Not found." });
    } catch (e) {
      console.error("[compile] request failed:", e?.message || e);
      return send(res, 500, { ok: false, error: "The compiler failed. Try again." });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => {
    console.log(`[compile] listening on ${PORT}${TOKEN ? "" : " (COMPILE_TOKEN not set: compiles refused)"}`);
    warmUp().catch((e) => console.error("[compile] warm-up failed:", e?.message || e));
  });
}
