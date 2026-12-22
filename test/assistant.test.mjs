/** The assistant's connection to an AI provider, and the request guard. */
import assert from "node:assert/strict";
import test from "node:test";

import { checkOrigin } from "../lib/api.js";
import { askAssistant, assistantConfig, streamChat } from "../lib/assistant.js";
import { simpleMarkdownToHtml } from "../lib/markdown.js";
import { createStarter } from "../lib/templates.js";

const sse = (events) => events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join("");
const delta = (content) => ({ choices: [{ delta: { content } }] });
/** A provider that sends `text` in awkward 7-byte pieces. */
const provider = (text, { status = 200, seen } = {}) => async (url, init) => {
  if (seen) Object.assign(seen, { url, headers: init.headers, body: JSON.parse(init.body) });
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
      c.close();
    }
  }), { status });
};
const cfg = { url: "http://ai.test/v1", model: "m", apiKey: "" };

test("set up only with an address and a model; the key is optional", () => {
  assert.equal(assistantConfig({}), null);
  assert.equal(assistantConfig({ AI_BASE_URL: "http://x/v1" }), null);
  assert.deepEqual(assistantConfig({ AI_BASE_URL: " http://x/v1/ ", AI_MODEL: "m" }), { url: "http://x/v1", model: "m", apiKey: "" });
});

test("streams the answer, sees the project, and returns checked proposals", async () => {
  const seen = {};
  const { circuit, files } = createStarter("arduino-uno", "blink");
  const project = { name: "Blink", description: "", board: "arduino-uno", circuit, files };
  const answer = 'Sure — 5 Ω.\n```cpp file=sketch.ino\nvoid setup() {}\nvoid loop() {}\n```';
  let streamed = "";
  const out = await askAssistant({ project, message: "Hi", history: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }], model: { ...cfg, apiKey: "k" }, onText: (t) => (streamed += t), fetchImpl: provider(sse([...answer.match(/[\s\S]{1,9}/g).map(delta), "[DONE]"]), { seen }) });
  assert.equal(streamed, answer);
  assert.equal(out.code[0].file, "sketch.ino");
  assert.equal(seen.url, "http://ai.test/v1/chat/completions");
  assert.equal(seen.headers.Authorization, "Bearer k");
  assert.deepEqual(seen.body.messages.map((m) => m.role), ["system", "user", "assistant", "user"]);
  assert.match(seen.body.messages[0].content, /Project: "Blink"[\s\S]*Arduino Uno/);
});

test("provider problems become clear messages", async () => {
  const quiet = console.warn;
  console.warn = () => {};
  try {
    const ask = (fetchImpl, opts) => streamChat(cfg, [], { fetchImpl, ...opts });
    await assert.rejects(ask(provider("no", { status: 401 })), /AI_API_KEY/);
    await assert.rejects(ask(provider("no", { status: 404 })), /AI_MODEL/);
    await assert.rejects(ask(provider("no", { status: 429 })), /rate limit/);
    await assert.rejects(ask(provider(sse(["[DONE]"]))), /empty answer/);
    await assert.rejects(ask(async () => { throw new TypeError("fetch failed"); }), /Couldn't reach the AI model/);
    const hang = (_url, init) => new Promise((_, no) => init.signal.addEventListener("abort", () => no(init.signal.reason)));
    await assert.rejects(ask(hang, { idleMs: 20 }), /too long/);
  } finally {
    console.warn = quiet;
  }
});

test("requests from another website are refused", () => {
  const req = (h) => new Request("http://localhost:3000/api/projects", { method: "POST", headers: h });
  checkOrigin(req({ host: "localhost:3000" }));
  checkOrigin(req({ host: "localhost:3000", origin: "http://localhost:3000" }));
  for (const origin of ["https://evil.example", "http://localhost:4000", "null"]) assert.throws(() => checkOrigin(req({ host: "localhost:3000", origin })), (e) => e.status === 403);
});

test("answers can't inject markup or script links", () => {
  const html = simpleMarkdownToHtml("<img src=x onerror=alert(1)> [a](javascript:alert(1)) [b](https://ok.example/x)");
  assert.ok(!html.includes("<img") && !/href="javascript/i.test(html), html);
  assert.ok(html.includes('href="https://ok.example/x"'));
});
