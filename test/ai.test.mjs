/** AI settings: providers, how each is spoken to, and where keys are kept and sent. */
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";

import { listModels, ollamaRoom, reachable, streamChat, testModel } from "../lib/ai/chat.js";
import { allConnections, connectionToTry, createConnection, deleteConnection, modelToAsk, publicConnection, updateConnection } from "../lib/ai/connections.js";
import { PROVIDERS, cleanBaseUrl, getProvider } from "../lib/ai/providers.js";
import { testDatabase } from "./database.mjs";

let t;
let db;
const warn = console.warn;
before(async () => {
  console.warn = () => {};
  t = await testDatabase();
  db = t.db;
});
after(async () => {
  console.warn = warn;
  await t.close();
});
beforeEach(() => db.query("TRUNCATE ai_connections"));

const fails = (code, re) => (e) => e.status === code && re.test(e.message);
const sse = (events) => events.map((e) => `event: x\ndata: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
/** A provider that answers every request with `body`, and remembers what it was sent. */
const provider = (body, { status = 200, headers, seen = [] } = {}) => async (url, init) => {
  seen.push({ url, ...init, body: init.body && JSON.parse(init.body) });
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
};
const KEY = "sk-test-1234567890abcd";
const NO_ENV = {};
const model = (id, extra) => ({ ...getProvider(id), apiKey: KEY, model: "m", ...extra });

/* ───────── Addresses ───────── */

test("an address is understood the way people paste it", () => {
  assert.equal(cleanBaseUrl("localhost:1234"), "http://localhost:1234/v1");
  assert.equal(cleanBaseUrl(" https://api.example.com/v1/chat/completions/ "), "https://api.example.com/v1");
  assert.equal(cleanBaseUrl("api.example.com/openai/v1"), "https://api.example.com/openai/v1");
  for (const bad of ["", "ftp://x/v1", "https://user:pass@x.com/v1", "javascript:alert(1)", "http://"]) assert.equal(cleanBaseUrl(bad), "", bad);
  for (const p of PROVIDERS.filter((x) => x.url)) assert.equal(cleanBaseUrl(p.url), p.url, p.id);
});

test("in Docker, localhost means the computer, not the container", () => {
  assert.equal(reachable("http://127.0.0.1:11434/v1", true), "http://host.docker.internal:11434/v1");
  assert.equal(reachable("http://localhost/v1", true), "http://host.docker.internal/v1");
  assert.equal(reachable("https://localhost.example.com/v1", true), "https://localhost.example.com/v1");
  assert.equal(reachable("http://127.0.0.1:11434/v1", false), "http://127.0.0.1:11434/v1");
});

/* ───────── Talking to providers ───────── */

test("OpenAI-style providers get the key as a bearer token and the instructions as a message", async () => {
  const seen = [];
  const out = await streamChat(model("groq"), { system: ["rules", "project"], messages: [{ role: "user", content: "hi" }] }, { fetchImpl: provider(sse([{ choices: [{ delta: { content: "Hel" } }] }, { choices: [{ delta: { content: "lo" }, finish_reason: "stop" }] }, "[DONE]"]), { seen }) });
  assert.deepEqual(out, { text: "Hello", cut: false });
  assert.equal(seen[0].url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(seen[0].headers.Authorization, `Bearer ${KEY}`);
  assert.equal(seen[0].redirect, "manual");
  assert.deepEqual(seen[0].body.messages.map((m) => m.role), ["system", "user"]);
});

test("Claude is spoken to in its own way", async () => {
  const seen = [];
  const events = [{ type: "message_start", message: {} }, { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hmm" } }, { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hello" } }, { type: "message_delta", delta: { stop_reason: "max_tokens" } }, { type: "message_stop" }];
  const out = await streamChat(model("anthropic"), { system: ["rules", "project"], messages: [{ role: "user", content: "hi" }] }, { fetchImpl: provider(sse(events), { seen }) });
  assert.deepEqual(out, { text: "Hello", cut: true });
  const { url, headers, body } = seen[0];
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(headers["x-api-key"], KEY);
  assert.ok(headers["anthropic-version"] && !headers.Authorization);
  assert.ok(body.max_tokens > 0);
  assert.deepEqual(body.system.map((b) => [b.text, Boolean(b.cache_control)]), [["rules", true], ["project", false]]);
  assert.deepEqual(body.messages, [{ role: "user", content: "hi" }]);
  await assert.rejects(streamChat(model("anthropic"), { messages: [] }, { fetchImpl: provider(sse([{ type: "message_delta", delta: { stop_reason: "refusal" } }])) }), /declined/);
});

test("Ollama is given room for the whole project", async () => {
  const seen = [];
  const lines = [{ message: { role: "assistant", content: "", thinking: "hmm" } }, { message: { content: "Hel" } }, { message: { content: "lo" } }, { message: { content: "" }, done: true, done_reason: "stop" }];
  const body = lines.map((l) => JSON.stringify(l)).join("\n");
  assert.deepEqual(await streamChat(model("ollama", { apiKey: "" }), { system: ["rules", "project"], messages: [{ role: "user", content: "hi" }] }, { fetchImpl: provider(body, { seen }) }), { text: "Hello", cut: false });
  assert.equal(seen[0].url, "http://127.0.0.1:11434/api/chat");
  assert.equal(seen[0].body.options.num_ctx, 8192);
  assert.deepEqual([9_000, 20_000, 60_000].map((n) => ollamaRoom([{ content: "x".repeat(n) }])), [8192, 16384, 32768]);
  await assert.rejects(testModel(model("ollama"), { fetchImpl: provider({ error: "model requires more system memory (9 GiB) than is available" }, { status: 500 }) }), /trouble right now\. It said: model requires more system memory/);
  await assert.rejects(testModel(model("ollama"), { fetchImpl: provider({ error: 'model "m" not found' }, { status: 404 }) }), /doesn't know the model "m"/);
});

test("the model list leaves out what can't chat, newest first", async () => {
  const data = [{ id: "old", created: 1 }, { id: "text-embedding-3", created: 9 }, { id: "new", created: 5 }, { id: "whisper-1", created: 8 }];
  assert.deepEqual((await listModels(model("openai"), { fetchImpl: provider({ data }) })).map((m) => m.id), ["new", "old"]);
  assert.deepEqual(await listModels(model("gemini"), { fetchImpl: provider({ data: [{ id: "models/gemini-x" }] }) }), [{ id: "gemini-x", name: "gemini-x" }]);
  assert.deepEqual(await listModels(model("anthropic"), { fetchImpl: provider({ data: [{ id: "claude-x", display_name: "Claude X", created_at: "2026-01-01T00:00:00Z" }] }) }), [{ id: "claude-x", name: "Claude X" }]);
  const seen = [];
  await listModels(model("openrouter"), { keyCheck: getProvider("openrouter").keyCheck, fetchImpl: provider({ data: [] }, { seen }) });
  assert.deepEqual(seen.map((s) => s.url.split("/v1")[1]), ["/key", "/models"], "OpenRouter lists its models without looking at the key");
});

test("provider problems become clear messages, without the key", async () => {
  const ask = (body, status, extra) => testModel(model("openai", extra), { fetchImpl: provider(body, { status }) });
  const err = (message, code) => ({ error: { message, code } });
  await assert.rejects(ask(err("bad"), 401), /refused the key/);
  await assert.rejects(ask([err("API key not valid.")], 400), /refused the key/);
  await assert.rejects(ask(err("x", "insufficient_quota"), 429), /no credit/);
  await assert.rejects(ask(err("slow down"), 429), /how often/);
  await assert.rejects(ask(err("no such model"), 404), /doesn't know the model "m"/);
  await assert.rejects(ask(err(`Bad thing with ${KEY}`), 422), (e) => /It said: Bad thing/.test(e.message) && !e.message.includes(KEY));
  await assert.rejects(ask("<html>", 503), /having trouble/);
  await assert.rejects(ask("", 302), /another one/);
  await assert.rejects(ask(sse([{ error: { message: "no", code: 401 } }]), 200), /refused the key/);
  await assert.rejects(ask(sse(["[DONE]"]), 200), /empty answer/);
  const down = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(testModel(model("ollama"), { fetchImpl: down }), /Couldn't reach Ollama at http:\/\/127/);
  await assert.rejects(listModels(model("ollama"), { fetchImpl: down }), /Couldn't reach/);
  await assert.rejects(listModels(model("custom", { url: "http://x/v1" }), { fetchImpl: provider("<html>") }), /not an AI provider/);
  const hang = (_url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(init.signal.reason)));
  await assert.rejects(testModel(model("openai"), { fetchImpl: hang, idleMs: 20 }), /too long/);
});

/* ───────── Saved providers ───────── */

test("a key is kept for the server and never shown again", async () => {
  const c = await createConnection(db, { provider: "openai", apiKey: ` ${KEY} `, models: ["a", "b", "a"] });
  assert.deepEqual([c.name, c.models, c.hasKey, c.keyEnd], ["OpenAI", ["a", "b"], true, "abcd"]);
  assert.ok(!JSON.stringify(c).includes(KEY));
  const [full] = await allConnections(db, NO_ENV);
  assert.equal(full.apiKey, KEY);
  assert.ok(!JSON.stringify(publicConnection(full)).includes(KEY));
  assert.equal(publicConnection({ ...full, apiKey: "short" }).keyEnd, "", "too short to show any of it");
});

test("what's missing or unsafe is refused", async () => {
  const add = (input) => createConnection(db, { models: ["m"], ...input });
  await assert.rejects(add({ provider: "nope" }), fails(400, /Choose an AI provider/));
  await assert.rejects(add({ provider: "openai" }), fails(400, /Paste your OpenAI key/));
  await assert.rejects(add({ provider: "openai", apiKey: "two words" }), fails(400, /doesn't look like a key/));
  await assert.rejects(add({ provider: "openai", apiKey: KEY, models: [] }), fails(400, /at least one model/));
  await assert.rejects(add({ provider: "custom", url: "nonsense://" }), fails(400, /address/));
  await assert.rejects(add({ provider: "custom", url: "http://api.example.com/v1", apiKey: KEY }), fails(400, /https/));
  await add({ provider: "custom", url: "http://192.168.1.5:8000", apiKey: KEY });
  await add({ provider: "ollama" });
  // A provider with its own address keeps it, whatever is sent.
  const c = await add({ provider: "openai", apiKey: KEY, url: "https://evil.example/v1" });
  assert.equal(c.url, "https://api.openai.com/v1");
});

test("a saved key never follows a changed address", async () => {
  const c = await createConnection(db, { provider: "custom", url: "https://one.example/v1", apiKey: KEY, models: ["m"] });
  await assert.rejects(updateConnection(db, c.id, { url: "https://two.example/v1" }), fails(400, /enter the key again/));
  await assert.rejects(connectionToTry(db, { id: c.id, url: "https://two.example/v1" }), fails(400, /enter the key again/));
  assert.equal((await connectionToTry(db, { id: c.id, url: "https://one.example/other" })).apiKey, KEY);
  assert.equal((await updateConnection(db, c.id, { models: ["n"] })).keyEnd, "abcd", "other changes keep it");
  const moved = await updateConnection(db, c.id, { url: "https://two.example/v1", apiKey: "sk-another-key-wxyz" });
  assert.deepEqual([moved.url, moved.keyEnd, moved.models], ["https://two.example/v1", "wxyz", ["n"]]);
  assert.equal((await updateConnection(db, c.id, { apiKey: null })).hasKey, false);
});

test("the chat's choice is used, or the first model; .env still works", async () => {
  const env = { AI_BASE_URL: " http://localhost:11434/v1/ ", AI_MODEL: "e1, e2" };
  await assert.rejects(modelToAsk(db, null, NO_ENV), (e) => e.extra.code === "NO_LLM");
  assert.equal((await modelToAsk(db, null, { AI_BASE_URL: "http://x/v1" }).catch((e) => e)).extra.code, "NO_LLM", "an address without a model isn't enough");
  const e1 = await modelToAsk(db, null, env);
  assert.deepEqual([e1.model, e1.api, e1.url], ["e1", "ollama", "http://localhost:11434/v1"], "Ollama is known by its port");
  assert.equal((await modelToAsk(db, null, { ...env, AI_BASE_URL: "https://api.example.com/v1" })).api, "openai");
  const c = await createConnection(db, { provider: "openai", apiKey: KEY, models: ["a", "b"] });
  assert.equal((await modelToAsk(db, null, env)).model, "a", "one set up in the app comes first");
  const b = await modelToAsk(db, { connection: c.id, model: "b" }, env);
  assert.deepEqual([b.model, b.apiKey, b.api], ["b", KEY, "openai"]);
  assert.equal((await modelToAsk(db, { connection: "env", model: "e2" }, env)).model, "e2");
  await assert.rejects(modelToAsk(db, { connection: c.id, model: "gone" }, env), fails(400, /was removed/));
  await assert.rejects(updateConnection(db, "env", {}), fails(400, /\.env/));
  await deleteConnection(db, c.id);
  assert.deepEqual((await allConnections(db, NO_ENV)), []);
  await assert.rejects(updateConnection(db, c.id, {}), fails(404, /removed/));
});
