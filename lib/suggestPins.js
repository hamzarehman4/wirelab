/**
 * While a wire is being drawn: the pins it most likely belongs in (a sensor's GND → ground pins,
 * its VCC → a supply it accepts, its signal → free board pins). Only a hint for the eye — any pin
 * can still be used, and the wiring checks judge the result.
 */

import { boardForComponentType } from "./boards.js";
import { getComponentDef } from "./components.js";
import { parsePinRef } from "./schema.js";

const SIGNALS = new Set(["signal-in", "signal-out", "analog-out", "control"]);
const MANY = 40; // more rings than this say nothing

function supplyVolts(comp, pin) {
  if (pin.voltage) return pin.voltage;
  if (pin.regulated) return pin.regulated;
  const v = Number.parseFloat(comp.properties?.[pin.voltageProperty]);
  return Number.isFinite(v) ? v : null;
}

const accepts = (def, pin, volts) => {
  const range = pin.range || def.power;
  return !range || volts === null || (volts >= range.min - 0.01 && volts <= range.max + 0.01);
};

/**
 * @param {any} circuit
 * @param {any} netlist  from buildNetlist
 * @param {string} from  the pin the wire starts at
 * @returns {string[]} pin refs, or [] when nothing stands out (a resistor's lead fits anywhere)
 */
export function suggestPins(circuit, netlist, from) {
  const at = (ref) => {
    const r = parsePinRef(ref);
    const comp = circuit.components.find((c) => c.id === r?.inst);
    const def = getComponentDef(comp?.type);
    const pin = def?.pinById.get(r?.pin);
    return pin ? { ref, comp, def, pin, board: boardForComponentType(comp.type) } : null;
  };
  let start = at(from);
  // A breadboard hole is whatever is plugged into its row.
  if (start?.pin.role === "hole") {
    const root = netlist.netOf(from);
    start = (root ? netlist.members(root) : []).map(at).find((p) => p && p.pin.role !== "hole" && p.pin.role !== "passive") || null;
  }
  if (!start) return [];

  const sameNet = netlist.netOf(start.ref);
  const used = new Set(circuit.connections.flatMap((k) => [k.from, k.to]));
  const role = start.pin.role;
  const fits = (p) => {
    const to = p.pin.role;
    if (role === "ground") return to === "ground";
    if (role === "power-in") return to === "power-out" && accepts(start.def, start.pin, supplyVolts(p.comp, p.pin));
    if (role === "power-out") return to === "power-in" && accepts(p.def, p.pin, supplyVolts(start.comp, start.pin));
    if (role === "i2c-sda" || role === "i2c-scl") {
      const want = p.board?.i2c?.[role === "i2c-sda" ? "sda" : "scl"];
      return Boolean(want) && (p.pin.id === want || p.board.pins[p.pin.id]?.alias === want);
    }
    if (SIGNALS.has(role)) {
      if (to !== "gpio" || used.has(p.ref)) return false;
      const info = p.board?.pins[p.pin.id];
      if (info?.serial || info?.alias) return false; // D0 / D1 are the USB serial port; SDA / SCL repeat A4 / A5
      return role !== "analog-out" || Boolean(info?.caps?.includes("adc"));
    }
    if (role === "gpio") return SIGNALS.has(to) && !used.has(p.ref);
    return false;
  };

  const out = [];
  for (const comp of circuit.components) {
    if (comp.id === start.comp.id) continue;
    const def = getComponentDef(comp.type);
    if (!def || def.breadboard) continue;
    const board = boardForComponentType(comp.type);
    for (const pin of def.pins) {
      const ref = `${comp.id}.${pin.id}`;
      if (netlist.netOf(ref) !== null && netlist.netOf(ref) === sameNet) continue; // already joined
      if (fits({ ref, comp, def, pin, board })) out.push(ref);
    }
  }
  return out.length > MANY ? [] : out;
}
