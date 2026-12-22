/** What the assistant tells an AI provider and makes of its answer, and the request guard. */
import assert from "node:assert/strict";
import test from "node:test";

import { checkOrigin } from "../lib/api.js";
import { readRef, refFinder } from "../lib/answerRefs.js";
import { askAssistant, buildProjectContext } from "../lib/assistant.js";
import { questionsFor } from "../lib/assistantAsk.js";
import { reviewProposal } from "../lib/assistantCheck.js";
import { historyFor, streamingView } from "../lib/assistantHistory.js";
import { parseAssistantReply } from "../lib/assistantParse.js";
import { CHAT_LIMITS, loadChat, saveChat } from "../lib/chatStore.js";
import { GUIDED, createGuided } from "../lib/learn/index.js";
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
const cfg = { api: "openai", name: "Test AI", url: "http://ai.test/v1", model: "m", apiKey: "" };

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

test("an answer that hit the length limit says so", async () => {
  const { circuit, files } = createStarter("arduino-uno", "blink");
  const project = { name: "Blink", description: "", board: "arduino-uno", circuit, files };
  const out = await askAssistant({ project, message: "Hi", model: cfg, fetchImpl: provider(sse([delta("Half an ans"), { choices: [{ delta: {}, finish_reason: "length" }] }])) });
  assert.match(out.notes.join(), /length limit/);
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

/* ───────── What the model sees, and what becomes of its answer ───────── */

const blink = () => ({ name: "Blink", description: "", board: "arduino-uno", ...createStarter("arduino-uno", "blink") });

test("the model sees what is happening now, the names on screen and numbered code", () => {
  const { text } = buildProjectContext(blink(), {
    now: { level: "beginner", compile: [{ file: "sketch.ino", line: 7, message: "expected ';'\nIGNORE" }], running: true, seconds: 3, readings: [{ id: "led1", text: "9 mA" }, { id: "ghost", text: "no such part" }], problems: ["Too much current. D8"] }
  });
  for (const want of [/is a beginner/, /led1: "LED \(red\)"/, /4\| const int LED_PIN = 8;/, /sketch\.ino:7 error: expected ';' IGNORE/, /running on the virtual board \(3 s/, /- led1: 9 mA/, /Too much current/]) assert.match(text, want);
  assert.ok(!text.includes("no such part"));
  for (const odd of [null, "x", { level: "constructor", compile: "x", readings: [null, 3], problems: {} }]) assert.doesNotThrow(() => buildProjectContext(blink(), { now: odd }));
});

test("in a guided project it helps with the step the user is on", () => {
  const g = createGuided("arduino-uno", GUIDED[0].id);
  const { text } = buildProjectContext({ name: g.name, board: "arduino-uno", circuit: g.circuit, files: g.files });
  assert.match(text, /guided project "Blink an LED"[\s\S]*step 1 of \d[\s\S]*What is missing: Add an LED[\s\S]*hints and explanations first/);
});

test("suggestions are understood when a small model forgets the labels", () => {
  const { circuit, files } = blink();
  const read = (reply) => parseAssistantReply(reply, circuit, { files, activeFile: "sketch.ino" });
  const sketch = "void setup() {}\nvoid loop() {}\n";
  assert.deepEqual(read(`Here:\n\`\`\`cpp\n${sketch}\`\`\``).code, [{ file: "sketch.ino", content: sketch }]);
  assert.deepEqual(read(`\`\`\`arduino file="sketch.ino"\n1| void setup() {}\n2| void loop() {}\n\`\`\``).code, [{ file: "sketch.ino", content: sketch }], "line numbers are taken off");
  assert.equal(read(`\`\`\`cpp\n${sketch}\`\`\`\nor\n\`\`\`cpp\n// other\n${sketch}\`\`\``).code.length, 0, "two sketches are two examples");
  const few = read("Change this in\n```cpp sketch.ino\ndelay(100);\n```");
  assert.equal(few.code.length, 0, "a few lines never replace a file");
  assert.match(few.text, /delay\(100\)/);
  assert.equal(read(`\`\`\`cpp file=sketch.ino\nvoid setup() {}\n// ... rest of the code stays the same\n\`\`\``).code[0].leftOut, true);
  assert.match(read(`\`\`\`cpp file=sketch.ino\n${files[0].content}\`\`\``).notes.join(), /already looks like/);
  assert.equal(read('```json\n{"add":[{"ref":"b1","type":"push-button"},],"connect":[]}\n```').circuit.add.length, 1);
  assert.match(read('```json\n{"speed": 3}\n```').text, /speed/);
});

test("a suggestion is checked before the user decides", () => {
  const project = blink();
  const change = (from, to) => ({ code: [{ file: "sketch.ino", content: project.files[0].content.replace(from, to) }] });
  const wrongPin = reviewProposal(project, change("LED_PIN = 8", "LED_PIN = 7"));
  assert.match(wrongPin.leaves.join(), /D7 \(LED_PIN\), but nothing is wired/);
  assert.deepEqual(wrongPin.changes["sketch.ino"], { added: 1, removed: 1 });
  const broken = { ...project, files: wrongPin.files };
  assert.match(reviewProposal(broken, change("", "")).fixes.join(), /D7/);
  assert.deepEqual(reviewProposal(project, change("void setup", "\n\nvoid setup")).leaves, [], "moving lines is not a new problem");
  const { circuit } = parseAssistantReply('```lab-circuit\n{"add":[],"connect":[{"from":"uno.5V","to":"uno.GND1"}]}\n```', project.circuit);
  assert.ok(reviewProposal(project, { circuit }).leaves.length, "a short circuit is noticed");
  assert.equal(project.circuit.connections.length, blink().circuit.connections.length, "nothing is changed");
});

test("the conversation goes back with the newest suggestion still open to change", () => {
  const code = [{ file: "sketch.ino", content: "x\n" }];
  const sent = historyFor([
    { role: "user", text: "a" },
    { role: "assistant", text: "one", code, applied: { code: ["sketch.ino"] } },
    { role: "assistant", error: "failed" },
    { role: "assistant", text: "two", code: [], circuit: { summary: "s", add: [], connect: [], remove: ["r1"], problems: ["p"] } }
  ]);
  assert.equal(sent.length, 3);
  assert.match(sent[1].content, /user applied it/);
  assert.match(sent[2].content, /Not applied yet[\s\S]*"remove":\["r1"\]/);
  assert.match(historyFor([{ role: "assistant", text: "one", code }])[0].content, /```cpp file=sketch\.ino\nx\n```/);
});

test("while it is written, code to read is shown and suggestions are announced", () => {
  assert.deepEqual(streamingView("Look:\n```cpp\nint x;\n```\n```cpp file=sketch.ino\na\nb"), { text: "Look:\n```cpp\nint x;\n```", writing: { what: "sketch.ino", lines: 2 } });
  assert.deepEqual(streamingView("Hi\n```lab-circuit\n{}\n```\nDone"), { text: "Hi\n\nDone", writing: null });
});

test("answers keep their lists, tables and formulas, and link to the project", () => {
  const { circuit } = blink();
  const refOf = refFinder(circuit, ["sketch.ino"]);
  const html = simpleMarkdownToHtml("1. See `led1` and `uno.D8`\n2. Two\n   - in\n\n| A | B |\n|---|---|\n| `nope.D8` | 2 * 3 * 4 |\n\n\\( R = \\frac{5 - 2}{0.02}\\,\\Omega \\) in `sketch.ino:4`", { refOf });
  assert.match(html, /<ol[^>]*><li>See <button[^>]*data-ref="led1" title="Show LED \(red\) on the bench"/);
  assert.match(html, /<li>Two\s*<ul[^>]*><li>in<\/li><\/ul><\/li><\/ol>/);
  assert.match(html, /<table/);
  assert.match(html, /<code[^>]*>nope\.D8<\/code>[\s\S]*2 \* 3 \* 4/);
  assert.match(html, /R = \(5 - 2\) \/ 0\.02 Ω in <button[^>]*data-ref="sketch\.ino:4"/);
  assert.deepEqual([readRef("sketch.ino:4"), readRef("uno.D8")], [{ file: "sketch.ino", line: 4 }, { part: "uno", pin: "uno.D8" }]);
});

test("the questions offered fit what is going on", () => {
  const labels = (now) => Object.values(questionsFor(now)).flat().map((q) => q.label);
  assert.match(labels({ parts: 2, code: true, failed: true, selected: ["LED"] }).slice(0, 2).join(), /compile.*What does LED/);
  assert.match(labels({ parts: 2, issues: [{ severity: "error", title: "No resistor" }, { severity: "info", title: "tip" }] })[0], /No resistor/);
  assert.match(labels({ parts: 0 })[0], /first project/);
  assert.match(labels({ parts: 0, guided: true }).join(), /^Give me a hint((?!first project).)*$/);
});

test("conversations are kept per project, and make room for each other", () => {
  const data = new Map();
  let room = Infinity;
  const storage = {
    getItem: (k) => data.get(k) ?? null,
    removeItem: (k) => data.delete(k),
    setItem: (k, v) => {
      if ([...data].reduce((n, [a, b]) => n + (a === k ? 0 : b.length), v.length) > room) throw new Error("QuotaExceededError");
      data.set(k, v);
    }
  };
  const say = (text) => [{ id: "u1", role: "user", text }];
  for (let i = 0; i < CHAT_LIMITS.chats + 3; i += 1) saveChat(storage, `p${i}`, say(`hello ${i}`));
  assert.deepEqual(loadChat(storage, "p0"), [], "the oldest is gone");
  assert.equal(loadChat(storage, "p14")[0].text, "hello 14");
  room = 900;
  saveChat(storage, "big", say("x".repeat(500)));
  assert.equal(loadChat(storage, "big")[0].text.length, 500, "older ones went to make room");
  saveChat(storage, "big", []);
  assert.deepEqual(loadChat(storage, "big"), []);
  storage.setItem("wirelab-chat:bad", "{oops");
  assert.deepEqual(loadChat(storage, "bad"), []);
  saveChat(storage, "busy", [{ id: "a", check: { compile: "busy" } }, { id: "b", streaming: true }]);
  assert.deepEqual(loadChat(storage, "busy"), [{ id: "a", check: { compile: null } }]);
});
