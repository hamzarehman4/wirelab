import { readJson, route } from "../../../lib/api";
import { modelToAsk } from "../../../lib/ai/connections";
import { ASSISTANT_LIMITS, askAssistant } from "../../../lib/assistant";
import { LabError } from "../../../lib/errors";
import { getProject } from "../../../lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const sse = (payload) => `data: ${JSON.stringify(payload)}\n\n`;

/**
 * POST { projectId, message, model?: { connection, model }, history?, selection?, activeFile?, serial?,
 *        now?: { level, compile[], running, seconds, readings[], problems[] } }
 * Streams server-sent events: { type: "delta", text } while the answer is written, then
 * { type: "done", text, code[], circuit, notes[], model } or { type: "error", error, settings }, where
 * `settings` means the fix is in AI settings. The project
 * is read from the database (the editor saves first), so the assistant always sees what's stored.
 */
export const POST = route(async (request, db) => {
  const body = await readJson(request, 200_000);
  const message = String(body.message || "").trim();
  if (!message) throw new LabError(400, "Ask a question first.");
  if (message.length > ASSISTANT_LIMITS.messageChars) throw new LabError(400, `Keep questions under ${ASSISTANT_LIMITS.messageChars} characters.`);
  const model = await modelToAsk(db, body.model);
  const project = await getProject(db, body.projectId);

  const encoder = new TextEncoder();
  const stop = new AbortController();
  request.signal?.addEventListener("abort", () => stop.abort(), { once: true });
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload) => {
        try {
          controller.enqueue(encoder.encode(sse(payload)));
        } catch {
          /* client went away */
        }
      };
      try {
        const out = await askAssistant({
          project,
          message,
          history: body.history,
          selection: body.selection,
          activeFile: body.activeFile,
          serial: body.serial,
          now: body.now,
          model,
          signal: stop.signal,
          onText: (text) => send({ type: "delta", text })
        });
        send({ type: "done", text: out.text, code: out.code, circuit: out.circuit, notes: out.notes, model: out.model });
      } catch (e) {
        if (!(e instanceof LabError) && !stop.signal.aborted) console.warn("[assistant] failed:", e?.message || e);
        send({ type: "error", error: e instanceof LabError ? e.message : "The assistant couldn't answer just now. Please try again.", settings: ["KEY", "NOT_FOUND", "UNREACHABLE"].includes(e?.extra?.code) });
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      stop.abort();
    }
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" } });
});
