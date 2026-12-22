/** Starter projects running on the bench. */
import assert from "node:assert/strict";
import test from "node:test";

import { buildNetlist } from "../lib/netlist.js";
import { createStarter } from "../lib/templates.js";
import { solveDC } from "../lib/dc.js";
import { getBoardProfile } from "../lib/boards.js";
import { near, fixture } from "./helpers.mjs";

test("wave 1 starters run on the bench: keys, clicks, remote, thermometer, display, matrix, stepper", async () => {
  const { AvrRunner } = await import("../lib/avr/runner.js");
  const { DeviceHost } = await import("../lib/avr/devices/index.js");
  const { runDevices } = await import("../lib/avr/devices/wiring.js");
  const { runPins, chipInputs } = await import("../lib/avr/link.js");
  const UNO = getBoardProfile("arduino-uno");
  const bench = async (id) => {
    const { circuit } = createStarter("arduino-uno", id);
    const netlist = buildNetlist(circuit);
    const chip = new AvrRunner(await fixture(`starter-${id}.hex`));
    const host = new DeviceHost(chip);
    let controls = {};
    const screens = {};
    let dc;
    const step = (ms) => {
      for (let t = 0; t < ms; t += 20) {
        dc = solveDC(circuit, { netlist, inputs: { pins: runPins(chip.pinStates(), "uno").modes, parts: controls } });
        const inp = chipInputs(dc, "uno");
        for (const [p, v] of Object.entries(inp.digital)) chip.setDigital(p, v);
        for (const [p, v] of Object.entries(inp.analog)) chip.setAnalog(p, v);
        host.configure(runDevices({ circuit, netlist, boardInst: "uno", profile: UNO, dc, controls }).devices);
        chip.runMs(20);
        Object.assign(screens, host.changes() || {});
      }
    };
    return { step, set: (c) => (controls = { ...controls, ...c }), serial: () => chip.takeSerial(), screens, dc: () => dc };
  };
  let b = await bench("keypad-code");
  b.step(100);
  for (const k of ["1", "2", "3", "4", "#", "9", "#"]) {
    b.set({ keypad1: k });
    b.step(100);
    b.set({ keypad1: "" });
    b.step(100);
  }
  assert.match(b.serial(), /Typed: 1234\r?\nOpen!\r?\nTyped: 9\r?\nWrong code/);

  b = await bench("encoder-counter");
  b.step(60);
  b.set({ knob1: { position: 2, pressed: false } });
  b.step(160);
  b.set({ knob1: { position: 2, pressed: true } });
  b.step(60);
  assert.match(b.serial(), /Count: 1\r?\nCount: 2\r?\nReset/);

  b = await bench("ir-remote");
  b.step(300);
  b.set({ ir1: { code: 0x1c, seq: 1 } });
  b.step(300);
  assert.match(b.serial(), /Button OK/);
  assert.equal(b.dc().pins["uno.D13"].logic, "HIGH", "OK toggled the board's LED");

  b = await bench("ds18b20-thermometer");
  b.set({ temp1: { tempC: 31.5 } });
  b.step(1100);
  assert.match(b.serial(), /Sensors found: 1\r?\nTemperature: 31\.5 C/);

  b = await bench("tm1637-timer");
  b.step(1300);
  assert.deepEqual(b.screens.display1.segs.map((x) => x & 0x7f), [0x3f, 0x3f, 0x3f, 0x06], "00:01");

  b = await bench("matrix-smiley");
  b.step(200);
  assert.deepEqual(b.screens.matrix1.rows, [60, 66, 165, 129, 165, 153, 66, 60]);

  b = await bench("stepper-sweep");
  b.step(1700);
  near(b.screens.stepper1.angle, 90, 1, "a quarter turn");
});
