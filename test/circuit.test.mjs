/** The circuit document: parts, breadboard, editing, saving rules, wiring checks, board dimensions. */
import assert from "node:assert/strict";
import test from "node:test";

import { PITCH, LAB_LIMITS } from "../lib/constants.js";
import { getComponentDef, COMPONENT_TYPES, cleanProperties } from "../lib/components.js";
import { BOARD_PROFILES, codePinName } from "../lib/boards.js";
import { breadboardBuses } from "../lib/breadboard.js";
import { canMount, pinWorld, pivotOf, rotateLocal } from "../lib/geometry.js";
import { describePin } from "../lib/pinInfo.js";
import { buildNetlist, describeNets } from "../lib/netlist.js";
import { addComponent, addWire, applyCircuitPatch, copyFragment, deleteItems, moveComponents, pasteFragment, rotateComponents, reconnectWire, updateComponent, updateWire } from "../lib/ops.js";
import { formatOhms, measure } from "../lib/meter.js";
import { emptyCircuit, migrateCircuit, sanitizeCircuit, sanitizeFiles } from "../lib/schema.js";
import { createStarter } from "../lib/templates.js";
import { validateCircuit } from "../lib/validate.js";
import { parseAssistantReply } from "../lib/assistantParse.js";
import { build, codes } from "./helpers.mjs";

/* ───────── Registry & boards ───────── */

test("every part has pins, unique pin ids, valid roles and no simulation claims", () => {
  const roles = new Set(["gpio", "power-out", "ground", "power-in", "signal-in", "signal-out", "analog-out", "i2c-sda", "i2c-scl", "passive", "load", "load-terminal", "control", "nc", "hole"]);
  for (const type of COMPONENT_TYPES) {
    const def = getComponentDef(type);
    assert.ok(def.pins.length > 0, type);
    assert.equal(new Set(def.pins.map((p) => p.id)).size, def.pins.length, `${type} duplicate pin ids`);
    for (const p of def.pins) {
      assert.ok(roles.has(p.role), `${type}.${p.id} role ${p.role}`);
      // Parts that plug into a breadboard must sit on the 0.1" grid; female-header boards (Uno) follow their drawing.
      if (def.mount !== false) assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y), `${type}.${p.id} off the 0.1" grid`);
      assert.ok(!p.id.includes("."), `${type}.${p.id} contains a dot`);
    }
    // Only the DC estimate exists; nothing may claim a fuller simulation. Breadboards are wiring only.
    assert.ok(["none", "dc-estimate"].includes(def.simulation.status), `${type} claims ${def.simulation.status}`);
    if (def.breadboard) assert.equal(def.simulation.status, "none", type);
    for (const bus of def.buses) for (const id of bus) assert.ok(def.pinById.has(id), `${type} bus pin ${id}`);
  }
});

test("board profiles only describe pins that exist on their part", () => {
  for (const b of Object.values(BOARD_PROFILES)) {
    const def = getComponentDef(b.componentType);
    for (const pinId of Object.keys(b.pins)) assert.ok(def.pinById.has(pinId), `${b.id}: ${pinId}`);
    assert.ok(def.pinById.has(b.i2c.sda) && def.pinById.has(b.i2c.scl), `${b.id} I2C pins`);
  }
  assert.equal(codePinName(BOARD_PROFILES["esp32-devkit"], "D25"), "25");
  assert.equal(codePinName(BOARD_PROFILES["esp32-devkit"], "VP"), "36");
  assert.equal(codePinName(BOARD_PROFILES["arduino-uno"], "A0"), "A0");
  assert.equal(codePinName(BOARD_PROFILES["arduino-uno"], "D8"), "8");
});

test("property cleaning keeps valid values and resets bad ones", () => {
  const r = getComponentDef("resistor");
  assert.deepEqual(cleanProperties(r, { resistance: 330, junk: 1 }), { resistance: 330 });
  assert.deepEqual(cleanProperties(r, { resistance: -5 }), { resistance: 220 });
  assert.deepEqual(cleanProperties(getComponentDef("led"), { color: "purple" }), { color: "red" });
});

/* ───────── Breadboard connectivity ───────── */

test("breadboard columns join a–e and f–j separately; rails run the length", () => {
  const c = build([["breadboard-full", "bb1"]], []);
  const nl = buildNetlist(c);
  assert.equal(nl.netOf("bb1.a1"), nl.netOf("bb1.e1"));
  assert.equal(nl.netOf("bb1.f1"), nl.netOf("bb1.j1"));
  assert.notEqual(nl.netOf("bb1.e1"), nl.netOf("bb1.f1"), "centre channel separates halves");
  assert.notEqual(nl.netOf("bb1.a1"), nl.netOf("bb1.a2"), "columns are separate");
  assert.equal(nl.netOf("bb1.tp1"), nl.netOf("bb1.tp50"));
  assert.notEqual(nl.netOf("bb1.tp1"), nl.netOf("bb1.tn1"));
  const split = breadboardBuses("breadboard-full", { splitRails: true }).filter((b) => b[0].startsWith("tp"));
  assert.equal(split.length, 2, "split rails are two nodes");
  assert.equal(getComponentDef("breadboard-full").pins.length, 830);
  assert.equal(getComponentDef("breadboard-half").pins.length, 400);
});

test("a part dropped on the breadboard is mounted into the holes under its pins", () => {
  let c = build([["breadboard-full", "bb1"]], []);
  // Hole e10 sits at ((10 + 1) * PITCH, 9 * PITCH) on a board at the origin.
  c = addComponent(c, "led", { x: 11 * PITCH, y: 6 * PITCH }, { id: "led1" }).circuit;
  const mounts = c.connections.filter((k) => k.kind === "mount").map((k) => `${k.from}>${k.to}`).sort();
  assert.deepEqual(mounts, ["led1.anode>bb1.e11", "led1.cathode>bb1.e10"]);
  // Moving it off the board removes the mounts; moving the board carries the part.
  const off = moveComponents(c, ["led1"], 0, -40 * PITCH);
  assert.equal(off.connections.filter((k) => k.kind === "mount").length, 0);
  const carried = moveComponents(c, ["bb1"], 5 * PITCH, 5 * PITCH);
  assert.equal(carried.connections.filter((k) => k.kind === "mount").length, 2, "LED travels with the breadboard");
  assert.deepEqual(carried.layout.components.led1, { x: 16 * PITCH, y: 11 * PITCH, rotation: 0 });
});

test("rotation keeps pins on the grid", () => {
  for (const type of COMPONENT_TYPES) {
    const def = getComponentDef(type);
    if (def.breadboard || def.mount === false) continue;
    for (const rotation of [90, 180, 270]) {
      for (const pin of def.pins) {
        const w = pinWorld(def, pin, { x: 0, y: 0, rotation });
        assert.ok(Number.isInteger(w.x / PITCH) && Number.isInteger(w.y / PITCH), `${type}.${pin.id} @${rotation}`);
      }
    }
  }
  assert.deepEqual(rotateLocal(1, 0, 90, { x: 0, y: 0 }), { x: 0, y: 1 });
  assert.deepEqual(rotateLocal(1, 0, 360 - 90, { x: 0, y: 0 }), { x: 0, y: -1 });
});

/* ───────── Editing operations ───────── */

test("wires refuse duplicates and self-loops; delete removes attached wires", () => {
  let c = build([["led", "led1"], ["resistor", "r1"]], [["led1.anode", "r1.1"]]);
  assert.ok(addWire(c, "r1.1", "led1.anode").error, "reverse duplicate rejected");
  assert.ok(addWire(c, "r1.1", "r1.1").error, "self-loop rejected");
  assert.ok(addWire(c, "r1.1", "nope.1").error, "unknown pin rejected");
  c = deleteItems(c, { components: ["r1"] });
  assert.equal(c.connections.length, 0);
  assert.equal(Object.keys(c.layout.wires).length, 0);
});

test("copy and paste gives fresh ids and keeps internal wires", () => {
  const c = build([["led", "led1"], ["resistor", "r1"]], [["led1.anode", "r1.1"]]);
  const frag = copyFragment(c, ["led1", "r1"]);
  const { circuit, ids } = pasteFragment(c, frag);
  assert.deepEqual(ids.sort(), ["led2", "r2"]);
  assert.ok(circuit.connections.some((k) => [k.from, k.to].sort().join() === ["led2.anode", "r2.1"].join()));
});

test("rotating and editing properties", () => {
  let c = build([["led", "led1"]], []);
  c = rotateComponents(c, ["led1"]);
  assert.equal(c.layout.components.led1.rotation, 90);
  c = updateComponent(c, "led1", { properties: { color: "blue" }, label: "Status" });
  assert.equal(c.components[0].properties.color, "blue");
  assert.equal(c.components[0].label, "Status");
});

/* ───────── Schema ───────── */

test("sanitize drops invalid parts, pins and duplicates — and keeps the rest", () => {
  const c = build([["led", "led1"], ["resistor", "r1"]], [["led1.anode", "r1.1"]]);
  const raw = JSON.parse(JSON.stringify(c));
  raw.components.push({ id: "x1", type: "flux-capacitor" }, { id: "led1", type: "led" }, { id: "Bad Id", type: "led" });
  raw.connections.push({ id: "w9", from: "r1.1", to: "led1.anode", kind: "wire" }, { id: "w10", from: "led1.ghost", to: "r1.2", kind: "wire" });
  raw.layout.components.led1.rotation = 45;
  const { circuit, dropped } = sanitizeCircuit(raw);
  assert.equal(circuit.components.length, 2);
  assert.equal(circuit.connections.length, 1);
  assert.equal(circuit.layout.components.led1.rotation, 0);
  assert.equal(dropped.length, 5);
});

test("newer schema versions are refused, not silently truncated", () => {
  assert.throws(() => migrateCircuit({ schemaVersion: 99 }), /newer version/);
  assert.equal(migrateCircuit(null).schemaVersion, 1);
});

test("file rules: names, duplicates and size", () => {
  const { files, dropped } = sanitizeFiles([
    { name: "sketch.ino", content: "void setup(){}" },
    { name: "Sketch.ino", content: "" },
    { name: "../evil.ino", content: "" },
    { name: "notes.exe", content: "" },
    { name: "big.h", content: "x".repeat(LAB_LIMITS.fileBytes + 1) }
  ]);
  assert.deepEqual(files.map((f) => f.name), ["sketch.ino"]);
  assert.equal(dropped.length, 4);
});

test("starter projects are valid and free of warnings on every board", () => {
  for (const board of Object.keys(BOARD_PROFILES)) {
    for (const starter of ["empty", "blink", "button-led"]) {
      const { circuit, files } = createStarter(board, starter);
      const { dropped } = sanitizeCircuit(JSON.parse(JSON.stringify(circuit)));
      assert.deepEqual(dropped, [], `${board}/${starter} round-trips`);
      const bad = validateCircuit(circuit, { board }).issues.filter((i) => i.severity !== "info");
      assert.deepEqual(bad.map((i) => i.title), [], `${board}/${starter}`);
      assert.match(files[0].content, /void setup\(\)/);
    }
  }
  const blink = createStarter("esp32-devkit", "blink");
  assert.ok(describeNets(blink.circuit).some((n) => n.includes("esp32.D25") && n.includes("r1.2")));
  assert.match(blink.files[0].content, /LED_PIN = 25/);
});

/* ───────── Validation ───────── */

test("short circuit: supply wired to GND", () => {
  const c = build([["esp32-devkit", "esp32"]], [["esp32.3V3", "esp32.GND_L"]]);
  assert.ok(codes(c, "esp32-devkit").includes("error:short-circuit"));
});

test("two different supplies joined", () => {
  const c = build([["arduino-uno", "uno"]], [["uno.5V", "uno.3V3"]]);
  assert.ok(codes(c, "arduino-uno").includes("error:supply-conflict"));
});

test("LED without resistor on a GPIO, and across a supply", () => {
  const gpio = build([["esp32-devkit", "esp32"], ["led", "led1"]], [["esp32.D25", "led1.anode"], ["led1.cathode", "esp32.GND_R"]]);
  assert.ok(codes(gpio, "esp32-devkit").includes("warning:led-no-resistor"));
  const supply = build([["arduino-uno", "uno"], ["led", "led1"]], [["uno.5V", "led1.anode"], ["led1.cathode", "uno.GND1"]]);
  assert.ok(codes(supply, "arduino-uno").includes("error:led-no-resistor"));
});

test("a two-legged part with one leg open is flagged", () => {
  const open = build([["esp32-devkit", "esp32"], ["led", "led1"]], [["esp32.D26", "led1.anode"]]);
  const issues = validateCircuit(open, { board: "esp32-devkit" }).issues.filter((i) => i.code === "open-leg");
  assert.equal(issues.length, 1);
  assert.deepEqual(issues[0].pins, ["led1.cathode"]);
  const closed = build([["esp32-devkit", "esp32"], ["led", "led1"], ["resistor", "r1"]], [["esp32.D26", "r1.1"], ["r1.2", "led1.anode"], ["led1.cathode", "esp32.GND_L"]]);
  assert.ok(!codes(closed, "esp32-devkit").some((x) => x.endsWith(":open-leg")));
});

test("LED current: too much, fine, reversed", () => {
  const mk = (ohms) =>
    build([["arduino-uno", "uno"], ["led", "led1"], ["resistor", "r1", { resistance: ohms }]], [["uno.D8", "r1.1"], ["r1.2", "led1.anode"], ["led1.cathode", "uno.GND1"]]);
  assert.ok(codes(mk(47), "arduino-uno").includes("warning:led-current"), "47 Ω on 5 V is ~64 mA");
  assert.ok(!codes(mk(220), "arduino-uno").some((x) => x.includes("led-")), "220 Ω is fine");
  assert.ok(codes(mk(1000000), "arduino-uno").includes("info:led-dim"));
  const reversed = build([["arduino-uno", "uno"], ["led", "led1"], ["resistor", "r1"]], [["uno.D8", "r1.1"], ["r1.2", "led1.cathode"], ["led1.anode", "uno.GND1"]]);
  assert.ok(codes(reversed, "arduino-uno").includes("warning:led-reversed"));
});

test("HC-SR04 on 5 V: its ECHO into an ESP32 pin is flagged; on an Uno it's fine", () => {
  const esp = build([["esp32-devkit", "esp32"], ["hc-sr04", "s1"]], [["esp32.VIN", "s1.VCC"], ["s1.GND", "esp32.GND_L"], ["esp32.D5", "s1.TRIG"], ["esp32.D18", "s1.ECHO"]]);
  assert.ok(codes(esp, "esp32-devkit").includes("error:input-over-voltage"));
  const uno = build([["arduino-uno", "uno"], ["hc-sr04", "s1"]], [["uno.5V", "s1.VCC"], ["s1.GND", "uno.GND1"], ["uno.D9", "s1.TRIG"], ["uno.D10", "s1.ECHO"]]);
  assert.ok(!codes(uno, "arduino-uno").includes("error:input-over-voltage"));
});

test("servo on the 3.3 V pin is under-voltage; module over-voltage is an error", () => {
  const servo = build([["esp32-devkit", "esp32"], ["servo", "sv1"]], [["esp32.3V3", "sv1.VCC"], ["sv1.GND", "esp32.GND_R"], ["esp32.D13", "sv1.SIG"]]);
  assert.ok(codes(servo, "esp32-devkit").includes("warning:under-voltage"));
  const bmp = build([["arduino-uno", "uno"], ["bmp280", "b1"]], [["uno.5V", "b1.VCC"], ["b1.GND", "uno.GND1"], ["uno.A4", "b1.SDA"], ["uno.A5", "b1.SCL"]]);
  assert.ok(codes(bmp, "arduino-uno").includes("error:over-voltage"));
});

test("motor straight on a GPIO is an error", () => {
  const c = build([["arduino-uno", "uno"], ["dc-motor", "m1"]], [["uno.D9", "m1.1"], ["m1.2", "uno.GND1"]]);
  assert.ok(codes(c, "arduino-uno").includes("error:motor-on-gpio"));
});

test("I2C: swapped lines and non-I2C pins on the Uno", () => {
  const swapped = build([["arduino-uno", "uno"], ["oled", "o1"]], [["uno.5V", "o1.VCC"], ["o1.GND", "uno.GND1"], ["uno.A5", "o1.SDA"], ["uno.A4", "o1.SCL"]]);
  assert.ok(validateCircuit(swapped, { board: "arduino-uno" }).issues.some((i) => i.code === "i2c-pins" && /swapped/.test(i.title)));
  const wrong = build([["arduino-uno", "uno"], ["oled", "o1"]], [["uno.5V", "o1.VCC"], ["o1.GND", "uno.GND1"], ["uno.D2", "o1.SDA"], ["uno.D3", "o1.SCL"]]);
  assert.ok(codes(wrong, "arduino-uno").includes("warning:i2c-pins"));
  // Uno SDA header pin is the same as A4 — not a "two pins joined" clash.
  const sdaPin = build([["arduino-uno", "uno"], ["oled", "o1"]], [["uno.5V", "o1.VCC"], ["o1.GND", "uno.GND1"], ["uno.SDA", "o1.SDA"], ["uno.SCL", "o1.SCL"]]);
  assert.ok(!codes(sdaPin, "arduino-uno").some((x) => x.includes("gpio-joined") || x.includes("i2c-pins")));
});

test("buttons: to GND is fine (INPUT_PULLUP), to 3.3 V without pull-down floats", () => {
  const toGnd = build([["esp32-devkit", "esp32"], ["push-button", "b1"]], [["esp32.D27", "b1.1a"], ["b1.2a", "esp32.GND_L"]]);
  assert.ok(codes(toGnd, "esp32-devkit").includes("info:button-pullup"));
  const toVcc = build([["esp32-devkit", "esp32"], ["push-button", "b1"]], [["esp32.D27", "b1.1a"], ["b1.2a", "esp32.3V3"]]);
  assert.ok(codes(toVcc, "esp32-devkit").includes("warning:floating-input"));
  const withPulldown = build([["esp32-devkit", "esp32"], ["push-button", "b1"], ["resistor", "r1", { resistance: 10000 }]], [["esp32.D27", "b1.1a"], ["b1.2a", "esp32.3V3"], ["esp32.D27", "r1.1"], ["r1.2", "esp32.GND_L"]]);
  assert.ok(!codes(withPulldown, "esp32-devkit").includes("warning:floating-input"));
});

test("ESP32 specifics: input-only pins, GPIO12 pulled high, analog on a digital-only pin", () => {
  const inputOnly = build([["esp32-devkit", "esp32"], ["servo", "sv1"], ["usb-power", "u1"]], [["u1.5V", "sv1.VCC"], ["sv1.GND", "u1.GND"], ["u1.GND", "esp32.GND_L"], ["esp32.D34", "sv1.SIG"]]);
  assert.ok(codes(inputOnly, "esp32-devkit").includes("warning:input-only"));
  const d12 = build([["esp32-devkit", "esp32"], ["resistor", "r1", { resistance: 10000 }]], [["esp32.D12", "r1.1"], ["r1.2", "esp32.3V3"]]);
  assert.ok(codes(d12, "esp32-devkit").includes("warning:strapping-pin"));
  const pot = build([["esp32-devkit", "esp32"], ["potentiometer", "p1"]], [["esp32.3V3", "p1.3"], ["p1.1", "esp32.GND_L"], ["esp32.D23", "p1.wiper"]]);
  assert.ok(codes(pot, "esp32-devkit").includes("warning:not-analog"));
});

test("power checks: unpowered module, missing ground, reversed supply", () => {
  const unpowered = build([["esp32-devkit", "esp32"], ["dht22", "d1"]], [["esp32.D4", "d1.DATA"], ["d1.GND", "esp32.GND_L"]]);
  assert.ok(codes(unpowered, "esp32-devkit").includes("warning:unpowered"));
  const noGround = build([["esp32-devkit", "esp32"], ["dht22", "d1"]], [["esp32.3V3", "d1.VCC"], ["esp32.D4", "d1.DATA"]]);
  assert.ok(codes(noGround, "esp32-devkit").includes("warning:ground-missing"));
  const reversed = build([["esp32-devkit", "esp32"], ["dht22", "d1"]], [["esp32.GND_L", "d1.VCC"], ["d1.GND", "esp32.3V3"]]);
  const r = codes(reversed, "esp32-devkit");
  assert.ok(r.includes("error:power-reversed") && r.includes("error:ground-on-supply"));
});

test("strip current from a board pin, and a board that doesn't match the project", () => {
  const strip = build([["arduino-uno", "uno"], ["led-strip", "s1", { ledCount: 30 }]], [["uno.5V", "s1.5V"], ["s1.GND", "uno.GND1"], ["uno.D6", "s1.DIN"]]);
  assert.ok(codes(strip, "arduino-uno").includes("warning:supply-current"));
  const mismatch = build([["arduino-uno", "uno"]], []);
  assert.ok(codes(mismatch, "esp32-devkit").includes("warning:board-mismatch"));
});

/* ───────── AI patch handling ───────── */

test("assistant replies: code and circuit blocks are parsed and checked", () => {
  const circuit = createStarter("esp32-devkit", "empty").circuit;
  const reply = [
    "Here's a night light.",
    "```cpp file=sketch.ino",
    "void setup() {}",
    "void loop() {}",
    "```",
    "```lab-circuit",
    JSON.stringify({
      add: [
        { ref: "ldr", type: "ldr" },
        { ref: "rx", type: "resistor", properties: { resistance: 10000 } },
        { ref: "bad", type: "warp-core" }
      ],
      connect: [
        { from: "ldr.1", to: "esp32.3V3" },
        { from: "ldr.2", to: "esp32.D34" },
        { from: "rx.1", to: "esp32.D34" },
        { from: "rx.2", to: "esp32.GND_L" },
        { from: "rx.9", to: "esp32.D2" }
      ]
    }),
    "```"
  ].join("\n");
  const parsed = parseAssistantReply(reply, circuit);
  assert.equal(parsed.text.trim(), "Here's a night light.");
  assert.equal(parsed.code.length, 1);
  assert.equal(parsed.code[0].file, "sketch.ino");
  assert.equal(parsed.circuit.add.length, 2);
  assert.equal(parsed.circuit.connect.length, 4);
  assert.equal(parsed.circuit.problems.length, 2);
  const applied = applyCircuitPatch(circuit, parsed.circuit);
  assert.equal(applied.added.length, 2);
  assert.equal(applied.wires, 4);
  const nets = describeNets(applied.circuit);
  assert.ok(nets.some((n) => n.includes("esp32.D34") && n.length === 3));
});

test("assistant replies with broken JSON or unsafe file names are ignored, not applied", () => {
  const circuit = createStarter("arduino-uno", "empty").circuit;
  const parsed = parseAssistantReply("ok\n```lab-circuit\n{not json\n```\n```cpp file=../../etc/passwd\nx\n```", circuit);
  assert.equal(parsed.circuit, null);
  assert.equal(parsed.code.length, 0);
  assert.ok(parsed.notes.length >= 2);
});

test("wire style (solid core) survives save, recolour, bend edits and copy/paste; unknown styles are dropped", () => {
  let c = addComponent(emptyCircuit(), "led", { x: 0, y: 0 }, { id: "a" }).circuit;
  c = addComponent(c, "resistor", { x: 100, y: 0 }, { id: "b" }).circuit;
  const w = addWire(c, "a.anode", "b.1", { color: "red", style: "flat" });
  assert.equal(w.circuit.layout.wires[w.id].style, "flat");
  const plain = addWire(c, "a.anode", "b.1", { color: "red" });
  assert.equal(plain.circuit.layout.wires[plain.id].style, undefined, "jumper is the default and isn't stored");
  const recoloured = updateWire(w.circuit, w.id, { color: "blue", points: [{ x: 50, y: 50 }] });
  assert.equal(recoloured.layout.wires[w.id].style, "flat");
  assert.equal(updateWire(recoloured, w.id, { style: "jumper" }).layout.wires[w.id].style, undefined);
  const saved = sanitizeCircuit(JSON.parse(JSON.stringify(recoloured))).circuit;
  assert.equal(saved.layout.wires[w.id].style, "flat");
  const odd = JSON.parse(JSON.stringify(recoloured));
  odd.layout.wires[w.id].style = "<script>";
  assert.equal(sanitizeCircuit(odd).circuit.layout.wires[w.id].style, undefined);
  const pasted = pasteFragment(recoloured, copyFragment(recoloured, ["a", "b"]));
  const newWire = pasted.circuit.connections.find((k) => k.kind === "wire" && k.id !== w.id);
  assert.equal(pasted.circuit.layout.wires[newWire.id].style, "flat");
});

test("multimeter: wires read 0 Ω, resistors in series and parallel add up, open circuits read OL", () => {
  const c = build(
    [
      ["arduino-uno", "uno"],
      ["resistor", "r1", { resistance: 220 }],
      ["resistor", "r2", { resistance: 220 }],
      ["resistor", "r3", { resistance: 1000 }],
      ["led", "led1"]
    ],
    [
      ["uno.D13", "r1.1"],
      ["r1.2", "r2.1"],
      ["r1.1", "r3.1"],
      ["r2.2", "r3.2"],
      ["r3.2", "led1.anode"]
    ]
  );
  const n = buildNetlist(c);
  assert.equal(measure(c, n, "uno.D13", "r1.1").kind, "short");
  // r1 + r2 = 440 Ω in parallel with r3 = 1000 Ω → 305.6 Ω.
  const m = measure(c, n, "uno.D13", "led1.anode");
  assert.equal(m.kind, "resistance");
  assert.ok(Math.abs(m.ohms - (440 * 1000) / 1440) < 1e-6, String(m.ohms));
  assert.deepEqual(m.through, ["r1", "r2", "r3"]);
  // The LED isn't a resistor: nothing reads through it.
  assert.equal(measure(c, n, "uno.D13", "led1.cathode").kind, "open");
  assert.equal(measure(c, n, "uno.D13", "nope.1").kind, "invalid");
  assert.equal(formatOhms(0), "0.0 Ω");
  assert.equal(formatOhms(220), "220 Ω");
  assert.equal(formatOhms(305.555), "306 Ω");
  assert.equal(formatOhms(73.333), "73.3 Ω");
  assert.equal(formatOhms(4700), "4.70 kΩ");
  assert.equal(formatOhms(10000), "10.0 kΩ");
  assert.equal(formatOhms(null), "OL");
});

test("re-plugging a wire end keeps its look, refuses duplicates and never edits the old document", () => {
  const c = build(
    [
      ["led", "a"],
      ["resistor", "b"],
      ["resistor", "d"]
    ],
    [
      ["a.anode", "b.1"],
      ["a.cathode", "d.1"]
    ]
  );
  const w = c.connections.find((k) => k.from === "a.anode");
  const looked = updateWire(c, w.id, { color: "red", style: "flat", points: [{ x: 30, y: 30 }] });
  const before = JSON.stringify(looked);
  const r = reconnectWire(looked, w.id, "to", "b.2");
  assert.ok(r.ok);
  const moved = r.circuit.connections.find((k) => k.id === w.id);
  assert.deepEqual([moved.from, moved.to], ["a.anode", "b.2"]);
  assert.deepEqual(r.circuit.layout.wires[w.id], looked.layout.wires[w.id]);
  assert.equal(JSON.stringify(looked), before, "the earlier document is unchanged (undo)");
  const other = c.connections.find((k) => k.from === "a.cathode");
  assert.equal(reconnectWire(looked, w.id, "to", "a.anode").ok, false, "both ends on one pin");
  assert.equal(reconnectWire(looked, w.id, "to", "d.1").ok, true);
  const dup = reconnectWire(r.circuit, other.id, "to", "b.2");
  assert.equal(dup.ok, true);
  assert.equal(reconnectWire(dup.circuit, w.id, "from", "a.cathode").ok, false, "a.cathode–b.2 already exists");
  assert.equal(reconnectWire(looked, "w999", "to", "b.2").ok, false);
  assert.equal(reconnectWire(looked, w.id, "to", "zz.9").ok, false);
});

/* ───────── Physical accuracy of the boards ───────── */

const mm = (pitchUnits) => Math.round(pitchUnits * 2.54 * 100) / 100;

test("board outlines match their datasheets (mm) and every pin and hole sits on the PCB", () => {
  const esp = getComponentDef("esp32-devkit");
  assert.deepEqual([mm(esp.box.w), mm(esp.box.h)], [28.2, 51.8], "ESP32 DevKit V1 30-pin");
  assert.equal(mm(esp.pinById.get("D23").x - esp.pinById.get("EN").x), 25.4, "ESP32 pin rows are 1.0 in apart");
  assert.equal(mm(-esp.box.y), 6.4, "first ESP32 pin is 6.4 mm from the antenna end");
  const nano = getComponentDef("arduino-nano");
  assert.deepEqual([mm(nano.box.w), mm(nano.box.h)], [18, 43.2], "Nano (A000005)");
  assert.equal(mm(nano.pinById.get("D12").x - nano.pinById.get("D13").x), 15.24, "Nano rows are 0.6 in apart");
  assert.equal(mm(Math.max(...nano.holes.map((h) => h.y)) - Math.min(...nano.holes.map((h) => h.y))), 40.64, "Nano holes");
  const uno = getComponentDef("arduino-uno");
  assert.deepEqual([mm(uno.box.w), mm(uno.box.h)], [68.58, 53.34], "Uno R3 (A000066)");
  for (const def of [esp, nano, uno]) {
    const b = def.box;
    const inside = (x, y) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
    for (const p of def.pins) assert.ok(inside(p.x, p.y), `${def.type}.${p.id} is on the board`);
    for (const h of def.holes || []) assert.ok(inside(h.x, h.y), `${def.type} hole ${h.x},${h.y}`);
  }
});

test("Uno R3 headers and mounting holes match the A000066 drawing (mils from the lower-left corner)", () => {
  const def = getComponentDef("arduino-uno");
  const mil = (x, y) => [Math.round(x * 100), Math.round((20 - y) * 100)];
  const at = (id) => mil(def.pinById.get(id).x, def.pinById.get(id).y);
  const expected = {
    SCL: [740, 2000],
    AREF: [940, 2000],
    D8: [1640, 2000],
    D7: [1800, 2000], // the R3's 160 mil step between D8 and D7
    D0: [2500, 2000],
    NC: [1100, 100],
    VIN: [1800, 100],
    A0: [2000, 100],
    A5: [2500, 100]
  };
  for (const [id, xy] of Object.entries(expected)) assert.deepEqual(at(id), xy, id);
  const holes = def.holes.map((h) => mil(h.x, h.y).join(",")).sort();
  assert.deepEqual(holes, ["2600,1400", "2600,300", "550,100", "600,2000"]);
});

test("the Uno (female headers) never plugs into a breadboard, but its pins still take wires", () => {
  const base = build([["breadboard-full", "bb1"]], []);
  assert.equal(canMount(getComponentDef("arduino-uno")), false);
  assert.equal(canMount(getComponentDef("arduino-nano")), true);
  assert.equal(canMount(getComponentDef("breadboard-full")), false);
  // Dropped right over the breadboard, at the offset that used to plug 18 pins in, and others.
  for (const [dx, dy] of [[0, 0], [-7, 5], [7, 5], [3, 2]]) {
    const r = addComponent(base, "arduino-uno", { x: dx * PITCH, y: dy * PITCH }, { id: "uno" });
    assert.equal(r.circuit.connections.filter((k) => k.kind === "mount").length, 0, `offset ${dx},${dy}`);
  }
  const placed = addComponent(base, "arduino-uno", { x: 40 * PITCH, y: 30 * PITCH }, { id: "uno" }).circuit;
  const moved = moveComponents(placed, ["uno"], -47 * PITCH, -25 * PITCH);
  assert.equal(moved.connections.filter((k) => k.kind === "mount").length, 0, "moving it onto the board doesn't plug it in");
  const wired = addWire(moved, "uno.D13", "bb1.a5");
  assert.ok(wired.id, wired.error);
});

test("board pivots stay where saved projects expect them", () => {
  assert.deepEqual(pivotOf(getComponentDef("esp32-devkit")), { x: 5, y: 8 });
  assert.deepEqual(pivotOf(getComponentDef("arduino-nano")), { x: 3, y: 6 });
  assert.deepEqual(pivotOf(getComponentDef("arduino-uno")), { x: 15, y: 11 });
  const esp = getComponentDef("esp32-devkit");
  assert.deepEqual(pinWorld(esp, esp.pinById.get("EN"), { x: 0, y: 0, rotation: 90 }), { x: 13 * PITCH, y: 3 * PITCH });
  const nano = getComponentDef("arduino-nano");
  assert.deepEqual(pinWorld(nano, nano.pinById.get("D13"), { x: 0, y: 0, rotation: 90 }), { x: 9 * PITCH, y: 3 * PITCH });
});

test("physical fit: legs and jumper ends under a plugged-in ESP32 are flagged; the free row and flat wires aren't", () => {
  let c = build([["breadboard-full", "bb1"]], []);
  // Turned across the channel: one row of pins in row a, the other in row i (1.0 in apart).
  c = addComponent(c, "esp32-devkit", { x: 10 * PITCH, y: 2 * PITCH, rotation: 90 }, { id: "esp32" }).circuit;
  const mounted = c.connections.filter((k) => k.kind === "mount");
  assert.equal(mounted.length, 30);
  assert.ok(mounted.some((k) => k.from === "esp32.EN" && k.to === "bb1.a22"));
  assert.ok(mounted.some((k) => k.from === "esp32.D23" && k.to === "bb1.i22"));
  const flagged = (circ) => validateCircuit(circ, { board: "esp32-devkit" }).issues.filter((i) => i.code === "hole-under-board");
  assert.deepEqual(flagged(c), [], "the board on its own is fine");

  const under = addComponent(c, "led", { x: 11 * PITCH, y: 4 * PITCH }, { id: "led1" }).circuit; // row c, columns 10–11
  const f = flagged(under);
  assert.equal(f.length, 1);
  assert.equal(f[0].severity, "warning");
  assert.deepEqual(f[0].components, ["led1", "esp32"]);
  assert.deepEqual([...f[0].pins].sort(), ["led1.anode", "led1.cathode"]);

  const freeRow = addComponent(c, "led", { x: 11 * PITCH, y: 13 * PITCH }, { id: "led1" }).circuit; // row j
  assert.deepEqual(freeRow.connections.filter((k) => k.from.startsWith("led1.")).map((k) => k.to).sort(), ["bb1.j10", "bb1.j11"]);
  assert.deepEqual(flagged(freeRow), []);

  const jumper = addWire(c, "bb1.d12", "bb1.j40");
  assert.equal(flagged(jumper.circuit).length, 1);
  assert.deepEqual(flagged(jumper.circuit)[0].pins, ["bb1.d12"]);
  const flat = addWire(c, "bb1.d12", "bb1.j40", { style: "flat" });
  assert.deepEqual(flagged(flat.circuit), [], "a solid-core wire can lie under the board");

  const unplugged = moveComponents(under, ["esp32"], 0, 40 * PITCH);
  assert.deepEqual(flagged(unplugged), [], "a board that isn't plugged in covers nothing");
});

test("pin details for the hover card come from the registry, board profile and netlist", () => {
  const { circuit } = createStarter("esp32-devkit", "blink");
  const nl = buildNetlist(circuit);
  const d34 = describePin(circuit, nl, "esp32.D34");
  assert.equal(d34.kind, "Input / output pin");
  assert.equal(d34.codeName, "34");
  assert.deepEqual(d34.caps, ["ADC1"]);
  assert.ok(d34.notes.some((n) => n.warn && /^Input only/.test(n.text)));
  assert.equal(d34.limits, "3.3 V logic · max 3.6 V in · about 20 mA out");
  assert.ok(describePin(circuit, nl, "esp32.D12").notes.some((n) => n.warn && /^Boot pin/.test(n.text)));
  const d25 = describePin(circuit, nl, "esp32.D25");
  assert.deepEqual(d25.caps, ["PWM", "ADC2", "DAC"]);
  assert.deepEqual(d25.connections, ["r1 · Lead 2"]);
  const hole = describePin(circuit, nl, "bb1.a10");
  assert.equal(hole.kind, "Breadboard hole — column 10, rows a–e");
  assert.equal(new Set(hole.connections).size, hole.connections.length, "joined pins with one name are listed once");
  assert.equal(describePin(circuit, nl, "esp32.3V3").limits, "3.3 V · up to about 500 mA");
  assert.equal(describePin(circuit, nl, "esp32.nope"), null);
  assert.equal(describePin(circuit, nl, "zz.1"), null);
  const uno = createStarter("arduino-uno", "blink").circuit;
  assert.equal(describePin(uno, null, "uno.VIN").limits, "Needs 7–12 V");
  assert.equal(describePin(uno, null, "uno.NC").kind, "Not connected inside");
  assert.deepEqual(describePin(uno, null, "uno.A4").connections, [], "no netlist, no connection list");
});
