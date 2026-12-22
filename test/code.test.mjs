/** Code and circuit together: reading a sketch, fixing pins, writing a sketch. */
import assert from "node:assert/strict";
import test from "node:test";

import { buildNetlist } from "../lib/netlist.js";
import { applyEdits, blankCommentsAndStrings, checkCodeLink, pinStatesFromCode, scanSketch } from "../lib/codeLink.js";
import { generateSketch } from "../lib/codegen.js";
import { getBoardProfile } from "../lib/boards.js";
import { build } from "./helpers.mjs";

/* ───────── Code ↔ circuit ───────── */

const UNO = getBoardProfile("arduino-uno");
const ESP = getBoardProfile("esp32-devkit");
const ledButton = () =>
  build(
    [["arduino-uno", "uno"], ["resistor", "r1"], ["led", "led1"], ["push-button", "btn1"], ["servo", "servo1"]],
    [["uno.D9", "r1.1"], ["r1.2", "led1.anode"], ["led1.cathode", "uno.GND1"], ["uno.D2", "btn1.1a"], ["btn1.2a", "uno.GND2"], ["servo1.SIG", "uno.D6"], ["servo1.VCC", "uno.5V"], ["servo1.GND", "uno.GND1"]]
  );

test("code link: comments and strings are ignored; names, loops and analogRead channels resolve correctly", () => {
  const src = `// pinMode(7, OUTPUT);\n/* digitalWrite(8, HIGH); */\nSerial.println("pinMode(9, OUTPUT)");\n`;
  assert.equal(blankCommentsAndStrings(src).length, src.length);
  const scan = scanSketch([{ name: "a.ino", content: src + "#define LED 13\nconst byte BTN = A0;\nvoid setup(){ for (int i = 0; i < 3; i++) digitalWrite(i, LOW); pinMode(LED, OUTPUT); int v = analogRead(2); pinMode(BTN, INPUT_PULLUP); }" }]);
  assert.deepEqual(scan.calls.map((c) => c.fn).sort(), ["analogRead", "digitalWrite", "pinMode", "pinMode"]);
  const states = pinStatesFromCode(scan, UNO, "uno");
  assert.deepEqual(states, { "uno.D13": "low", "uno.A0": "pullup" });
  // analogRead(2) on an Uno is A2; on an ESP32 it's GPIO 2.
  const c = build([["arduino-uno", "uno"]], []);
  const res = checkCodeLink({ circuit: c, netlist: buildNetlist(c), board: UNO, files: [{ name: "a.ino", content: "void loop(){ analogRead(2); }" }] });
  assert.ok(res.issues.some((i) => i.code === "code-unwired" && i.pins.includes("uno.A2")));
});

test("code link: an unwired pin gets a one-click fix to the wired pin, applied through the definition", () => {
  const c = ledButton();
  const code = "#define LED_PIN 13\nconst int BUTTON = 2;\nvoid setup() {\n  Serial.begin(9600);\n  pinMode(LED_PIN, OUTPUT);\n  pinMode(BUTTON, INPUT);\n}\nvoid loop() {\n  digitalWrite(LED_PIN, HIGH);\n  analogWrite(7, 100);\n}\n";
  const res = checkCodeLink({ circuit: c, netlist: buildNetlist(c), board: UNO, files: [{ name: "s.ino", content: code }] });
  const got = res.issues.map((i) => i.code);
  for (const code of ["code-unwired", "code-needs-pullup", "code-no-pwm", "code-unused-pin"]) assert.ok(got.includes(code), `${code} in ${got}`);
  const unwired = res.issues.find((i) => i.code === "code-unwired" && i.pins.includes("uno.D13"));
  assert.equal(unwired.fix.pin, "D9"); // LED_PIN → the LED (the servo pin also fits; the name decides)
  assert.equal(unwired.at.line, 5);
  const fixed = applyEdits(code, unwired.fix.edits);
  assert.match(fixed, /^#define LED_PIN 9\n/);
  assert.equal(fixed.split("\n").length, code.split("\n").length);
  const pull = res.issues.find((i) => i.code === "code-needs-pullup");
  assert.match(applyEdits(code, pull.fix.edits), /pinMode\(BUTTON, INPUT_PULLUP\)/);
  // After the fixes, the LED and button checks are quiet.
  const after = checkCodeLink({ circuit: c, netlist: buildNetlist(c), board: UNO, files: [{ name: "s.ino", content: applyEdits(applyEdits(code, unwired.fix.edits), pull.fix.edits) }] }).issues;
  assert.ok(!after.some((i) => i.code === "code-needs-pullup"));
  assert.ok(!after.some((i) => i.code === "code-unwired" && i.pins.includes("uno.D13")));
  assert.ok(!after.some((i) => i.code === "code-unused-pin" && i.pins.includes("uno.D9")));
});

test("code link: ESP32 input-only pins and ADC2 with Wi‑Fi are caught", () => {
  const c = build([["esp32-devkit", "esp"], ["resistor", "r"], ["led", "l"], ["potentiometer", "p"]], [["esp.D34", "r.1"], ["r.2", "l.anode"], ["l.cathode", "esp.GND_L"], ["p.wiper", "esp.D4"]]);
  const code = "#include <WiFi.h>\nvoid setup(){ WiFi.begin(\"x\", \"y\"); pinMode(34, OUTPUT); }\nvoid loop(){ digitalWrite(34, HIGH); analogRead(4); }";
  const got = checkCodeLink({ circuit: c, netlist: buildNetlist(c), board: ESP, files: [{ name: "s.ino", content: code }] }).issues.map((i) => `${i.severity}:${i.code}`);
  assert.ok(got.includes("error:code-input-only"), got.join());
  assert.ok(got.includes("warning:code-adc2-wifi"), got.join());
});

test("codegen: writes pins, setup and loop from the wiring and leaves the sketch to the user to apply", () => {
  const c = ledButton();
  const g = generateSketch(c, buildNetlist(c), UNO);
  assert.ok(g.ok);
  assert.match(g.content, /const int LED1_PIN = 9;/);
  assert.match(g.content, /const int BTN1_PIN = 2;/);
  assert.match(g.content, /pinMode\(BTN1_PIN, INPUT_PULLUP\);/);
  assert.match(g.content, /#include <Servo.h>/);
  assert.match(g.content, /servo1\.attach\(SERVO1_PIN\);/);
  assert.deepEqual(g.libraries, ["Servo.h"]);
  // What it writes checks clean against the same circuit.
  const res = checkCodeLink({ circuit: c, netlist: buildNetlist(c), board: UNO, files: [{ name: "s.ino", content: g.content }] });
  assert.deepEqual(res.issues.filter((i) => i.severity !== "info").map((i) => i.code), []);
  assert.deepEqual(res.issues.map((i) => i.code), []);
  // ESP32: GPIO numbers, ESP32Servo.
  const e = build([["esp32-devkit", "esp"], ["servo", "s"]], [["s.SIG", "esp.D13"]]);
  const ge = generateSketch(e, buildNetlist(e), ESP);
  assert.match(ge.content, /const int S_PIN = 13;/);
  assert.match(ge.content, /#include <ESP32Servo.h>/);
  assert.equal(generateSketch(build([["arduino-uno", "uno"]], []), buildNetlist(build([["arduino-uno", "uno"]], [])), UNO).ok, false);
});
