/**
 * Reading the AI assistant's reply. The model may propose changes only inside two kinds of fenced
 * blocks; everything it proposes is checked against the registry and the current circuit here,
 * and the user reviews it before anything changes:
 *
 *   ```cpp file=sketch.ino            full new contents of a project file
 *   ...
 *   ```
 *   ```lab-circuit                parts to add, pins to connect, parts to remove
 *   { "add": [...], "connect": [...], "remove": [...] }
 *   ```
 *
 * Smaller models often forget the labels, so one whole sketch, or circuit JSON, without its label is
 * understood too.
 */

import { FILE_NAME_RE } from "./constants.js";
import { cleanProperties, getComponentDef } from "./components.js";
import { parsePinRef } from "./schema.js";

const FENCE_RE = /```[ \t]*([^\n`]*)\n([\s\S]*?)```/g;
const NAMED_RE = /(?:^|\s)(?:file|filename|title|name)\s*=\s*["']?([^\s"']+)/i;
const REF_RE = /^[a-z][a-z0-9_]{0,19}$/i;
const MAX_ADD = 20;
const MAX_CONNECT = 60;

const isWholeSketch = (code) => /\bvoid\s+setup\s*\(/.test(code) && /\bvoid\s+loop\s*\(/.test(code);

/**
 * The file a block is for: "cpp file=sketch.ino". A bare "cpp sketch.ino" often only says where a
 * few lines belong, so it counts when the block is a whole sketch.
 */
function fileOf(info, body) {
  const named = info.match(NAMED_RE)?.[1];
  return named || (isWholeSketch(body) && info.trim().split(/\s+/).find((w) => FILE_NAME_RE.test(w))) || "";
}

/** "// ... rest of the code stays the same": applying this would delete the user's code. */
const LEFT_OUT_RE = /(?:\/\/|\/\*)[^\n]*(?:\.{3}|…)[^\n]*\b(?:rest|remaining|existing|previous|unchanged|same|other)\b|(?:\/\/|\/\*)[^\n]*\b(?:rest of (?:the|your)|(?:existing|remaining) code|unchanged|same as before)\b[^\n]*(?:\.{3}|…)/i;

function readCircuitJson(body) {
  for (const text of [body, body.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1")]) {
    try {
      const raw = JSON.parse(text);
      if (raw && typeof raw === "object") return raw;
    } catch {
      /* try the tidied text */
    }
  }
  return null;
}
/** The model sees files with line numbers ("12| code"); some copy them into their answer. */
function withoutNumbers(body) {
  const lines = body.trimEnd().split("\n");
  return lines.every((l, i) => new RegExp(`^\\s*${i + 1}\\|`).test(l)) ? lines.map((l) => l.replace(/^\s*\d+\| ?/, "")).join("\n") : body;
}

const looksLikePatch = (raw) => Boolean(raw) && ["add", "connect", "remove"].some((k) => Array.isArray(raw[k]));

/**
 * @param {string} reply   raw model output
 * @param {any} circuit    the project's current circuit (to check pins against)
 * @param {{ files?: Array<{ name: string, content: string }>, activeFile?: string }} [project]
 */
export function parseAssistantReply(reply, circuit, { files = [], activeFile = "" } = {}) {
  const notes = [];
  const source = String(reply || "");
  /** @type {Array<{ file: string; content: string; leftOut?: boolean }>} */
  const code = [];
  let patch = null;

  const sketches = [...source.matchAll(FENCE_RE)].filter(([, info, body]) => isWholeSketch(body) && !fileOf(info, body));
  const mainSketch = /\.ino$/i.test(activeFile) ? activeFile : files.find((f) => /\.ino$/i.test(f.name))?.name || "sketch.ino";

  const text = source.replace(FENCE_RE, (whole, info, body) => {
    const lang = info.trim().split(/\s+/)[0].toLowerCase();
    let file = fileOf(info, body);
    // Two whole sketches without names are two examples; one is the change that was asked for.
    if (!file && sketches.length === 1 && isWholeSketch(body)) file = mainSketch;
    if (file) {
      if (!FILE_NAME_RE.test(file)) {
        notes.push(`Ignored a code suggestion for "${file.slice(0, 60)}" — not an allowed file name.`);
        return "";
      }
      if (code.some((c) => c.file === file)) return "";
      const content = `${withoutNumbers(body).replace(/\s+$/, "")}\n`;
      if (files.find((f) => f.name === file)?.content.trimEnd() === content.trimEnd()) {
        notes.push(`${file} already looks like the suggested code.`);
        return "";
      }
      code.push({ file, content, ...(LEFT_OUT_RE.test(content) ? { leftOut: true } : {}) });
      return "";
    }
    const labelled = lang === "lab-circuit";
    const raw = labelled || lang === "json" || lang === "" ? readCircuitJson(body) : null;
    if (!labelled && !looksLikePatch(raw)) return whole;
    if (patch) return "";
    if (!raw) {
      notes.push("The suggested circuit change couldn't be read, so it was left out.");
      return "";
    }
    patch = checkPatch(raw, circuit);
    if (!patch.add.length && !patch.connect.length && !patch.remove.length) {
      notes.push(...patch.problems);
      patch = null;
    }
    return "";
  });

  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), code, circuit: patch, notes };
}

/** Keep only valid, existing things in a proposed circuit change. */
export function checkPatch(raw, circuit) {
  const problems = [];
  const existing = new Map((circuit?.components || []).map((c) => [c.id, getComponentDef(c.type)]));
  const add = [];
  const refs = new Map();
  for (const item of (Array.isArray(raw?.add) ? raw.add : []).slice(0, MAX_ADD)) {
    const def = getComponentDef(String(item?.type || ""));
    const ref = String(item?.ref || "");
    if (!def || def.category === "microcontrollers" && [...existing.values()].some((d) => d?.category === "microcontrollers")) {
      problems.push(def ? `Skipped adding a second board (${def.name}).` : `Unknown part "${String(item?.type || "").slice(0, 40)}" skipped.`);
      continue;
    }
    if (!REF_RE.test(ref) || refs.has(ref) || existing.has(ref)) {
      problems.push(`Part reference "${ref.slice(0, 20)}" is missing or already used.`);
      continue;
    }
    refs.set(ref, def);
    add.push({ ref, type: def.type, label: String(item?.label || "").slice(0, 60), properties: cleanProperties(def, item?.properties) });
  }
  const pinOk = (ref) => {
    const r = parsePinRef(ref);
    if (!r) return false;
    const def = refs.get(r.inst) || existing.get(r.inst);
    return Boolean(def?.pinById.has(r.pin));
  };
  const connect = [];
  const seen = new Set();
  for (const k of (Array.isArray(raw?.connect) ? raw.connect : []).slice(0, MAX_CONNECT)) {
    const from = String(k?.from || "");
    const to = String(k?.to || "");
    if (!pinOk(from) || !pinOk(to) || from === to) {
      problems.push(`Connection ${from.slice(0, 40)} → ${to.slice(0, 40)} skipped (unknown pin).`);
      continue;
    }
    const key = [from, to].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    connect.push({ from, to });
  }
  const remove = (Array.isArray(raw?.remove) ? raw.remove : []).map(String).filter((id) => existing.has(id) && existing.get(id)?.category !== "microcontrollers");
  return { add, connect, remove, problems, summary: String(raw?.summary || "").slice(0, 200) };
}
