/**
 * Netlist: which pins are electrically the same node.
 *
 * Built only from explicit data — wires and mounts in the document, plus each part's internal
 * buses (breadboard columns and rails, a board's several GND pins, a button's joined legs).
 */

import { busesFor, getComponentDef } from "./components.js";
import { parsePinRef } from "./schema.js";

export function buildNetlist(circuit) {
  const parent = new Map();
  const find = (a) => {
    let r = a;
    while (parent.get(r) !== r) r = parent.get(r);
    let n = a;
    while (parent.get(n) !== r) {
      const up = parent.get(n);
      parent.set(n, r);
      n = up;
    }
    return r;
  };
  const union = (a, b) => {
    if (!parent.has(a) || !parent.has(b)) return;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  /** @type {Map<string, { comp: any; def: any }>} */
  const parts = new Map();
  for (const comp of circuit.components) {
    const def = getComponentDef(comp.type);
    if (!def) continue;
    parts.set(comp.id, { comp, def });
    for (const pin of def.pins) {
      const ref = `${comp.id}.${pin.id}`;
      parent.set(ref, ref);
    }
  }
  for (const { comp, def } of parts.values()) {
    for (const bus of busesFor(def, comp.properties)) {
      for (let i = 1; i < bus.length; i += 1) union(`${comp.id}.${bus[0]}`, `${comp.id}.${bus[i]}`);
    }
  }
  for (const k of circuit.connections) union(k.from, k.to);

  /** @type {Map<string, string[]>} */
  const members = new Map();
  for (const ref of parent.keys()) {
    const root = find(ref);
    if (!members.has(root)) members.set(root, []);
    members.get(root).push(ref);
  }

  const pinOf = (ref) => {
    const r = parsePinRef(ref);
    const part = r && parts.get(r.inst);
    if (!part) return null;
    const pin = part.def.pinById.get(r.pin);
    return pin ? { ...part, pin, ref } : null;
  };

  return {
    parts,
    netOf: (ref) => (parent.has(ref) ? find(ref) : null),
    /** All pins on the net (breadboard holes included). */
    members: (root) => members.get(root) || [],
    /** Pins on the net that belong to real parts (no breadboard holes). */
    partPins: (root) => (members.get(root) || []).filter((ref) => pinOf(ref)?.pin.role !== "hole"),
    pinOf,
    roots: () => [...members.keys()]
  };
}

/**
 * Nets in a readable form (for the AI and the netlist view): only nets that join two or more
 * pins of real parts. Breadboard holes are left out — they're just the path.
 */
export function describeNets(circuit, netlist = buildNetlist(circuit)) {
  const out = [];
  for (const root of netlist.roots()) {
    const pins = netlist.partPins(root);
    if (pins.length < 2) continue;
    // A part's own bus (e.g. a board's two GND pins) alone isn't a connection.
    const insts = new Set(pins.map((r) => parsePinRef(r).inst));
    if (insts.size < 2) continue;
    out.push(pins.sort());
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
