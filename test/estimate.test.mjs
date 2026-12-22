/** The circuit estimate (steady voltages and currents). */
import assert from "node:assert/strict";
import test from "node:test";

import { solveDC, glowOf } from "../lib/dc.js";
import { build, near, simCodes } from "./helpers.mjs";

/* ───────── DC estimate (Simulate) ───────── */
test("dc: an LED with 220 Ω on a 5 V pin draws about 12 mA and lights; without the resistor it burns", () => {
  const withR = build([["arduino-uno", "uno"], ["resistor", "r1", { resistance: 220 }], ["led", "led1", { color: "red" }]], [["uno.D13", "r1.1"], ["r1.2", "led1.anode"], ["led1.cathode", "uno.GND1"]]);
  const on = solveDC(withR, { inputs: { pins: { "uno.D13": "high" } } });
  assert.ok(on.ok);
  near(on.parts.led1.current * 1000, 12, 1.5, "LED mA");
  near(on.parts.led1.volts, 2.0, 0.15, "LED forward volts");
  assert.ok(on.parts.led1.brightness > 0.5);
  assert.equal(glowOf(on.parts.led1) > 0, true);
  assert.deepEqual(simCodes(on), []);
  const off = solveDC(withR, { inputs: { pins: { "uno.D13": "low" } } });
  assert.equal(off.parts.led1.brightness, 0);
  assert.equal(glowOf(off.parts.led1), null);

  const noR = build([["arduino-uno", "uno"], ["led", "led1"]], [["uno.D13", "led1.anode"], ["led1.cathode", "uno.GND1"]]);
  const hot = solveDC(noR, { inputs: { pins: { "uno.D13": "high" } } });
  assert.ok(hot.parts.led1.current > 0.05);
  assert.ok(simCodes(hot).includes("error:sim-led-burn"));
  assert.ok(simCodes(hot).includes("error:sim-pin-current"));
});

test("dc: a reversed LED stays dark; a divider and a pot give the expected voltages and ADC counts", () => {
  const rev = build([["usb-power", "usb"], ["resistor", "r1", { resistance: 220 }], ["led", "l"]], [["usb.5V", "r1.1"], ["r1.2", "l.cathode"], ["l.anode", "usb.GND"]]);
  assert.equal(solveDC(rev).parts.l.brightness, 0);

  const div = build([["arduino-uno", "uno"], ["resistor", "ra", { resistance: 10000 }], ["resistor", "rb", { resistance: 10000 }]], [["uno.5V", "ra.1"], ["ra.2", "uno.A0"], ["uno.A0", "rb.1"], ["rb.2", "uno.GND1"]]);
  const d = solveDC(div);
  near(d.pins["uno.A0"].volts, 2.5, 0.01, "divider");
  near(d.pins["uno.A0"].analog, 511, 2, "ADC");

  const pot = build([["esp32-devkit", "esp"], ["potentiometer", "p"]], [["esp.3V3", "p.3"], ["p.1", "esp.GND_L"], ["p.wiper", "esp.D34"]]);
  near(solveDC(pot, { inputs: { parts: { p: 0.25 } } }).pins["esp.D34"].volts, 0.825, 0.01, "pot quarter");
  near(solveDC(pot, { inputs: { parts: { p: 1 } } }).pins["esp.D34"].analog, 4095, 2, "pot full");
});

test("dc: a button reads floating / HIGH / LOW depending on the pull-up and the press", () => {
  const c = build([["esp32-devkit", "esp"], ["push-button", "b1"]], [["esp.D4", "b1.1a"], ["b1.2a", "esp.GND_L"]]);
  const floating = solveDC(c, { inputs: { pins: { "esp.D4": "input" } } });
  assert.equal(floating.pins["esp.D4"].logic, "floating");
  assert.ok(simCodes(floating).includes("warning:sim-floating"));
  // A pin nobody set (no pinMode found, untouched in the panel) isn't nagged about.
  assert.ok(!simCodes(solveDC(c)).includes("warning:sim-floating"));
  assert.equal(solveDC(c, { inputs: { pins: { "esp.D4": "pullup" } } }).pins["esp.D4"].logic, "HIGH");
  assert.equal(solveDC(c, { inputs: { pins: { "esp.D4": "pullup" }, parts: { b1: true } } }).pins["esp.D4"].logic, "LOW");
  // Input-only pins can't be driven: HIGH is ignored.
  const io = build([["esp32-devkit", "esp"], ["resistor", "r"], ["led", "l"]], [["esp.D34", "r.1"], ["r.2", "l.anode"], ["l.cathode", "esp.GND_L"]]);
  assert.equal(solveDC(io, { inputs: { pins: { "esp.D34": "high" } } }).parts.l.brightness, 0);
});

test("dc: a transistor switches a motor from its own supply; the relay follows its trigger setting", () => {
  const c = build(
    [["arduino-uno", "uno"], ["resistor", "rb", { resistance: 1000 }], ["npn-transistor", "q"], ["dc-motor", "m"], ["usb-power", "usb"], ["diode", "d"]],
    [["uno.D9", "rb.1"], ["rb.2", "q.b"], ["q.e", "uno.GND1"], ["usb.GND", "uno.GND2"], ["usb.5V", "m.1"], ["m.2", "q.c"], ["d.anode", "q.c"], ["d.cathode", "usb.5V"]]
  );
  const off = solveDC(c, { inputs: { pins: { "uno.D9": "low" } } });
  assert.equal(off.parts.q.state, "off");
  assert.equal(off.parts.m.speed, 0);
  const on = solveDC(c, { inputs: { pins: { "uno.D9": "high" } } });
  assert.equal(on.parts.q.state, "saturated");
  assert.ok(on.parts.m.speed > 0.9);
  near(on.parts.q.ib * 1000, 4.1, 0.4, "base mA");
  assert.deepEqual(simCodes(on), []);

  const relay = (trigger) =>
    build([["arduino-uno", "uno"], ["relay", "rl", { trigger }]], [["uno.5V", "rl.VCC"], ["uno.GND1", "rl.GND"], ["uno.D7", "rl.IN"]]);
  assert.equal(solveDC(relay("low"), { inputs: { pins: { "uno.D7": "low" } } }).parts.rl.on, true);
  assert.equal(solveDC(relay("low"), { inputs: { pins: { "uno.D7": "high" } } }).parts.rl.on, false);
  assert.equal(solveDC(relay("high"), { inputs: { pins: { "uno.D7": "high" } } }).parts.rl.on, true);
  assert.equal(solveDC(relay("high"), { inputs: { pins: { "uno.D7": "low" } } }).parts.rl.on, false);
});

test("dc: regulator, supply limits, shorts and 5 V on an ESP32 pin", () => {
  const reg = build([["battery", "bat", { voltage: "9" }], ["regulator-3v3", "reg"], ["resistor", "r", { resistance: 100 }]], [["bat.plus", "reg.VIN"], ["bat.minus", "reg.GND"], ["reg.VOUT", "r.1"], ["r.2", "reg.GND"]]);
  const rr = solveDC(reg);
  assert.ok(rr.ok);
  near(rr.parts.reg.vout, 3.3, 0.05, "regulated");
  near(rr.parts.bat.current, 0.033 + 0.009, 0.004, "battery current (load + quiescent)");
  const low = build([["battery", "bat", { voltage: "3.7" }], ["regulator-3v3", "reg"], ["resistor", "r", { resistance: 100 }]], [["bat.plus", "reg.VIN"], ["bat.minus", "reg.GND"], ["reg.VOUT", "r.1"], ["r.2", "reg.GND"]]);
  assert.ok(simCodes(solveDC(low)).includes("warning:sim-reg-dropout"));

  const uno3v3 = build([["arduino-uno", "uno"], ["resistor", "r", { resistance: 22 }]], [["uno.3V3", "r.1"], ["r.2", "uno.GND1"]]);
  const u = simCodes(solveDC(uno3v3));
  assert.ok(u.some((x) => x.endsWith(":sim-supply-over")), u.join());
  assert.ok(u.some((x) => x.endsWith(":sim-resistor-power")), u.join());

  assert.ok(simCodes(solveDC(build([["battery", "b", { voltage: "9" }]], [["b.plus", "b.minus"]]))).includes("error:sim-short"));

  const lcd = build([["esp32-devkit", "esp"], ["lcd", "lcd"]], [["esp.VIN", "lcd.VCC"], ["esp.GND_L", "lcd.GND"], ["lcd.SDA", "esp.D21"], ["lcd.SCL", "esp.D22"]]);
  const l = solveDC(lcd);
  near(l.pins["esp.D21"].volts, 5, 0.05, "5 V pull-up");
  assert.ok(simCodes(l).includes("error:sim-pin-overvoltage"));
  // The meter's view of it: volts between two pins, and "separate circuits" when they share no ground.
  near(l.between("lcd.SDA", "esp.GND_R").volts, 5, 0.05, "between");
  const apart = build([["battery", "b1"], ["battery", "b2"], ["resistor", "r1"], ["resistor", "r2"]], [["b1.plus", "r1.1"], ["r1.2", "b1.minus"], ["b2.plus", "r2.1"], ["r2.2", "b2.minus"]]);
  assert.equal(solveDC(apart).between("b1.plus", "b2.plus").reason, "separate-circuits");
});
