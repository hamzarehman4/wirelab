/** The virtual board (avr8js) and the call to the compile service. */
import assert from "node:assert/strict";
import test from "node:test";

import { buildNetlist } from "../lib/netlist.js";
import { solveDC } from "../lib/dc.js";
import { build, near, fixture } from "./helpers.mjs";

/* ───────── Run: virtual board (avr8js) + compile helpers ───────── */


test("run: Intel HEX parses with checksums; broken files are refused", async () => {
  const { parseIntelHex } = await import("../lib/avr/hex.js");
  const flash = parseIntelHex(await fixture("blink.hex"));
  assert.equal(flash.length, 0x8000);
  // AVR reset vector: a JMP (0x940C) at address 0.
  assert.equal(flash[0] | (flash[1] << 8), 0x940c);
  assert.throws(() => parseIntelHex(":0400000001020304F0\n:00000001FF"), /checksum/);
  assert.throws(() => parseIntelHex(":10000000"), /malformed|length/);
  assert.throws(() => parseIntelHex(":0400000001020304F2\n"), /incomplete/);
  assert.throws(() => parseIntelHex(":0280000001020304F2\n:00000001FF".replace(":0280000001020304F2", ":02FFFF000102FD")), /larger|checksum/);
});

test("run: compiled Blink toggles D13 every 500 ms of board time and prints over Serial", async () => {
  const { AvrRunner } = await import("../lib/avr/runner.js");
  const r = new AvrRunner(await fixture("blink.hex"));
  const changes = [];
  let prev = null;
  for (let ms = 0; ms < 2100; ms += 5) {
    r.runMs(5);
    const m = r.pinStates().D13.mode;
    if (m !== prev) {
      changes.push([Math.round(r.timeMs), m]);
      prev = m;
    }
  }
  assert.deepEqual(changes.map((c) => c[1]), ["high", "low", "high", "low", "high"]);
  for (let i = 1; i < changes.length; i++) near(changes[i][0] - changes[i - 1][0], 500, 6, "half period");
  assert.equal(r.takeSerial(), "hello\r\n");
  assert.equal(r.baud, 9600);
  assert.equal(r.pinStates().D12.mode, "input");
});

test("run: PWM duty, servo pulse and tone frequency are measured from the pins", async () => {
  const { AvrRunner } = await import("../lib/avr/runner.js");
  const { roundWave, waveLabel, servoAngle } = await import("../lib/avr/link.js");
  const r = new AvrRunner(await fixture("waves.hex"));
  r.runMs(120);
  const s = r.pinStates();
  near(s.D5.wave.duty, 0.25, 0.01, "D5 duty");
  near(s.D5.wave.freq, 977, 2, "D5 Hz");
  // Like a real Uno: the Servo library takes Timer1, so analogWrite on D9 gives a plain level.
  assert.equal(s.D9.wave, null);
  near(s.D6.wave.duty, 0.75, 0.01, "D6 duty");
  near(s.D6.wave.freq, 977, 2, "D6 Hz");
  near(s.D10.wave.freq, 50, 1, "servo Hz");
  near(s.D10.wave.pulseUs, 1472, 15, "servo pulse");
  assert.equal(servoAngle(s.D10.wave.pulseUs), 90);
  near(s.D8.wave.freq, 1000, 2, "tone");
  assert.equal(waveLabel(roundWave(s.D5.wave)), "PWM 26% at 977 Hz");
  assert.equal(waveLabel({ duty: 0.5, freq: 490, pulseUs: 1020 }), "PWM 50% at 490 Hz");
  assert.match(waveLabel(roundWave(s.D10.wave)), /^pulses 14[67]0 µs at 50 Hz$/);
  assert.equal(waveLabel(roundWave(s.D8.wave)), "tone 1000 Hz");
  // A pin that stops toggling reads as a level again.
  assert.equal(s.D13.wave, null);
});

test("run: the running chip and the circuit estimate drive each other (LED blinks, button is read, pot is measured)", async () => {
  const { AvrRunner } = await import("../lib/avr/runner.js");
  const { runPins, chipInputs, applyRun } = await import("../lib/avr/link.js");
  // Blink: the chip's D13 mode goes into the estimate; the LED follows.
  const c = build([["arduino-uno", "uno"], ["resistor", "r1", { resistance: 220 }], ["led", "led1"]], [["uno.D13", "r1.1"], ["r1.2", "led1.anode"], ["led1.cathode", "uno.GND1"]]);
  const blink = new AvrRunner(await fixture("blink.hex"));
  blink.runMs(100);
  let dc = solveDC(c, { inputs: { pins: runPins(blink.pinStates(), "uno").modes, parts: {} } });
  assert.ok(dc.parts.led1.brightness > 0.5, "lit while HIGH");
  blink.runMs(500);
  dc = solveDC(c, { inputs: { pins: runPins(blink.pinStates(), "uno").modes, parts: {} } });
  assert.equal(dc.parts.led1.brightness, 0, "dark while LOW");

  // Button on D2 to GND + pot on A0: the estimate's levels go back into the chip.
  const b = build(
    [["arduino-uno", "uno"], ["push-button", "b1"], ["potentiometer", "p"], ["resistor", "r1", { resistance: 220 }], ["led", "led1"]],
    [["uno.D2", "b1.1a"], ["b1.2a", "uno.GND1"], ["uno.5V", "p.3"], ["p.1", "uno.GND2"], ["p.wiper", "uno.A0"], ["uno.D13", "r1.1"], ["r1.2", "led1.anode"], ["led1.cathode", "uno.GND1"]]
  );
  const chip = new AvrRunner(await fixture("button.hex"));
  const step = (parts) => {
    for (let i = 0; i < 3; i++) {
      const est = solveDC(b, { inputs: { pins: runPins(chip.pinStates(), "uno").modes, parts } });
      const inp = chipInputs(est, "uno");
      for (const [pin, v] of Object.entries(inp.digital)) chip.setDigital(pin, v);
      for (const [pin, v] of Object.entries(inp.analog)) chip.setAnalog(pin, v);
      chip.runMs(30);
    }
    return solveDC(b, { inputs: { pins: runPins(chip.pinStates(), "uno").modes, parts } });
  };
  let est = step({ p: 0.25 });
  assert.equal(est.pins["uno.D2"].logic, "HIGH");
  assert.equal(est.parts.led1.brightness, 0, "not pressed → LED off");
  est = step({ p: 0.25, b1: true });
  assert.equal(est.pins["uno.D2"].logic, "LOW");
  assert.ok(est.parts.led1.brightness > 0.5, "pressed → LED on");
  chip.takeSerial();
  chip.runMs(450);
  const lines = chip.takeSerial().trim().split(/\r?\n/).map(Number);
  assert.ok(lines.length >= 2);
  for (const v of lines) near(v, 256, 3, "analogRead at a quarter turn");

  // An LED on a PWM pin glows at its average current.
  const pwm = build([["arduino-uno", "uno"], ["resistor", "r1", { resistance: 220 }], ["led", "led1"]], [["uno.D9", "r1.1"], ["r1.2", "led1.anode"], ["led1.cathode", "uno.GND1"]]);
  const full = solveDC(pwm, { inputs: { pins: { "uno.D9": "high" } } });
  const dim = applyRun(full, { circuit: pwm, netlist: buildNetlist(pwm), waves: { "uno.D9": { duty: 0.25, freq: 490, pulseUs: 510 } } });
  near(dim.parts.led1.current, full.parts.led1.current * 0.25, 1e-9, "average current");
  assert.ok(dim.parts.led1.brightness < full.parts.led1.brightness);
  assert.equal(dim.parts.led1.pwm, 0.25);
  assert.equal(full.parts.led1.pwm, undefined, "the estimate itself isn't changed");
});

test("run: compile helpers — only source files are sent, service errors become clear messages", async () => {
  const { sourceFiles, callCompiler, RUN_BOARDS } = await import("../lib/compile.js");
  assert.deepEqual(RUN_BOARDS, { "arduino-uno": "uno", "arduino-nano": "nano" });
  assert.deepEqual(sourceFiles([{ name: "a.ino", content: "x" }, { name: "notes.md", content: "y" }, { name: "p.h", content: "z" }, null]).map((f) => f.name), ["a.ino", "p.h"]);

  const cfg = { url: "https://compile.example", token: "t" };
  const reply = (status, body) => async (url, init) => {
    assert.equal(url, "https://compile.example/compile");
    assert.equal(init.headers.Authorization, "Bearer t");
    return { status, ok: status >= 200 && status < 300, json: async () => (body === null ? Promise.reject(new Error("html")) : body) };
  };
  const ok = await callCompiler(cfg, { board: "uno", files: [] }, { fetchImpl: reply(200, { ok: true, hex: ":00000001FF", size: { flash: 1 }, warnings: [], log: "", cached: true }) });
  assert.equal(ok.ok, true);
  assert.equal(ok.cached, true);
  const bad = await callCompiler(cfg, { board: "uno", files: [] }, { fetchImpl: reply(200, { ok: false, errors: [{ file: "a.ino", line: 3, message: "x" }], warnings: [], log: "" }) });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors[0].line, 3);
  await assert.rejects(callCompiler(cfg, {}, { fetchImpl: reply(401, { ok: false }) }), (e) => e.status === 503 && !/token/i.test(e.message));
  await assert.rejects(callCompiler(cfg, {}, { fetchImpl: reply(502, null) }), (e) => e.status === 503 && /starting up/.test(e.message));
  await assert.rejects(callCompiler(cfg, {}, { fetchImpl: reply(400, { ok: false, error: "#include \"/etc/x\" points outside the sketch." }) }), (e) => e.status === 400 && /outside/.test(e.message));
  await assert.rejects(callCompiler(cfg, {}, { fetchImpl: async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; } }), (e) => e.status === 503 && /still be starting up/.test(e.message));
});
