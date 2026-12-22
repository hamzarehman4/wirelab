/** Plays each guided project's reference bench on the virtual board and checks its try-it steps pass. */
import assert from "node:assert/strict";
import test from "node:test";

import { getBoardProfile } from "../lib/boards.js";
import { AvrRunner } from "../lib/avr/runner.js";
import { DeviceHost } from "../lib/avr/devices/index.js";
import { runDevices } from "../lib/avr/devices/wiring.js";
import { applyRun, chipInputs, runPins, withScreens } from "../lib/avr/link.js";
import { checkCodeLink } from "../lib/codeLink.js";
import { solveDC } from "../lib/dc.js";
import { buildNetlist } from "../lib/netlist.js";
import { fixture, learnLib } from "./helpers.mjs";

const UNO = getBoardProfile("arduino-uno");

/** What the student does: run for some ms, or set a control. */
export const SCRIPT = {
  blink: [["run", 2500]],
  "traffic-light": [["run", 7500]],
  "button-led": [["run", 200], ["set", { btn1: true }], ["run", 300], ["set", { btn1: false }], ["run", 300], ["set", { btn1: true }], ["run", 300], ["set", { btn1: false }], ["run", 300]],
  fade: [["run", 2500]],
  dimmer: [["set", { pot1: 0.1 }], ["run", 300], ["set", { pot1: 0.5 }], ["run", 300], ["set", { pot1: 0.9 }], ["run", 300]],
  melody: [["run", 3000]],
  "night-light": [["set", { ldr1: 0.1 }], ["run", 400], ["set", { ldr1: 0.9 }], ["run", 400]],
  thermometer: [["run", 1200], ["set", { lm35a: 40 }], ["run", 1200]],
  "servo-sweep": [["run", 3000]],
  "seven-segment-counter": [["run", 6200]],
  dice: [["run", 100], ...[1, 2, 3, 4, 5, 6].flatMap(() => [["set", { btn1: true }], ["run", 150], ["set", { btn1: false }], ["run", 150]])],
  "reaction-game": [["run", 3300], ["set", { btn1: true }], ["run", 150], ["set", { btn1: false }], ["run", 200]],
  "parking-sensor": [["run", 600], ["set", { sonar1: { distanceCm: 15 } }], ["run", 1500], ["set", { sonar1: { distanceCm: 150 } }], ["run", 2500]],
  "weather-station": [["run", 1500], ["set", { bmp1: { tempC: 30, pressureHpa: 1000 } }], ["run", 1500]],
  "keypad-lock": [["run", 200], ...["1", "2", "3", "4", "#"].flatMap((k) => [["set", { keypad1: k }], ["run", 120], ["set", { keypad1: "" }], ["run", 120]]), ["run", 600]],
  "rtc-clock": [["run", 2500]],
  "plant-watering": [["set", { soil1: { moisture: 10 } }], ["run", 1500], ["set", { soil1: { moisture: 80 } }], ["run", 1500]],
  "joystick-servo": [["set", { joy1: { x: 0.1, y: 0.5, pressed: false } }], ["run", 400], ["set", { joy1: { x: 0.5, y: 0.5, pressed: false } }], ["run", 400], ["set", { joy1: { x: 0.9, y: 0.5, pressed: false } }], ["run", 400]]
};

/** One test per project of a track ("beginner" | "intermediate"). */
export async function runTrack(track) {
  const L = await learnLib();
  for (const p of L.TRACKS.find((t) => t.id === track).projects) {
    test(`guided try-it steps pass on the virtual board: ${p.id}`, async () => {
      const circuit = p.solution("arduino-uno");
      const netlist = buildNetlist(circuit);
      const files = [{ name: "sketch.ino", content: L.guidedCode(p, { board: UNO }) }];
      const q = L.makeQuery({ circuit, netlist, board: UNO, codeLink: checkCodeLink({ circuit, netlist, board: UNO, files }), files });
      const chip = new AvrRunner(await fixture(`learn-${p.id}.hex`));
      const host = new DeviceHost(chip);
      const log = new L.RunLog();
      let controls = {};
      const screens = {};
      let t = 0;
      const step = (ms) => {
        for (let k = 0; k < ms; k += 20) {
          const { modes, waves } = runPins(chip.pinStates(), "uno");
          const dcRaw = solveDC(circuit, { netlist, inputs: { pins: modes, parts: controls } });
          const inp = chipInputs(dcRaw, "uno");
          for (const [pp, v] of Object.entries(inp.digital)) chip.setDigital(pp, v);
          for (const [pp, v] of Object.entries(inp.analog)) chip.setAnalog(pp, v);
          host.configure(runDevices({ circuit, netlist, boardInst: "uno", profile: UNO, dc: dcRaw, controls }).devices);
          chip.runMs(20);
          t += 20;
          Object.assign(screens, host.changes() || {});
          log.frame(t, withScreens(applyRun(dcRaw, { circuit, netlist, waves }), { ...screens }), controls);
          log.serial(t, chip.takeSerial());
        }
      };
      // Before anything happened, the try-it steps aren't passed.
      assert.ok(L.evaluateGuide(p, q, { log, running: true }).steps.some((s) => s.kind === "run" && !s.result.ok), `${p.id}: not passed before running`);
      for (const [op, arg] of SCRIPT[p.id]) op === "run" ? step(arg) : (controls = { ...controls, ...arg });
      const ev = L.evaluateGuide(p, q, { log, running: true });
      assert.deepEqual(ev.steps.filter((s) => !s.result.ok).map((s) => `${s.id}: ${s.result.hint}`), [], p.id);
      assert.equal(ev.complete, true, p.id);
    });
  }
}
