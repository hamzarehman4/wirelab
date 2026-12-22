/**
 * Multimeter for the Lab bench: what a meter in continuity / resistance mode would read between
 * two pins of the circuit as drawn.
 *
 * Wires, breadboard strips and a board's joined pins count as perfect conductors. Resistors (and a
 * potentiometer, read with its knob in the middle) count with their value. Everything else (LEDs,
 * boards, sensors) is left out, so the reading is "through wires and resistors only".
 */

import { getComponentDef } from "./components.js";

/** Resistive parts as edges between nets: [pinA, pinB, ohms]. */
function resistorEdges(comp) {
  const def = getComponentDef(comp.type);
  if (!def) return [];
  const r = Number(comp.properties?.resistance);
  const ohms = Number.isFinite(r) && r > 0 ? r : def.properties?.find((p) => p.key === "resistance")?.default;
  if (!(ohms > 0)) return [];
  if (comp.type === "resistor") return [["1", "2", ohms]];
  if (comp.type === "potentiometer") {
    return [
      ["1", "wiper", ohms / 2],
      ["wiper", "3", ohms / 2]
    ];
  }
  return [];
}

/**
 * @param {any} circuit
 * @param {ReturnType<import("./netlist.js").buildNetlist>} netlist
 * @param {string} a pin ref for the red probe
 * @param {string} b pin ref for the black probe
 * @returns {{ kind: "short" | "resistance" | "open" | "invalid"; ohms: number | null; through: string[] }}
 */
export function measure(circuit, netlist, a, b) {
  const na = netlist.netOf(a);
  const nb = netlist.netOf(b);
  if (!na || !nb) return { kind: "invalid", ohms: null, through: [] };
  if (na === nb) return { kind: "short", ohms: 0, through: [] };

  // Graph of nets joined by resistors.
  /** @type {Map<string, Array<{ to: string; g: number; id: string }>>} */
  const adj = new Map();
  const link = (x, y, g, id) => {
    if (!adj.has(x)) adj.set(x, []);
    adj.get(x).push({ to: y, g, id });
  };
  for (const comp of circuit.components) {
    for (const [p, q, ohms] of resistorEdges(comp)) {
      const x = netlist.netOf(`${comp.id}.${p}`);
      const y = netlist.netOf(`${comp.id}.${q}`);
      if (!x || !y || x === y) continue;
      link(x, y, 1 / ohms, comp.id);
      link(y, x, 1 / ohms, comp.id);
    }
  }

  // Nets reachable from the red probe through resistors.
  const seen = new Set([na]);
  const queue = [na];
  const through = new Set();
  while (queue.length) {
    const n = queue.shift();
    for (const e of adj.get(n) || []) {
      through.add(e.id);
      if (!seen.has(e.to)) {
        seen.add(e.to);
        queue.push(e.to);
      }
    }
  }
  if (!seen.has(nb)) return { kind: "open", ohms: null, through: [] };

  // Equivalent resistance: put 1 A in at the red probe, hold the black probe at 0 V, solve for the
  // red probe's voltage (nodal analysis, Gaussian elimination; nets on a bench are few).
  const nodes = [...seen].filter((n) => n !== nb);
  const index = new Map(nodes.map((n, i) => [n, i]));
  const N = nodes.length;
  const A = Array.from({ length: N }, () => new Float64Array(N + 1));
  for (const n of nodes) {
    const i = index.get(n);
    for (const e of adj.get(n) || []) {
      A[i][i] += e.g;
      const j = index.get(e.to);
      if (j !== undefined) A[i][j] -= e.g;
    }
  }
  A[index.get(na)][N] = 1;
  for (let c = 0; c < N; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < N; r += 1) if (Math.abs(A[r][c]) > Math.abs(A[pivot][c])) pivot = r;
    if (Math.abs(A[pivot][c]) < 1e-15) return { kind: "open", ohms: null, through: [] };
    [A[c], A[pivot]] = [A[pivot], A[c]];
    for (let r = 0; r < N; r += 1) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      if (f === 0) continue;
      for (let k = c; k <= N; k += 1) A[r][k] -= f * A[c][k];
    }
  }
  const i = index.get(na);
  const ohms = A[i][N] / A[i][i];
  return { kind: "resistance", ohms, through: [...through].sort() };
}

/** "220 Ω", "4.70 kΩ", "1.00 MΩ" — three significant figures, like a meter's display. */
export function formatOhms(ohms) {
  if (ohms === null || ohms === undefined || !Number.isFinite(ohms)) return "OL";
  if (ohms < 1) return `${ohms.toFixed(1)} Ω`;
  const [v, unit] = ohms >= 1e6 ? [ohms / 1e6, "MΩ"] : ohms >= 1e3 ? [ohms / 1e3, "kΩ"] : [ohms, "Ω"];
  return `${v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)} ${unit}`;
}
