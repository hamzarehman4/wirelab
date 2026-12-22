// Compile service tests. Pure checks always run; the end-to-end ones need arduino-cli with the
// arduino:avr core installed (they're skipped otherwise). Run: COMPILE_TOKEN=test node --test test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

process.env.COMPILE_TOKEN ||= "test-token";
const { createServer, parseDiagnostics, cleanLog, prepareFiles, unsafeSource } = await import("./server.mjs");

const BLINK = `void setup() {\n  pinMode(13, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(13, HIGH);\n  delay(500);\n  digitalWrite(13, LOW);\n  delay(500);\n}\n`;

let haveCli = false;
try {
  haveCli = execFileSync("arduino-cli", ["core", "list", "--json"], { encoding: "utf8" }).includes("arduino:avr");
} catch {
  haveCli = false;
}

test("unsafe includes are refused", () => {
  const bad = ['#include "/etc/passwd"', "#include <../../secret.h>", '#include "~/x.h"', '#include "C:/x.h"', "#include FOO", "#embed \"x\"", 'asm(".incbin \\"x\\"");', '  #  include_next "../a.h"'];
  for (const line of bad) assert.ok(unsafeSource([{ name: "a.ino", content: `${line}\nvoid setup(){}\nvoid loop(){}` }]), line);
  const good = ["#include <Servo.h>", '#include "pins.h"', "#include <Adafruit_SSD1306.h>"];
  for (const line of good) assert.equal(unsafeSource([{ name: "a.ino", content: `${line}\n` }]), null, line);
});

test("file checks", () => {
  assert.throws(() => prepareFiles([]), /sketch/);
  assert.throws(() => prepareFiles([{ name: "../x.ino", content: "" }]), /isn't allowed/);
  assert.throws(() => prepareFiles([{ name: "a.h", content: "" }]), /\.ino/);
  assert.throws(() => prepareFiles([{ name: "a.ino", content: "" }, { name: "A.ino", content: "" }]), /Duplicate/);
  const p = prepareFiles([{ name: "notes.txt", content: "x" }, { name: "blink.ino", content: BLINK }, { name: "pins.h", content: "" }]);
  assert.equal(p.main, "blink.ino");
  assert.deepEqual(p.files.map((f) => f.name), ["blink.ino", "pins.h"]);
});

test("diagnostics map back to the Lab's file names", () => {
  const ctx = { sketchDir: "/w/job-1/sketch", main: "blink.ino" };
  const d = parseDiagnostics("/w/job-1/sketch/sketch.ino:7:3: error: 'x' was not declared in this scope\n/w/job-1/sketch/pins.h:2:1: warning: unused\n/opt/arduino/data/packages/arduino/hardware/avr/1.8.8/cores/arduino/main.cpp:43:1: error: boom\n", ctx);
  assert.deepEqual(d[0], { file: "blink.ino", inSketch: true, line: 7, column: 3, severity: "error", message: "'x' was not declared in this scope" });
  assert.equal(d[1].file, "pins.h");
  assert.equal(d[1].severity, "warning");
  assert.equal(d[2].inSketch, false);
  assert.equal(d[2].file, "main.cpp");
  const log = cleanLog("/w/job-1/sketch/sketch.ino:7:3: error\n/opt/arduino/data/packages/arduino/x/main.cpp:1: note", ctx);
  assert.ok(!log.includes("/w/") && !log.includes("/opt/"), log);
  assert.ok(log.includes("blink.ino:7:3"));
});

async function withServer(fn) {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(url);
  } finally {
    server.close();
  }
}

const post = (url, body, token = process.env.COMPILE_TOKEN) =>
  fetch(`${url}/compile`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });

test("auth: no token or a wrong token is refused", async () => {
  await withServer(async (url) => {
    assert.equal((await post(url, { board: "uno", files: [] }, null)).status, 401);
    assert.equal((await post(url, { board: "uno", files: [] }, "test-tokeN")).status, 401);
    const h = await (await fetch(`${url}/health`)).json();
    assert.equal(h.ok, true);
    assert.deepEqual(h.boards, ["uno", "nano"]);
  });
});

test("unsupported board and unsafe source come back as 400", async () => {
  await withServer(async (url) => {
    const r1 = await post(url, { board: "esp32", files: [{ name: "a.ino", content: BLINK }] });
    assert.equal(r1.status, 400);
    const r2 = await post(url, { board: "uno", files: [{ name: "a.ino", content: '#include "/etc/passwd"\n' + BLINK }] });
    assert.equal(r2.status, 400);
    assert.match((await r2.json()).error, /outside the sketch/);
  });
});

test("compiles Blink, then serves it from the cache", { skip: !haveCli && "arduino-cli with arduino:avr not installed", timeout: 180_000 }, async () => {
  await withServer(async (url) => {
    const body = { board: "uno", files: [{ name: "blink.ino", content: BLINK }] };
    const r = await (await post(url, body)).json();
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 400));
    assert.match(r.hex, /^:[0-9A-F]{10}/m);
    assert.match(r.hex, /:00000001FF\s*$/);
    assert.ok(r.size.flash > 500 && r.size.flash < 2000, `flash ${r.size.flash}`);
    assert.equal(r.size.flashMax, 32256);
    assert.equal(r.cached, false);
    const t = Date.now();
    const again = await (await post(url, body)).json();
    assert.equal(again.cached, true);
    assert.equal(again.hex, r.hex);
    assert.ok(Date.now() - t < 500);
  });
});

test("a compile error points at the student's file and line", { skip: !haveCli && "arduino-cli with arduino:avr not installed", timeout: 180_000 }, async () => {
  await withServer(async (url) => {
    const src = BLINK.replace("delay(500);\n  digitalWrite(13, LOW);", "delay(500)\n  digitalWrite(13, LOW);");
    const r = await (await post(url, { board: "nano", files: [{ name: "my_blink.ino", content: src }] })).json();
    assert.equal(r.ok, false);
    const e = r.errors.find((x) => x.inSketch);
    assert.ok(e, JSON.stringify(r.errors));
    assert.equal(e.file, "my_blink.ino");
    assert.ok(e.line === 7 || e.line === 8, `line ${e.line}`);
    assert.match(e.message, /expected ';'/);
    assert.ok(!r.log.includes(process.env.HOME || "/Users/"), "log leaks a server path");
    assert.ok(!/\/(tmp|var|private)\//.test(r.log), r.log.slice(0, 300));
  });
});

test("a sketch with two files and a library compiles", { skip: !haveCli && "arduino-cli with arduino:avr not installed", timeout: 180_000 }, async () => {
  await withServer(async (url) => {
    const files = [
      { name: "servo_test.ino", content: '#include <Servo.h>\n#include "pins.h"\nServo s;\nvoid setup(){ s.attach(SERVO_PIN); Serial.begin(9600); }\nvoid loop(){ s.write(90); Serial.println("hi"); delay(100); }\n' },
      { name: "pins.h", content: "#pragma once\n#define SERVO_PIN 9\n" }
    ];
    const r = await (await post(url, { board: "uno", files })).json();
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 600));
  });
});
