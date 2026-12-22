/** Modules that talk to a running sketch, names and labels. */
import assert from "node:assert/strict";
import test from "node:test";

import { COMPONENT_TYPES } from "../lib/components.js";
import { buildNetlist } from "../lib/netlist.js";
import { addComponent, addWire } from "../lib/ops.js";
import { emptyCircuit } from "../lib/schema.js";
import { solveDC } from "../lib/dc.js";
import { getBoardProfile } from "../lib/boards.js";
import { partName, partNames } from "../lib/names.js";
import { partSupport } from "../lib/support.js";
import { parsePlotLine } from "../lib/plot.js";
import { build, near, runWith } from "./helpers.mjs";

/* ───────── Run: modules that talk to the sketch (I²C, DHT22, HC-SR04, WS2812) ───────── */
test("devices: Adafruit SSD1306 draws on the emulated OLED (shapes and text in the right place)", async () => {
  const { host, serial } = await runWith("oled", [{ id: "o", kind: "ssd1306", addr: 0x3c }], 500);
  assert.match(serial, /oled ok/);
  const s = host.get("o").state();
  assert.equal(s.on, true);
  assert.equal(s.w, 128);
  assert.equal(s.h, 64);
  const px = (x, y) => s.px[y * 128 + x];
  assert.equal(px(0, 0), 1); // fillRect(0,0,10,10)
  assert.equal(px(9, 9), 1);
  assert.equal(px(10, 10), 0);
  assert.equal(px(127, 63), 1); // drawPixel(127,63)
  // "Hi" at (20,30): the H's left stem
  assert.equal(px(20, 30), 1);
  assert.equal(px(20, 36), 1);
  const lit = s.px.reduce((a, b) => a + b, 0);
  assert.ok(lit > 100 && lit < 200, `lit ${lit}`);
  // Wrong address: Adafruit's begin() still returns true (it doesn't check the bus, same on real
  // hardware), but nothing reaches the screen.
  const off = await runWith("oled", [{ id: "o", kind: "ssd1306", addr: 0x3d }], 300);
  assert.equal(off.host.get("o").state().on, false);
});

test("devices: LiquidCrystal_I2C writes text and a custom character to the emulated 16×2 LCD", async () => {
  const { host } = await runWith("lcd", [{ id: "l", kind: "lcd1602", addr: 0x27 }], 1600);
  const s = host.get("l").state();
  assert.equal(s.on, true);
  assert.equal(s.backlight, true);
  assert.equal(String.fromCharCode(...s.rows[0]).trimEnd(), "Hello Lab");
  assert.equal(s.rows[1][3], 0); // custom char 0
  assert.equal(String.fromCharCode(...s.rows[1].slice(4)).trimEnd(), " 42");
  assert.deepEqual(s.cgram.slice(0, 8), [0, 10, 31, 31, 14, 4, 0, 0]);
});

test("devices: Adafruit BMP280 reads back exactly the temperature and pressure set in the Lab", async () => {
  const { serial, host } = await runWith("bmp", [{ id: "b", kind: "bmp280", addr: 0x76, values: { tempC: 21.5, pressureHpa: 1002.3 } }], 700);
  assert.match(serial, /T=21\.50 P=1002\.30/);
  host.get("b").update({ tempC: -12.25, pressureHpa: 870 });
  const { compensateT, compensateP, rawFor } = await import("../lib/avr/devices/bmp280.js");
  const raw = rawFor(-12.25, 870);
  const t = compensateT(raw.adcT);
  assert.equal(t.centi, -1225);
  assert.ok(Math.abs(compensateP(raw.adcP, t.tFine) / 256 - 87000) < 1);
  const missing = await runWith("bmp", [{ id: "b", kind: "bmp280", addr: 0x77, values: { tempC: 20, pressureHpa: 1000 } }], 300);
  assert.match(missing.serial, /no bmp/); // sketch asks for 0x76, module is on 0x77
});

test("devices: the DHT library reads the DHT22's temperature (negative too) and humidity", async () => {
  const { serial, host } = await runWith("dht", [{ id: "d", kind: "dht22", pins: { data: "D2" }, values: { tempC: -3.4, humidity: 61.2 } }], 2400);
  assert.match(serial, /H=61\.2 T=-3\.4/);
  assert.equal(host.get("d").reads, 1);
  const none = await runWith("dht", [], 2400);
  assert.match(none.serial, /dht fail/);
});

test("devices: HC-SR04 echo matches the distance; out of range times out", async () => {
  const near = await runWith("sonar", [{ id: "u", kind: "hcsr04", pins: { trig: "D9", echo: "D10" }, values: { distanceCm: 37 } }], 350);
  const cms = [...near.serial.matchAll(/cm=(\d+)/g)].map((m) => Number(m[1]));
  assert.ok(cms.length >= 2 && cms.every((c) => Math.abs(c - 37) <= 1), cms.join(","));
  const far = await runWith("sonar", [{ id: "u", kind: "hcsr04", pins: { trig: "D9", echo: "D10" }, values: { distanceCm: 450 } }], 350);
  // Nothing in range: a real HC-SR04 sends a ~38 ms echo, so the sketch prints ~650 cm.
  const farCm = Number(far.serial.match(/cm=(\d+)/)?.[1]);
  assert.ok(farCm > 600 && farCm < 700, String(farCm));
});

test("devices: Adafruit NeoPixel colours reach the emulated WS2812 strip (GRB order, latched)", async () => {
  const { host } = await runWith("strip", [{ id: "s", kind: "ws2812", pins: { din: "D6" }, count: 8 }], 80);
  const ch = host.changes();
  assert.deepEqual(ch.s.colors, [[255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [10, 20, 30]]);
  assert.equal(host.changes(), null); // nothing new until the sketch sends again
});

test("devices: wiring decides who the sketch can reach (power, A4/A5, data pin, address, clashes)", async () => {
  const { runDevices } = await import("../lib/avr/devices/wiring.js");
  const UNO = getBoardProfile("arduino-uno");
  const build = (parts, wires) => {
    let c = emptyCircuit("arduino-uno");
    for (const [type, id, at] of parts) c = addComponent(c, type, at, { id }).circuit;
    for (const [a, b] of wires) c = addWire(c, a, b).circuit;
    return c;
  };
  const parts = [["arduino-uno", "uno", { x: 0, y: 0 }], ["oled", "oled1", { x: 40, y: 0 }], ["lcd", "lcd1", { x: 60, y: 0 }], ["dht22", "dht1", { x: 40, y: 20 }], ["bmp280", "bmp1", { x: 60, y: 20 }]];
  const wires = [
    ["oled1.VCC", "uno.5V"], ["oled1.GND", "uno.GND1"], ["oled1.SDA", "uno.A4"], ["oled1.SCL", "uno.A5"],
    ["lcd1.VCC", "uno.5V"], ["lcd1.GND", "uno.GND1"], ["lcd1.SDA", "uno.SDA"], ["lcd1.SCL", "uno.A4"],
    ["dht1.VCC", "uno.5V"], ["dht1.GND", "uno.GND1"], ["dht1.DATA", "uno.D2"],
    ["bmp1.VCC", "uno.3V3"], ["bmp1.GND", "uno.GND1"], ["bmp1.SDA", "uno.A4"], ["bmp1.SCL", "uno.A5"], ["bmp1.SDO", "uno.3V3"]
  ];
  const circuit = build(parts, wires);
  const netlist = buildNetlist(circuit);
  const dc = solveDC(circuit, { netlist, inputs: { pins: {}, parts: {} } });
  const { devices, notes } = runDevices({ circuit, netlist, boardInst: "uno", profile: UNO, dc, controls: { dht1: { tempC: 30 } } });
  const byId = Object.fromEntries(devices.map((d) => [d.id, d]));
  assert.equal(byId.oled1?.addr, 0x3c);
  assert.equal(byId.bmp1?.addr, 0x77, "SDO to 3.3 V → 0x77");
  assert.deepEqual(byId.dht1?.pins, { data: "D2" });
  assert.equal(byId.dht1.values.tempC, 30);
  assert.equal(byId.dht1.values.humidity, 50);
  assert.ok(!byId.lcd1, "LCD with SCL on A4 isn't on the bus");
  assert.match(notes.find((n) => n.id === "lcd1")?.text || "", /SCL to A5/);
  // Unpowered module: not reachable.
  const c2 = build(parts.slice(0, 2), [["oled1.SDA", "uno.A4"], ["oled1.SCL", "uno.A5"]]);
  const n2 = buildNetlist(c2);
  const r2 = runDevices({ circuit: c2, netlist: n2, boardInst: "uno", profile: UNO, dc: solveDC(c2, { netlist: n2, inputs: { pins: {}, parts: {} } }) });
  assert.equal(r2.devices.length, 0);
  assert.match(r2.notes[0].text, /Not powered/);
});

test("names: parts read the way people say them; labels win; numbers only when needed", () => {
  let c = emptyCircuit();
  c = addComponent(c, "arduino-uno", { x: 0, y: 0 }, { id: "uno" }).circuit;
  c = addComponent(c, "led", { x: 400, y: 0 }, { id: "led1", properties: { color: "red" } }).circuit;
  c = addComponent(c, "led", { x: 500, y: 0 }, { id: "led2", properties: { color: "green" } }).circuit;
  c = addComponent(c, "resistor", { x: 600, y: 0 }, { id: "r1", properties: { resistance: 4700 } }).circuit;
  c = addComponent(c, "push-button", { x: 700, y: 0 }, { id: "b1", label: "Start key" }).circuit;
  assert.equal(partName(c, "uno"), "Arduino Uno");
  assert.equal(partName(c, "led1"), "LED 1 (red)");
  assert.equal(partName(c, "led2"), "LED 2 (green)");
  assert.equal(partName(c, "r1"), "Resistor 4.7 kΩ");
  assert.equal(partName(c, "b1"), "Start key");
  assert.equal(partName(c, "led1", { withId: true }), "LED 1 (red) · led1");
  assert.equal(partName(c, "missing"), "missing");
  assert.equal(partNames(c), partNames(c), "cached per circuit");
});

test("support: every part type has a Runs / Estimated / Visual label", () => {
  for (const t of COMPONENT_TYPES) assert.ok(["runs", "estimated", "visual"].includes(partSupport(t).id), t);
  assert.equal(partSupport("oled").id, "runs");
  assert.equal(partSupport("resistor").id, "estimated");
  assert.equal(partSupport("breadboard-half").id, "visual");
  assert.match(partSupport("esp32-devkit").detail, /Arduino IDE/);
});

test("plotter: parses Arduino IDE plotter lines", () => {
  assert.deepEqual(parsePlotLine("temp:23.5,hum:40"), [["temp", 23.5], ["hum", 40]]);
  assert.deepEqual(parsePlotLine("1 2\t3"), [["value 1", 1], ["value 2", 2], ["value 3", 3]]);
  assert.deepEqual(parsePlotLine("a:-1e3 x:oops 7"), [["a", -1000], ["value 2", 7]]);
  assert.deepEqual(parsePlotLine("temp: 23.5 hum: 40"), [["temp", 23.5], ["hum", 40]]);
  assert.equal(parsePlotLine("Hello world"), null);
  assert.equal(parsePlotLine(""), null);
});
