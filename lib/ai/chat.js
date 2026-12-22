/**
 * Talking to an AI provider (server only): list its models, stream one answer. A `model` here is
 * { api, url, apiKey, model, name } — see lib/ai/connections.js. Three dialects: OpenAI's chat
 * completions, spoken by nearly every provider; Anthropic's Messages; and Ollama's own chat, the
 * only one where Ollama can be told how much room to give (it silently drops what doesn't fit).
 */
import { existsSync } from "node:fs";
import { LabError } from "../errors.js";

const ANTHROPIC_VERSION = "2026-10-21";
const ANSWER_TOKENS = 32_000; // Anthropic wants a limit; its thinking counts towards it
const LIST_MS = 15_000;
// A model on this computer may read for minutes before its first word. Node itself gives up at 300 s.
const IDLE_MS = { ollama: 290_000 };

/**
 * Inside a container, "localhost" is the container itself, never what someone typing Ollama's
 * address means. docker-compose.yml gives this computer the name host.docker.internal.
 */
export function reachable(url, inDocker = existsSync("/.dockerenv")) {
  return inDocker ? url.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i, "$1host.docker.internal") : url;
}

function headers({ api, apiKey }) {
  if (api === "anthropic") return { "anthropic-version": ANTHROPIC_VERSION, ...(apiKey ? { "x-api-key": apiKey } : {}) };
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

/** What the provider said went wrong: one line, never with the key in it. */
function providerMessage(text, apiKey) {
  let message = "";
  try {
    const body = JSON.parse(text);
    const err = (Array.isArray(body) ? body[0] : body)?.error;
    message = typeof err === "string" ? err : err?.message || "";
  } catch {
    /* not JSON: nothing worth showing */
  }
  message = String(message).replace(/\s+/g, " ").trim();
  if (apiKey) message = message.replaceAll(apiKey, "…");
  return message.length > 220 ? `${message.slice(0, 220)}…` : message;
}

/** A provider's refusal, in words that say what to do about it. */
function refused(model, status, text = "") {
  const who = model.name;
  const said = providerMessage(text, model.apiKey);
  const quote = said ? ` It said: ${said}` : "";
  const code = text.match(/"code"\s*:\s*"(\w+)"/)?.[1];
  if (status === 401 || (status === 400 && /api.?key/i.test(said))) return new LabError(502, `${who} refused the key. Check it in AI settings.`, { code: "KEY" });
  if (status === 402 || code === "insufficient_quota") return new LabError(502, `Your ${who} account has no credit left for this.${quote}`);
  if (status === 403) return new LabError(502, `${who} doesn't allow this key to do that.${quote}`, { code: "KEY" });
  if (status === 404) return new LabError(502, model.model ? `${who} doesn't know the model "${model.model}". Choose another one in AI settings.` : `Nothing answers at this address. Check it in AI settings.`, { code: "NOT_FOUND" });
  if (status === 413) return new LabError(502, `This project is too big for ${model.model}. Try a model with more room.`);
  if (status === 429) return new LabError(502, `${who} is limiting how often you can ask. Wait a moment and try again.`);
  if (status >= 300 && status < 400) return new LabError(502, "This address sends requests on to another one. Use the final address in AI settings.");
  if (status >= 400 && status < 500) return new LabError(502, `${who} couldn't use this request.${quote}`);
  return new LabError(502, `${who} is having trouble right now.${quote || " Please try again."}`);
}

const unreachable = (model) => new LabError(502, `Couldn't reach ${model.name} at ${model.url}. Check the address and that it's running.`, { code: "UNREACHABLE" });

/**
 * How much room Ollama should give a conversation, in tokens. It gives 4,096 by itself on most
 * computers, which our instructions and a small project nearly fill. In doublings, because Ollama
 * loads the model again whenever this changes.
 */
export function ollamaRoom(messages) {
  const needed = messages.reduce((n, m) => n + m.content.length, 0) / 2.5 + 4096; // the answer needs room too
  let room = 8192;
  while (room < needed) room *= 2;
  return room;
}

/** One request. Redirects are not followed: the key goes to the address it was saved for, or nowhere. */
async function send(model, path, { body, signal, fetchImpl }) {
  const base = path.startsWith("/api/") ? model.url.replace(/\/v1$/, "") : model.url; // Ollama's own chat isn't under /v1
  const res = await fetchImpl(`${reachable(base)}${path}`, {
    method: body ? "POST" : "GET",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers(model) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "manual",
    signal
  });
  if (res.ok) return res;
  const text = await res.text().catch(() => "");
  console.warn(`[ai] ${model.name} answered ${res.status}: ${providerMessage(text, model.apiKey)}`);
  throw refused(model, res.status, text);
}

// Models that don't chat (speech, pictures, embeddings…). A name can still be typed in by hand.
const NOT_CHAT = /embed|whisper|tts|dall-e|image|imagen|moderation|audio|transcri|realtime|sora|veo|lyria|rerank|guard|aqa/i;

/**
 * The models this key can use, newest first when the provider says how old they are.
 * @returns {Promise<Array<{ id: string, name: string }>>}
 */
export async function listModels(model, { keyCheck = "", fetchImpl = fetch } = {}) {
  const signal = AbortSignal.timeout(LIST_MS);
  let data;
  try {
    // OpenRouter shows its models to anyone, so the key has to be checked on its own.
    if (keyCheck) await send(model, keyCheck, { signal, fetchImpl });
    const res = await send(model, model.api === "anthropic" ? "/models?limit=1000" : "/models", { signal, fetchImpl });
    data = (await res.json())?.data;
  } catch (e) {
    if (e instanceof LabError) throw e;
    if (e instanceof SyntaxError) throw new LabError(502, "Something answers at this address, but not an AI provider. Check the address.", { code: "NOT_FOUND" });
    throw unreachable(model);
  }
  const all = (Array.isArray(data) ? data : [])
    .filter((m) => typeof m?.id === "string" && m.active !== false)
    .map((m) => {
      const id = m.id.replace(/^models\//, "");
      return { id, name: String(m.display_name || m.name || id).replace(/^models\//, ""), at: Number(m.created) || Date.parse(m.created_at) / 1000 || 0 };
    });
  const chat = all.filter((m) => !NOT_CHAT.test(m.id));
  return (chat.length ? chat : all).sort((a, b) => b.at - a.at).map(({ id, name }) => ({ id, name }));
}

/** The request for one answer. `system` is [the part that never changes, the part that does]. */
function answerRequest(model, system, messages) {
  if (model.api === "anthropic") {
    // The first part is the same for every question, so it's cached: later questions cost less.
    const blocks = system.map((text, i) => ({ type: "text", text, ...(i === 0 && system.length > 1 ? { cache_control: { type: "ephemeral" } } : {}) }));
    return ["/messages", { model: model.model, max_tokens: ANSWER_TOKENS, stream: true, ...(blocks.length ? { system: blocks } : {}), messages }];
  }
  const all = [...(system.length ? [{ role: "system", content: system.join("\n\n") }] : []), ...messages];
  if (model.api === "ollama") return ["/api/chat", { model: model.model, stream: true, messages: all, options: { num_ctx: ollamaRoom(all) } }];
  return ["/chat/completions", { model: model.model, stream: true, messages: all }];
}

/** One streamed event → { text?, stop?, error? } */
function readEvent(api, ev) {
  if (ev.error) return { error: ev.error };
  if (api === "anthropic") {
    if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") return { text: ev.delta.text };
    if (ev.type === "message_delta") return { stop: ev.delta?.stop_reason };
    return {};
  }
  if (api === "ollama") return { text: ev.message?.content, stop: ev.done_reason };
  const choice = ev.choices?.[0];
  return { text: choice?.delta?.content, stop: choice?.finish_reason };
}

/**
 * One streamed answer. Gives up after `idleMs` with nothing from the provider.
 * @returns {Promise<{ text: string, cut: boolean }>} `cut`: it stopped at the model's length limit
 */
export async function streamChat(model, { system = [], messages }, { onText, signal, fetchImpl = fetch, idleMs = IDLE_MS[model.api] || 180_000 } = {}) {
  const idle = new AbortController();
  let timer = setTimeout(() => idle.abort(), idleMs);
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => idle.abort(), idleMs);
  };
  try {
    const [path, body] = answerRequest(model, system, messages);
    const res = await send(model, path, { body, fetchImpl, signal: signal ? AbortSignal.any([signal, idle.signal]) : idle.signal });
    const decoder = new TextDecoder();
    let buf = "";
    let text = "";
    let stop = "";
    const line = (raw) => {
      const json = model.api === "ollama" ? raw : raw.startsWith("data:") && raw.slice(5); // Ollama sends bare lines
      if (!json) return;
      let ev;
      try {
        ev = JSON.parse(json);
      } catch {
        return; // [DONE], or a comment
      }
      const got = readEvent(model.api, ev);
      if (got.error) throw refused(model, Number(got.error.code) || Number(got.error.status) || 500, JSON.stringify({ error: got.error }));
      if (got.stop) stop = got.stop;
      if (typeof got.text === "string" && got.text) {
        text += got.text;
        onText?.(got.text);
      }
    };
    for await (const chunk of res.body) {
      alive();
      buf += decoder.decode(chunk, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      lines.forEach(line);
    }
    line(buf);
    if (stop === "refusal" || stop === "content_filter") throw new LabError(502, `${model.model} declined to answer this. Try asking in another way, or another model.`);
    const cut = stop === "length" || stop === "max_tokens";
    if (!text.trim()) throw new LabError(502, cut ? `${model.model} ran out of room before it could answer. Try a shorter question or another model.` : "The AI model gave an empty answer. Please try again.");
    return { text, cut };
  } catch (e) {
    if (e instanceof LabError) throw e;
    if (idle.signal.aborted) throw new LabError(504, "The AI took too long to answer. Try a shorter question or a faster model.");
    if (signal?.aborted || e?.name === "AbortError") throw e;
    throw unreachable(model);
  } finally {
    clearTimeout(timer);
  }
}

/** Ask the model for one word, to know that the key, the model and the account really work. */
export async function testModel(model, opts = {}) {
  const t0 = Date.now();
  await streamChat(model, { messages: [{ role: "user", content: "Reply with the single word OK." }] }, { idleMs: 60_000, ...opts });
  return { ms: Date.now() - t0 };
}
