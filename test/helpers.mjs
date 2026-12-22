/** Shared pieces for the unit tests. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { addComponent, addWire } from "../lib/ops.js";
import { getBoardProfile } from "../lib/boards.js";
import { buildNetlist } from "../lib/netlist.js";
import { checkCodeLink } from "../lib/codeLink.js";
import { emptyCircuit } from "../lib/schema.js";
import { validateCircuit } from "../lib/validate.js";

/** Build a circuit from parts + wires (no breadboard): parts [[type, id, props]], wires [[a, b]]. */
export function build(parts, wires) {
  let c = emptyCircuit();
  parts.forEach(([type, id, properties], i) => {
    const r = addComponent(c, type, { x: i * 400, y: 0 }, { id, properties });
    assert.ok(r.id, `added ${type}`);
    c = r.circuit;
  });
  for (const [a, b] of wires) {
    const r = addWire(c, a, b);
    assert.ok(r.id, `wired ${a} → ${b}: ${r.error || ""}`);
    c = r.circuit;
  }
  return c;
}

/** Checks a circuit raises, as "severity:code". */
export const codes = (c, board) => validateCircuit(c, { board }).issues.map((i) => `${i.severity}:${i.code}`);

export const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} not within ${tol} of ${b}`);

export const simCodes = (r) => r.issues.map((i) => `${i.severity}:${i.code}`);

/** A compiled sketch (or its source) from test/fixtures. */
export const fixture = async (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

/** Run a compiled sketch with modules attached, for `ms` of board time. */
export const runWith = async (name, devices, ms) => {
  const { AvrRunner } = await import("../lib/avr/runner.js");
  const { DeviceHost } = await import("../lib/avr/devices/index.js");
  const r = new AvrRunner(await fixture(`${name}.hex`));
  const host = new DeviceHost(r);
  host.configure(devices);
  r.runMs(ms);
  return { r, host, serial: r.takeSerial() };
};

export const learnLib = async () => ({
  ...(await import("../lib/learn/index.js")),
  ...(await import("../lib/learn/concepts.js")),
  ...(await import("../lib/learn/query.js")),
  ...(await import("../lib/learn/watch.js")),
  ...(await import("../lib/learn/build.js"))
});

/** Evaluate a guided project's steps on a circuit (code: the project's own sketch unless given). */
export async function evalGuide(id, circuit, { board = "arduino-uno", code = null } = {}) {
  const L = await learnLib();
  const p = L.getGuided(id);
  const profile = getBoardProfile(board);
  const netlist = buildNetlist(circuit);
  const files = [{ name: "sketch.ino", content: code ?? L.guidedCode(p, { board: profile }) }];
  const codeLink = checkCodeLink({ circuit, netlist, board: profile, files });
  const q = L.makeQuery({ circuit, netlist, board: profile, codeLink, files });
  return { p, q, ev: L.evaluateGuide(p, q, {}) };
}
export const hintMatching = (ev, re) => ev.steps.find((s) => !s.result.ok && re.test(s.result.hint || ""))?.result || null;
