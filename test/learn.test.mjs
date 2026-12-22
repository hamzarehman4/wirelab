/** Guided projects, schematic view and build sheet. */
import assert from "node:assert/strict";
import test from "node:test";

import { buildNetlist } from "../lib/netlist.js";
import { emptyCircuit, sanitizeCircuit } from "../lib/schema.js";
import { createStarter } from "../lib/templates.js";
import { validateCircuit } from "../lib/validate.js";
import { solveDC } from "../lib/dc.js";
import { getBoardProfile } from "../lib/boards.js";
import { build, fixture, learnLib, evalGuide, hintMatching } from "./helpers.mjs";

/* ───────────── Guided projects (lib/learn) ───────────── */

test("guided projects: 12 beginner + 6 intermediate, Uno / Nano, every step checkable, every concept exists", async () => {
  const L = await learnLib();
  assert.deepEqual(L.TRACKS.map((t) => [t.id, t.projects.length]), [["beginner", 12], ["intermediate", 6]]);
  assert.equal(new Set(L.GUIDED.map((p) => p.id)).size, 18);
  for (const p of L.GUIDED) {
    assert.deepEqual(p.boards, ["arduino-uno", "arduino-nano"], p.id);
    assert.ok(p.title && p.goal && p.minutes > 0 && p.parts.length && p.challenge, `${p.id} has its text`);
    assert.ok(p.steps.length >= 3 && p.steps.some((s) => s.run) && p.steps.some((s) => s.code), `${p.id}: build, code and try-it steps`);
    for (const s of p.steps) assert.ok(typeof (s.check || s.run) === "function", `${p.id}.${s.id}`);
    for (const c of [...p.concepts, ...p.steps.flatMap((s) => s.concepts || [])]) assert.ok(L.CONCEPTS[c], `${p.id}: concept ${c}`);
  }
  for (const c of Object.values(L.CONCEPTS)) for (const r of c.related || []) assert.ok(L.CONCEPTS[r], `related ${r}`);
  for (const c of Object.values(L.ISSUE_CONCEPTS)) assert.ok(L.CONCEPTS[c], `issue concept ${c}`);
  assert.equal(L.guidedFits("blink", "esp32-devkit"), false);
  assert.equal(L.nextGuided("blink").id, "traffic-light");
  assert.equal(L.nextGuided("reaction-game"), null, "end of the track");
  assert.equal(L.createGuided("esp32-devkit", "blink"), null);
  const g = L.createGuided("arduino-nano", "dice");
  assert.deepEqual(g.circuit.guide, { id: "dice", done: [] });
  assert.ok(g.circuit.components.some((c) => c.type === "seven-segment"), "the dice starts from the counter's display");
  assert.match(g.files[0].content, /Arduino Nano[\s\S]*Guide tab/);
});

test("guided projects: every reference bench passes its build and code steps on both boards, with clean checks; sketches are the compiled fixtures", async () => {
  const L = await learnLib();
  for (const p of L.GUIDED) {
    for (const b of ["arduino-uno", "arduino-nano"]) {
      const board = getBoardProfile(b);
      const circuit = p.solution(b);
      const { q, ev } = await evalGuide(p.id, circuit, { board: b });
      assert.deepEqual(ev.steps.filter((s) => s.kind !== "run" && !s.result.ok).map((s) => `${s.id}: ${s.result.hint}`), [], `${p.id} ${b}`);
      const nl = buildNetlist(circuit);
      assert.deepEqual(validateCircuit(circuit, { board }).issues.filter((i) => i.severity !== "info").map((i) => i.code), [], `${p.id} ${b} wiring checks`);
      assert.deepEqual(solveDC(circuit, { netlist: nl }).issues.filter((i) => i.severity !== "info").map((i) => i.code), [], `${p.id} ${b} estimate`);
      assert.deepEqual({ ...p.pins, ...p.codePins(ev.facts, q) }, p.pins, `${p.id} ${b}: the code follows the wiring`);
      // Not started: the try-it steps wait for Start.
      assert.ok(ev.steps.filter((s) => s.kind === "run").every((s) => s.result.idle), p.id);
    }
    assert.equal(L.guidedCode(p, { board: getBoardProfile("arduino-uno") }), await fixture(`learn-${p.id}.ino`), `${p.id}: fixture is the project's sketch (recompile it if the sketch changed)`);
  }
});

test("guided hints name the part and the pin: reversed LED, no resistor, non-PWM fade, wrong pin in code", async () => {
  const L = await learnLib();
  // LED in backwards: anode to the − rail, cathode towards the resistor.
  let b = L.bench("arduino-uno");
  b.rails();
  b.put("led", "led1", "anode", "e10", {}, 180);
  b.put("resistor", "r1", "1", "a11", { resistance: 220 });
  b.wire("D13", "c15");
  b.wire("a10", "tn1");
  let r = hintMatching((await evalGuide("blink", b.circuit)).ev, /backwards/);
  assert.ok(r, "backwards LED");
  assert.match(r.hint, /long leg \(Anode.*in e10\)/);
  assert.deepEqual(r.parts, ["led1"]);
  assert.equal(r.concept, "led");

  // No resistor: the pin straight to the anode.
  b = L.bench("arduino-uno");
  b.rails();
  b.put("led", "led1", "cathode", "e10");
  b.put("resistor", "r1", "1", "a20", { resistance: 220 });
  b.wire("D13", "c11");
  b.wire("a10", "tn1");
  r = hintMatching((await evalGuide("blink", b.circuit)).ev, /no resistor between D13/);
  assert.ok(r, "no resistor");
  assert.equal(r.concept, "led-resistor");

  // Fade on D13: not a PWM pin.
  b = L.bench("arduino-uno");
  b.rails();
  L.ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D13" });
  r = hintMatching((await evalGuide("fade", b.circuit)).ev, /can't fade/);
  assert.ok(r, "non-PWM fade");
  assert.deepEqual(r.pins, ["uno.D13"]);
  assert.equal(r.concept, "pwm");

  // The sketch blinks pin 12, the LED is on D13.
  const blink = L.getGuided("blink");
  const code = L.guidedCode(blink, { board: getBoardProfile("arduino-uno") }).replace(/\b13\b/g, "12");
  r = hintMatching((await evalGuide("blink", blink.solution("arduino-uno"), { code })).ev, /sets pin 12 as an OUTPUT, but .* is on D13/);
  assert.ok(r, "wrong pin in code");
});

test("guided hints: button on one side, missing pull-down, LDR without its resistor, BMP280 on 5 V, servo grounds not joined", async () => {
  const L = await learnLib();
  // Pin and GND both on side 1 of the button.
  let b = L.bench("arduino-uno");
  b.rails();
  L.ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D13" });
  b.put("push-button", "btn1", "1a", "e30");
  b.wire("D2", "a30");
  b.wire("b30", "bn3");
  let r = hintMatching((await evalGuide("button-led", b.circuit)).ev, /Both D2 and GND go to side 1/);
  assert.ok(r, "same side");
  assert.equal(r.concept, "button");

  // Button to 5 V and nothing pulling the pin down.
  b = L.bench("arduino-uno");
  b.rails();
  L.ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D13" });
  b.put("push-button", "btn1", "1a", "e30");
  b.wire("D2", "a30");
  b.wire("j32", "bp3");
  r = hintMatching((await evalGuide("button-led", b.circuit)).ev, /floats/);
  assert.ok(r, "no pull-down");
  assert.equal(r.concept, "pull-up");

  // LDR between 5 V and A0 with no fixed resistor.
  b = L.bench("arduino-uno");
  b.rails();
  L.ledOnBreadboard(b, { id: "led1", rid: "r1", col: 10, pin: "D9" });
  b.put("ldr", "ldr1", "1", "e30");
  b.wire("A0", "a30");
  b.wire("a32", "tp32");
  r = hintMatching((await evalGuide("night-light", b.circuit)).ev, /voltage divider/);
  assert.ok(r, "LDR alone");
  assert.equal(r.concept, "divider");

  // BMP280 powered from 5 V.
  b = L.bench("arduino-uno");
  b.place("bmp280", "bmp1", 60, 0);
  b.wire("bmp1.VCC", "5V");
  b.wire("bmp1.GND", "GND");
  b.wire("bmp1.SDA", "A4");
  b.wire("bmp1.SCL", "A5");
  r = hintMatching((await evalGuide("weather-station", b.circuit)).ev, /on 5 V, but this board runs on 3\.3 V/);
  assert.ok(r, "BMP280 on 5 V");
  assert.equal(r.concept, "logic-levels");

  // Servo on its own supply, but that supply's GND isn't joined to the board's.
  b = L.bench("arduino-uno");
  b.place("usb-power", "usb1", 60, -7);
  b.wire("usb1.5V", "tp50");
  b.wire("usb1.GND", "tn50");
  b.place("servo", "servo1", 60, 20);
  b.wire("servo1.VCC", "tp40");
  b.wire("servo1.GND", "tn40");
  b.wire("servo1.SIG", "D9");
  r = hintMatching((await evalGuide("servo-sweep", b.circuit)).ev, /Join the two grounds/);
  assert.ok(r, "grounds not joined");
});

test("guide progress: saved inside the circuit, and cleaned", async () => {
  const { cleanGuide } = await import("../lib/learn/index.js");
  const base = createStarter("arduino-uno", "empty").circuit;
  let { circuit } = sanitizeCircuit({ ...base, guide: { id: "blink", done: ["try", "try", "wire"], completedAt: "2026-12-01T10:00:00Z", extra: 1 } });
  assert.deepEqual(circuit.guide, { id: "blink", done: ["try", "wire"], completedAt: "2026-12-01T10:00:00.000Z" });
  ({ circuit } = sanitizeCircuit({ ...base, guide: { id: "Not An Id!", done: [] } }));
  assert.equal(circuit.guide, undefined);
  ({ circuit } = sanitizeCircuit({ ...base, guide: { id: "blink", done: "x", completedAt: "never" } }));
  assert.deepEqual(circuit.guide, { id: "blink", done: [] });
  assert.equal(sanitizeCircuit(base).circuit.guide, undefined, "plain projects have no guide");
  assert.deepEqual(cleanGuide({ id: "blink", done: ["try", "nope"] }), { id: "blink", done: ["try"] });
  assert.equal(cleanGuide({ id: "no-such-project" }), null);
});

test("schematic: chains from board pins to GND / 5 V, branches, modules with net labels", async () => {
  const { layoutSchematic } = await import("../lib/schematic.js");
  const { getGuided } = await import("../lib/learn/index.js");
  const lay = (id) => {
    const c = getGuided(id).solution("arduino-uno");
    return layoutSchematic(c, buildNetlist(c));
  };
  const sig = (row) => row.items.map((i) => (i.kind === "part" ? i.title : i.kind === "net" || i.kind === "rail" ? `${i.kind}:${i.label}` : i.kind)).join(" ");
  let s = lay("blink");
  assert.equal(s.rows.length, 1);
  assert.deepEqual(s.rows[0].start, { pin: "D13" });
  assert.equal(sig(s.rows[0]), "R1 LED1 gnd");
  assert.equal(s.rows[0].items[1].flip, false, "LED drawn anode first");
  assert.ok(s.board.pins.some((p) => p.id === "GND"));

  s = lay("night-light");
  const a0 = s.rows.filter((r) => r.start.pin === "A0" || r.start.branch != null);
  assert.deepEqual(a0.map(sig), ["LDR1 rail:5V", "R2 gnd"], "LDR to 5 V, 10 kΩ branch to GND");

  s = lay("weather-station");
  const bmp = s.modules.find((m) => m.id === "bmp1");
  assert.deepEqual(Object.fromEntries(bmp.pins.map((p) => [p.id, p.net])), { VCC: "3V3", GND: "GND", SCL: "A5", SDA: "A4" });

  s = lay("plant-watering");
  assert.ok(s.modules.some((m) => m.id === "relay1" && m.pins.some((p) => p.id === "IN" && p.net === "D7")));
  assert.ok(s.width > 0 && s.height > 0 && s.loose.length === 0);

  const empty = layoutSchematic(emptyCircuit(), buildNetlist(emptyCircuit()));
  assert.equal(empty.board, null);
  assert.equal(empty.rows.length + empty.modules.length, 0);
});

test("schematic: labels stay clear of each other in every guided project and example", async () => {
  const { SCH, VALUE_Y, layoutSchematic, textWidth, titleY } = await import("../lib/schematic.js");
  const { GUIDED } = await import("../lib/learn/index.js");
  const { STARTERS, createStarter } = await import("../lib/templates.js");
  const circuits = [...GUIDED.map((g) => [g.id, g.solution("arduino-uno")]), ...STARTERS.map((s) => [s.id, createStarter("arduino-uno", s.id).circuit])];
  for (const [id, c] of circuits) {
    const s = layoutSchematic(c, buildNetlist(c));
    for (const [i, r] of s.rows.entries()) {
      const top = Math.min(...r.items.filter((it) => it.kind === "part").map((it) => titleY(it.symbol)));
      if (i) assert.ok(r.y + top - 8 > s.rows[i - 1].y + VALUE_Y + 3, `${id}: the names in row ${i + 1} clear the values above`);
      if (r.start.pin) assert.equal(r.y, s.board.pins.find((p) => p.id === r.start.pin).y, `${id}: ${r.start.pin} lines up with its row`);
      if (r.start.branch != null) assert.ok(s.rows[r.start.branch].y < r.y, `${id}: a branch hangs below its pin`);
    }
    if (s.board) assert.ok(s.board.y + s.board.h > Math.max(...s.board.pins.map((p) => p.y)), `${id}: the board holds its pins`);
    for (const m of s.modules) {
      assert.ok(textWidth(m.title) + textWidth(m.label) + 16 <= m.w, `${id}: ${m.title} ${m.label} fits its box`);
      assert.ok(m.w <= SCH.modMaxW && m.x + m.w < s.width);
    }
  }
});

test("build sheet: shopping list, holes, jumpers, libraries and safety notes", async () => {
  const { buildSheet } = await import("../lib/buildSheet.js");
  const { getGuided, guidedCode } = await import("../lib/learn/index.js");
  const UNO = getBoardProfile("arduino-uno");
  const sheetOf = (id) => {
    const p = getGuided(id);
    const c = p.solution("arduino-uno");
    return buildSheet({ circuit: c, netlist: buildNetlist(c), board: UNO, files: [{ name: "sketch.ino", content: guidedCode(p, { board: UNO }) }] });
  };
  let s = sheetOf("blink");
  assert.deepEqual(s.shopping.map((g) => `${g.n}× ${g.label}`), ["1× Arduino Uno R3", "1× Breadboard (830 points)", "1× 220 Ω resistor", "1× Red LED (5 mm)", "4× Jumper wires"]);
  assert.deepEqual(s.placement.find((p) => p.id === "led1").pins.map((x) => x.at), ["e10", "e11"]);
  assert.ok(s.wires.some((w) => w.from === "Arduino Uno R3 D13" && w.to === "breadboard c15"));
  assert.ok(s.wires.some((w) => w.from === "Arduino Uno R3 GND" && w.to === "top − rail"));
  assert.ok(s.notes.some((n) => /long leg/.test(n)));
  assert.deepEqual(s.toFix, []);
  s = sheetOf("weather-station");
  assert.deepEqual(s.libraries.sort(), ["Adafruit_BMP280.h", "Adafruit_GFX.h", "Adafruit_SSD1306.h"]);
  assert.ok(s.notes.some((n) => /3V3/.test(n)));
  s = sheetOf("servo-sweep");
  assert.ok(s.notes.some((n) => /separate 5 V supply/.test(n)));
  assert.ok(!s.libraries.length, "Servo.h comes with the IDE");
});
