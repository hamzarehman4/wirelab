/** The common kit: parts, estimates, wiring, generated code, starters. */
import assert from "node:assert/strict";
import test from "node:test";

import { getComponentDef } from "../lib/components.js";
import { buildNetlist } from "../lib/netlist.js";
import { addComponent } from "../lib/ops.js";
import { emptyCircuit } from "../lib/schema.js";
import { createStarter } from "../lib/templates.js";
import { validateCircuit } from "../lib/validate.js";
import { solveDC, glowOf } from "../lib/dc.js";
import { checkCodeLink } from "../lib/codeLink.js";
import { generateSketch } from "../lib/codegen.js";
import { getBoardProfile } from "../lib/boards.js";
import { partName } from "../lib/names.js";
import { partSupport } from "../lib/support.js";
import { build, near, fixture } from "./helpers.mjs";

/* ───────── The common kit ───────── */

const WAVE1 = Object.keys((await import("../lib/parts/wave1.js")).WAVE1_DEFS);

test("wave 1: every part is registered with real size, pins, docs, a support label and a short name", () => {
  assert.equal(WAVE1.length, 39);
  const names = new Set();
  for (const t of WAVE1) {
    const def = getComponentDef(t);
    assert.ok(def, t);
    assert.ok(def.box.w > 0 && def.box.h > 0, `${t} box`);
    assert.ok(def.docs?.summary?.length > 30, `${t} how-it-works text`);
    assert.ok(def.art?.kind, `${t} art`);
    for (const p of def.pins) {
      assert.ok(p.x >= def.box.x - 0.01 && p.x <= def.box.x + def.box.w + 0.01 && p.y >= def.box.y - 0.01 && p.y <= def.box.y + def.box.h + 0.01, `${t}.${p.id} inside its box`);
      assert.ok(p.label, `${t}.${p.id} label`);
    }
    assert.ok(["runs", "estimated"].includes(partSupport(t).id), `${t} support`);
    let c = addComponent(emptyCircuit(), t, { x: 0, y: 0 }, { id: "p1" }).circuit;
    names.add(partName(c, "p1"));
    c = addComponent(c, t, { x: 400, y: 0 }, { id: "p2" }).circuit;
    assert.notEqual(partName(c, "p1"), partName(c, "p2"), `${t} two of them read differently`);
  }
  assert.equal(names.size, WAVE1.length, "each kind has its own name");
  for (const t of ["regulator-7805", "zener-diode", "battery-9v", "buck-lm2596"]) assert.equal(partSupport(t).id, "estimated", t);
  for (const t of ["keypad-4x4", "tm1637", "ds18b20", "stepper-28byj48"]) assert.equal(partSupport(t).id, "runs", t);
});

test("wave 1 estimate: regulators, transistors, MOSFET, optocoupler, L298N and 595 behave like the real parts", () => {
  // Zener 5.1 V across a 9 V battery through 470 Ω.
  let c = build([["battery-9v", "b"], ["resistor", "r", { resistance: 470 }], ["zener-diode", "z", { voltage: "5.1" }]], [["b.plus", "r.1"], ["r.2", "z.cathode"], ["z.anode", "b.minus"]]);
  let res = solveDC(c);
  near(res.parts.z.volts, 5.1, 0.1, "zener holds its voltage");
  assert.equal(res.parts.z.regulating, true);
  // 7805: 5.00 V out with a 100 mA load; heat = (Vin − Vout) × I.
  c = build([["battery-9v", "b"], ["regulator-7805", "reg"], ["resistor", "r", { resistance: 50 }]], [["b.plus", "reg.VIN"], ["b.minus", "reg.GND"], ["reg.VOUT", "r.1"], ["r.2", "reg.GND"]]);
  res = solveDC(c);
  near(res.parts.reg.vout, 5, 0.02, "7805 out");
  near(res.parts.reg.heat, (res.parts.reg.vin - res.parts.reg.vout) * res.parts.reg.current, 0.02, "7805 heat");
  // LM2596 set to 3.3 V: less current in than out (it's a switcher).
  c = build([["battery-aa4", "b"], ["buck-lm2596", "bk", { vout: 3.3 }], ["resistor", "r", { resistance: 33 }]], [["b.plus", "bk.INP"], ["b.minus", "bk.INM"], ["bk.OUTP", "r.1"], ["r.2", "bk.OUTM"]]);
  res = solveDC(c);
  near(res.parts.bk.vout, 3.3, 0.05, "buck out");
  assert.ok(res.parts.b.current < res.parts.bk.current, "battery supplies less than the load draws");
  // Logic-level MOSFET switching a motor.
  c = build([["arduino-uno", "uno"], ["battery-aa4", "b"], ["mosfet-n", "q"], ["dc-motor", "m"], ["resistor", "rg", { resistance: 220 }]], [["uno.D9", "rg.1"], ["rg.2", "q.G"], ["q.S", "uno.GND1"], ["b.minus", "uno.GND2"], ["b.plus", "m.1"], ["m.2", "q.D"]]);
  assert.equal(solveDC(c, { inputs: { pins: { "uno.D9": "high" } } }).parts.q.state, "on");
  assert.ok(solveDC(c, { inputs: { pins: { "uno.D9": "high" } } }).parts.m.current > 0.2);
  assert.ok(solveDC(c, { inputs: { pins: { "uno.D9": "low" } } }).parts.m.current < 1e-5, "off: only leakage");
  // PNP high-side switch: LOW on the base turns it on.
  c = build([["arduino-uno", "uno"], ["pnp-transistor", "q"], ["resistor", "rb", { resistance: 1000 }], ["resistor", "rl", { resistance: 220 }], ["led", "l"]], [["uno.5V", "q.e"], ["uno.D8", "rb.1"], ["rb.2", "q.b"], ["q.c", "rl.1"], ["rl.2", "l.anode"], ["l.cathode", "uno.GND1"]]);
  assert.ok(solveDC(c, { inputs: { pins: { "uno.D8": "low" } } }).parts.l.brightness > 0.5);
  assert.equal(solveDC(c, { inputs: { pins: { "uno.D8": "high" } } }).parts.l.brightness, 0);
  // PC817: LED on → the output pulls D2 LOW.
  c = build([["arduino-uno", "uno"], ["optocoupler-pc817", "o"], ["resistor", "ra", { resistance: 470 }], ["resistor", "rc", { resistance: 10000 }]], [["uno.D7", "ra.1"], ["ra.2", "o.A"], ["o.K", "uno.GND1"], ["uno.5V", "rc.1"], ["rc.2", "o.C"], ["o.E", "uno.GND2"], ["o.C", "uno.D2"]]);
  assert.equal(solveDC(c, { inputs: { pins: { "uno.D7": "high", "uno.D2": "input" } } }).pins["uno.D2"].logic, "LOW");
  assert.equal(solveDC(c, { inputs: { pins: { "uno.D7": "low", "uno.D2": "input" } } }).pins["uno.D2"].logic, "HIGH");
  // L298N: IN1/IN2 set the direction; the bridge drops a few volts.
  c = build([["arduino-uno", "uno"], ["battery-9v", "b"], ["l298n", "drv"], ["dc-motor", "m"]], [["b.plus", "drv.VS"], ["b.minus", "drv.GND"], ["drv.GND", "uno.GND1"], ["uno.D5", "drv.IN1"], ["uno.D6", "drv.IN2"], ["drv.OUT1", "m.1"], ["drv.OUT2", "m.2"]]);
  const fwd = solveDC(c, { inputs: { pins: { "uno.D5": "high", "uno.D6": "low" } } });
  const back = solveDC(c, { inputs: { pins: { "uno.D5": "low", "uno.D6": "high" } } });
  assert.equal(fwd.parts.drv.motors.A.state, "forward");
  assert.equal(back.parts.drv.motors.A.state, "backward");
  assert.ok(fwd.parts.m.volts > 4 && fwd.parts.m.volts < fwd.parts.drv.supply - 1.5, "bridge drop");
  near(back.parts.m.volts, -fwd.parts.m.volts, 0.01);
  // 74HC595: the outputs the running sketch latched light their LEDs.
  c = build([["arduino-uno", "uno"], ["shift-register-595", "sr"], ["resistor", "r", { resistance: 470 }], ["led", "l"]], [["uno.5V", "sr.VCC"], ["sr.GND", "uno.GND1"], ["sr.OE", "uno.GND2"], ["sr.QA", "r.1"], ["r.2", "l.anode"], ["l.cathode", "uno.GND_T"]]);
  assert.ok(solveDC(c, { inputs: { parts: { sr: { q: 1 } } } }).parts.l.brightness > 0.3);
  assert.equal(solveDC(c, { inputs: { parts: { sr: { q: 2 } } } }).parts.l.brightness, 0);
});

test("wave 1 estimate: sensors follow their controls; missing pull-up and board-powered MG996R are flagged", () => {
  let c = build(
    [["arduino-uno", "uno"], ["soil-moisture", "s"], ["joystick", "j"], ["touch-ttp223", "t"]],
    [["uno.5V", "s.VCC"], ["s.GND", "uno.GND1"], ["s.AO", "uno.A0"], ["s.DO", "uno.D2"], ["uno.5V", "j.VCC"], ["j.GND", "uno.GND2"], ["j.VRX", "uno.A1"], ["j.SW", "uno.D3"], ["uno.5V", "t.VCC"], ["t.GND", "uno.GND_T"], ["t.OUT", "uno.D4"]]
  );
  const pins = { "uno.D2": "input", "uno.D3": "pullup", "uno.D4": "input" };
  const wet = solveDC(c, { inputs: { pins, parts: { s: { moisture: 80 }, j: { x: 0.2, y: 0.5, pressed: true }, t: true } } });
  const dry = solveDC(c, { inputs: { pins, parts: { s: { moisture: 5 }, j: { x: 0.5, y: 0.5, pressed: false }, t: false } } });
  assert.ok(wet.pins["uno.A0"].analog < dry.pins["uno.A0"].analog, "wet soil reads lower");
  assert.equal(wet.pins["uno.D2"].logic, "LOW");
  assert.equal(dry.pins["uno.D2"].logic, "HIGH");
  near(wet.pins["uno.A1"].analog, 205, 5, "joystick X at 20 %");
  assert.equal(wet.pins["uno.D3"].logic, "LOW");
  assert.equal(wet.pins["uno.D4"].logic, "HIGH");
  assert.equal(dry.pins["uno.D4"].logic, "LOW");

  c = build([["arduino-uno", "uno"], ["ds18b20", "t"]], [["uno.5V", "t.VDD"], ["t.GND", "uno.GND1"], ["t.DQ", "uno.D2"]]);
  assert.ok(solveDC(c).issues.some((i) => i.code === "sim-onewire-pullup"));
  c = build([["arduino-uno", "uno"], ["servo-mg996r", "s"]], [["uno.5V", "s.VCC"], ["s.GND", "uno.GND1"], ["uno.D9", "s.SIG"]]);
  assert.ok(solveDC(c).issues.some((i) => i.code === "sim-servo-board-power"));
  // Lamps drawn by the part itself.
  c = build([["arduino-uno", "uno"], ["traffic-light", "tl"]], [["tl.GND", "uno.GND1"], ["tl.R", "uno.D10"]]);
  assert.match(String(glowOf(solveDC(c, { inputs: { pins: { "uno.D10": "high" } } }).parts.tl)), /^0\.\d,0,0$/);
});

test("wave 1 wiring: addresses follow ADDR / AD0, DS18B20 needs its pull-up, 595s chain through QH'", async () => {
  const { runDevices } = await import("../lib/avr/devices/wiring.js");
  const UNO = getBoardProfile("arduino-uno");
  const run = (c, controls = {}) => {
    const netlist = buildNetlist(c);
    return runDevices({ circuit: c, netlist, boardInst: "uno", profile: UNO, dc: solveDC(c, { netlist, inputs: { pins: {}, parts: controls } }), controls });
  };
  let c = build(
    [["arduino-uno", "uno"], ["bh1750", "bh"], ["mpu6050", "mpu"]],
    [["bh.VCC", "uno.5V"], ["bh.GND", "uno.GND1"], ["bh.SDA", "uno.A4"], ["bh.SCL", "uno.A5"], ["bh.ADDR", "uno.5V"], ["mpu.VCC", "uno.5V"], ["mpu.GND", "uno.GND1"], ["mpu.SDA", "uno.A4"], ["mpu.SCL", "uno.A5"], ["mpu.AD0", "uno.5V"]]
  );
  let byId = Object.fromEntries(run(c, { bh: { lux: 50 } }).devices.map((d) => [d.id, d]));
  assert.equal(byId.bh.addr, 0x5c, "ADDR high → 0x5C");
  assert.equal(byId.bh.values.lux, 50);
  assert.equal(byId.mpu.addr, 0x69, "AD0 high → 0x69");

  c = build([["arduino-uno", "uno"], ["ds18b20", "t"]], [["uno.5V", "t.VDD"], ["t.GND", "uno.GND1"], ["t.DQ", "uno.D2"]]);
  let r = run(c);
  assert.equal(r.devices.length, 0);
  assert.match(r.notes.find((n) => n.id === "t")?.text || "", /pull-up/);
  c = build([["arduino-uno", "uno"], ["ds18b20", "t"], ["resistor", "r", { resistance: 4700 }]], [["uno.5V", "t.VDD"], ["t.GND", "uno.GND1"], ["t.DQ", "uno.D2"], ["r.1", "t.DQ"], ["r.2", "uno.5V"]]);
  r = run(c, { t: { tempC: 40 } });
  assert.deepEqual(r.devices.find((d) => d.kind === "onewire")?.values.temps, [40]);

  c = build(
    [["arduino-uno", "uno"], ["shift-register-595", "a"], ["shift-register-595", "b"]],
    [["uno.5V", "a.VCC"], ["a.GND", "uno.GND1"], ["uno.5V", "b.VCC"], ["b.GND", "uno.GND1"], ["uno.D11", "a.SER"], ["a.QH2", "b.SER"], ["uno.D12", "a.SRCLK"], ["a.SRCLK", "b.SRCLK"], ["uno.D8", "a.RCLK"], ["a.RCLK", "b.RCLK"]]
  );
  const sr = run(c).devices.find((d) => d.kind === "hc595");
  assert.deepEqual(sr.chain, ["a", "b"]);
  assert.deepEqual(sr.pins, { ser: "D11", srclk: "D12", rclk: "D8" });
});

test("wave 1 code: “From circuit” writes library code that the wiring check reads back clean", () => {
  const UNO = getBoardProfile("arduino-uno");
  const cases = [
    [
      [["arduino-uno", "uno"], ["keypad-4x4", "kp"], ["rotary-encoder", "enc"], ["ir-receiver", "ir"], ["bh1750", "bh"], ["ds3231", "rtc"]],
      [["kp.R1", "uno.D2"], ["kp.R2", "uno.D3"], ["kp.R3", "uno.D4"], ["kp.R4", "uno.D5"], ["kp.C1", "uno.D6"], ["kp.C2", "uno.D7"], ["kp.C3", "uno.D8"], ["kp.C4", "uno.D9"], ["enc.CLK", "uno.D10"], ["enc.DT", "uno.D11"], ["ir.OUT", "uno.D13"], ["bh.SDA", "uno.A4"], ["bh.SCL", "uno.A5"], ["rtc.SDA", "uno.A4"], ["rtc.SCL", "uno.A5"]],
      [/#include <Keypad.h>/, /Keypad kp = Keypad\(makeKeymap\(kpKeys\), kpRows, kpCols, 4, 4\);/, /IrReceiver\.begin\(IR_PIN/, /if \(millis\(\) - last < 500\) return;/, /BH1750 bh;/, /RTC_DS3231 rtc;/]
    ],
    [
      [["arduino-uno", "uno"], ["tm1637", "tm"], ["max7219-matrix", "mx"], ["lcd-parallel", "lcd"], ["shift-register-595", "sr"], ["ds18b20", "ds"]],
      [["tm.CLK", "uno.D2"], ["tm.DIO", "uno.D3"], ["mx.DIN", "uno.D4"], ["mx.CLK", "uno.D5"], ["mx.CS", "uno.D6"], ["lcd.RS", "uno.D7"], ["lcd.E", "uno.D8"], ["lcd.D4", "uno.D9"], ["lcd.D5", "uno.D10"], ["lcd.D6", "uno.D11"], ["lcd.D7", "uno.D12"], ["sr.SER", "uno.A0"], ["sr.SRCLK", "uno.A1"], ["sr.RCLK", "uno.A2"], ["ds.DQ", "uno.D13"]],
      [/TM1637Display tm\(TM_CLK, TM_DIO\);/, /LedControl mx\(MX_DIN, MX_CLK, MX_CS, 1\);/, /LiquidCrystal lcd\(LCD_RS, LCD_E, LCD_D4, LCD_D5, LCD_D6, LCD_D7\);/, /shiftOut\(SR_SER, SR_SRCLK, MSBFIRST/, /OneWire dsWire\(DS_PIN\);/]
    ],
    [
      [["arduino-uno", "uno"], ["stepper-28byj48", "st"], ["l298n", "drv"], ["pnp-transistor", "q"], ["reed-switch", "reed"]],
      [["st.IN1", "uno.D2"], ["st.IN2", "uno.D3"], ["st.IN3", "uno.D4"], ["st.IN4", "uno.D5"], ["drv.IN1", "uno.D6"], ["drv.IN2", "uno.D7"], ["drv.ENA", "uno.D9"], ["q.b", "uno.D10"], ["reed.1", "uno.D11"]],
      [/Stepper st\(2048, ST_IN1, ST_IN3, ST_IN2, ST_IN4\);/, /analogWrite\(DRV_ENA, 200\);/, /digitalWrite\(Q_BASE, on \? LOW : HIGH\);/, /pinMode\(REED_PIN, INPUT_PULLUP\);/]
    ]
  ];
  for (const [parts, wires, expect] of cases) {
    const c = build(parts, wires);
    const nl = buildNetlist(c);
    const g = generateSketch(c, nl, UNO);
    assert.ok(g.ok, g.reason);
    for (const re of expect) assert.match(g.content, re);
    const res = checkCodeLink({ circuit: c, netlist: nl, board: UNO, files: [{ name: "s.ino", content: g.content }] });
    assert.deepEqual(res.issues.map((i) => i.code), [], g.content);
  }
  assert.equal(generateSketch(build(...cases[0].slice(0, 2)), buildNetlist(build(...cases[0].slice(0, 2))), UNO).content.match(/Wire\.begin\(\);/g).length, 1, "one Wire.begin()");
});

test("wave 1 starters: Uno/Nano only, pass the checks, and their sketches are the compiled fixtures", async () => {
  const { STARTERS, starterFits } = await import("../lib/templates.js");
  const kit = STARTERS.filter((s) => s.boards);
  assert.equal(kit.length, 10);
  for (const s of kit) {
    assert.equal(starterFits(s.id, "esp32-devkit"), false, s.id);
    for (const b of ["arduino-uno", "arduino-nano"]) {
      assert.ok(starterFits(s.id, b), `${s.id} ${b}`);
      const board = getBoardProfile(b);
      const { circuit, files } = createStarter(b, s.id);
      assert.ok(circuit.components.length >= 3, `${s.id} has its parts`);
      const nl = buildNetlist(circuit);
      assert.deepEqual(validateCircuit(circuit, { board }).issues.filter((i) => i.severity !== "info").map((i) => i.code), [], `${s.id} ${b} checks`);
      assert.deepEqual(solveDC(circuit, { netlist: nl }).issues.filter((i) => i.severity !== "info").map((i) => i.code), [], `${s.id} ${b} estimate`);
      assert.deepEqual(checkCodeLink({ circuit, netlist: nl, board, files }).issues.map((i) => i.code), [], `${s.id} ${b} code`);
      if (b === "arduino-uno") assert.equal(files[0].content, await fixture(`starter-${s.id}.ino`), `${s.id}: fixture is the starter's sketch (recompile it if the starter changed)`);
    }
  }
  assert.equal(starterFits("blink", "esp32-devkit"), true);
  assert.equal(createStarter("esp32-devkit", "keypad-code").circuit.components.length, 2, "no kit parts on an ESP32");
});
