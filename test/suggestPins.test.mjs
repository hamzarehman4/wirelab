/** The pins lit up while a wire is drawn. */
import assert from "node:assert/strict";
import test from "node:test";

import { buildNetlist } from "../lib/netlist.js";
import { suggestPins } from "../lib/suggestPins.js";
import { build } from "./helpers.mjs";

const from = (circuit, ref) => suggestPins(circuit, buildNetlist(circuit), ref);

test("ground goes to ground, supply to a supply the part accepts, signal to a free pin", () => {
  const c = build([["arduino-uno", "uno"], ["hc-sr04", "sonar"]], []);
  const gnd = from(c, "sonar.GND");
  assert.ok(gnd.length > 0 && gnd.every((r) => /^uno\.GND/.test(r)), gnd.join());
  assert.deepEqual(from(c, "sonar.VCC"), ["uno.5V"], "a 5 V sensor isn't sent to 3.3 V");
  const trig = from(c, "sonar.TRIG");
  assert.ok(trig.includes("uno.D7"));
  assert.ok(!trig.includes("uno.D0") && !trig.includes("uno.D1"), "USB serial pins are left alone");
  assert.ok(!trig.some((r) => /GND|5V|3V3|VIN/.test(r)));
});

test("a pin already used by another wire is not offered for a signal", () => {
  const c = build([["arduino-uno", "uno"], ["hc-sr04", "sonar"]], [["sonar.TRIG", "uno.D7"]]);
  assert.ok(!from(c, "sonar.ECHO").includes("uno.D7"));
  assert.ok(from(c, "sonar.ECHO").includes("uno.D8"));
  assert.deepEqual(from(c, "uno.D8"), ["sonar.ECHO"], "and from the board's side, only the free signal");
});

test("a part that fits anywhere gets no hint", () => {
  const c = build([["arduino-uno", "uno"], ["resistor", "r1"]], []);
  assert.deepEqual(from(c, "r1.1"), []);
  assert.deepEqual(from(c, "nobody.1"), []);
});
