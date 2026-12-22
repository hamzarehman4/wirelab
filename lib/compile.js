/**
 * Compiling sketches for the virtual board: the call to the compile service (services/compile).
 * Server only — COMPILE_TOKEN never reaches the browser.
 *
 * Env: COMPILE_URL (e.g. http://localhost:10000) and COMPILE_TOKEN. Without both, compiling is
 * reported as "not set up yet" and everything else keeps working.
 */
import { LAB_RUN_BOARDS } from "./constants.js";
import { LabError } from "./errors.js";

export const COMPILE_LIMITS = {
  // Leaves headroom under the route's 60 s limit.
  timeoutMs: 52_000,
  bodyBytes: 650_000
};

/** Lab board → compile service board. Only these can run on screen for now. */
export const RUN_BOARDS = LAB_RUN_BOARDS;

export function compileConfig() {
  const url = String(process.env.COMPILE_URL || "").trim().replace(/\/+$/, "");
  const token = String(process.env.COMPILE_TOKEN || "").trim();
  return url && token ? { url, token } : null;
}

/** Only source files go to the compiler; notes stay behind. */
export function sourceFiles(files) {
  return (Array.isArray(files) ? files : [])
    .filter((f) => f && typeof f.name === "string" && typeof f.content === "string" && /\.(ino|h|hpp|c|cpp)$/i.test(f.name))
    .map((f) => ({ name: f.name, content: f.content }));
}

/**
 * Send a sketch to the compile service.
 * @returns {Promise<{ ok: boolean, hex?: string, size?: any, errors?: any[], warnings?: any[], log?: string, cached?: boolean, error?: string }>}
 */
export async function callCompiler(cfg, { board, files }, { fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(`${cfg.url}/compile`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.token}` },
      body: JSON.stringify({ board, files }),
      signal: AbortSignal.timeout(COMPILE_LIMITS.timeoutMs),
      cache: "no-store"
    });
  } catch (e) {
    const timeout = e?.name === "TimeoutError" || e?.name === "AbortError";
    throw new LabError(503, timeout ? "The compiler took too long — it may still be starting up. Try again in a minute." : "Couldn't reach the compiler. Try again in a minute.");
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 401) {
    console.warn("[compile] the compile service refused the token — check COMPILE_TOKEN");
    throw new LabError(503, "Compiling isn't available right now.");
  }
  if (res.status === 400 && body?.error) throw new LabError(400, body.error);
  if (res.status === 503) throw new LabError(503, body?.error || "The compiler is busy. Try again in a few seconds.");
  if (!res.ok || !body) {
    // A proxy in front of the service answers with an HTML page while it's down or restarting.
    throw new LabError(503, "The compiler is starting up. Try again in a minute.");
  }
  return {
    ok: Boolean(body.ok),
    hex: body.ok ? String(body.hex || "") : undefined,
    size: body.size || null,
    errors: Array.isArray(body.errors) ? body.errors.slice(0, 50) : [],
    warnings: Array.isArray(body.warnings) ? body.warnings.slice(0, 50) : [],
    log: typeof body.log === "string" ? body.log.slice(0, 20_000) : "",
    cached: Boolean(body.cached)
  };
}

/** Whether the service is up and ready. Never throws. */
export async function compilerHealth(cfg, { fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(`${cfg.url}/health`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    const body = await res.json();
    return { reachable: true, ready: Boolean(body?.ready) };
  } catch {
    return { reachable: false, ready: false };
  }
}
