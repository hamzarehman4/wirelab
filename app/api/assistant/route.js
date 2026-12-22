import { readJson, route } from "../../../lib/api";
import { ASSISTANT_LIMITS, askAssistant, assistantConfig } from "../../../lib/assistant";
import { LabError } from "../../../lib/errors";
import { getProject } from "../../../lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const sse = (payload) => `data: ${JSON.stringify(payload)}\n\n`;

/** GET → { ok, configured, model }: whether an AI model is set up (AI_BASE_URL + AI_MODEL). */
export const GET = route(async () => {
  const cfg = assistantConfig();
  return Response.json({ ok: true, configured: Boolean(cfg), model: cfg?.model || null });
});

/**
 * POST { projectId, message, history?, selection?, activeFile?, serial? }
 * Streams server-sent events: { type: "delta", text } while the answer is written, then
 * { type: "done", text, code[], circuit, notes[], model } or { type: "error", error }. The project
 * is read from the database (the editor saves first), so the assistant always sees what's stored.
 */
export const POST = route(async (request, db) => {
  const body = await readJson(request, 200_000);
  const message = String(body.message || "").trim();
  if (!message) throw new LabError(400, "Ask a question first.");
  if (message.length > ASSISTANT_LIMITS.messageChars) throw new LabError(400, `Keep questions under ${ASSISTANT_LIMITS.messageChars} characters.`);
  const model = assistantConfig();
  if (!model) throw new LabError(400, "The assistant needs an AI model. Set AI_BASE_URL and AI_MODEL in .env, then restart the Lab.", { code: "NO_LLM" });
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
          model,
          signal: stop.signal,
          onText: (text) => send({ type: "delta", text })
        });
        send({ type: "done", text: out.text, code: out.code, circuit: out.circuit, notes: out.notes, model: out.model });
      } catch (e) {
        if (!(e instanceof LabError) && !stop.signal.aborted) console.warn("[assistant] failed:", e?.message || e);
        send({ type: "error", error: e instanceof LabError ? e.message : "The assistant couldn't answer just now. Please try again." });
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
