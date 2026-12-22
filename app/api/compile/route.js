import { readJson, route } from "../../../lib/api";
import { COMPILE_LIMITS, RUN_BOARDS, callCompiler, compileConfig, compilerHealth, sourceFiles } from "../../../lib/compile";
import { LabError } from "../../../lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET → { ok, configured, ready }: whether sketches can be compiled right now. */
export const GET = route(async () => {
  const cfg = compileConfig();
  if (!cfg) return Response.json({ ok: true, configured: false, ready: false });
  const health = await compilerHealth(cfg);
  return Response.json({ ok: true, configured: true, ready: health.ready });
});

/**
 * POST { board, files[] } → { ok: true, hex, size, warnings[], cached }
 *                         | { ok: false, errors[], warnings[], log }   (the sketch has errors)
 *                         | { ok: false, error }                      (couldn't compile)
 * Compiles what's in the editor; it may not be saved yet.
 */
export const POST = route(async (request) => {
  const cfg = compileConfig();
  if (!cfg) throw new LabError(503, "Compiling isn't set up yet on this server.", { code: "NOT_CONFIGURED" });
  const body = await readJson(request, COMPILE_LIMITS.bodyBytes);
  const board = Object.hasOwn(RUN_BOARDS, body.board) ? RUN_BOARDS[body.board] : null;
  if (!board) throw new LabError(400, "Running code on screen works with the Arduino Uno and Nano for now.");
  const files = sourceFiles(body.files);
  if (!files.some((f) => /\.ino$/i.test(f.name))) throw new LabError(400, "Add a .ino sketch file first.");
  return Response.json(await callCompiler(cfg, { board, files }));
});
