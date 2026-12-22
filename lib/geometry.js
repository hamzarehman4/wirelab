/**
 * Placement geometry: where a part's pins are on the canvas, and which breadboard holes they go into.
 *
 * A part's local coordinates are pitch units; layout {x, y} is the world position of local (0, 0)
 * and rotation turns the part about a whole-pitch pivot, so pins stay on the 0.1" grid at every
 * rotation. Mounting (pin → hole) is computed here only when the user places or moves something,
 * and is then stored as explicit "mount" connections — validation never guesses from positions.
 */

import { PITCH } from "./constants.js";
import { getComponentDef } from "./components.js";

/**
 * Rotation centre (whole pitch units). Parts may fix it (`def.pivot`) so that correcting an outline
 * never moves rotated parts in saved projects.
 * @param {{ box: { x: number; y: number; w: number; h: number }; pivot?: { x: number; y: number } }} def
 */
export function pivotOf(def) {
  if (def.pivot) return def.pivot;
  const b = def.box;
  return { x: Math.round(b.x + b.w / 2), y: Math.round(b.y + b.h / 2) };
}

/** Whether a part's pins can go into breadboard holes (female-header boards like the Uno can't). */
export function canMount(def) {
  return Boolean(def) && !def.breadboard && def.mount !== false;
}

/** Rotate a local point clockwise (screen coordinates) about the pivot. */
export function rotateLocal(x, y, rotation, pivot) {
  const dx = x - pivot.x;
  const dy = y - pivot.y;
  switch (rotation) {
    case 90:
      return { x: pivot.x - dy, y: pivot.y + dx };
    case 180:
      return { x: pivot.x - dx, y: pivot.y - dy };
    case 270:
      return { x: pivot.x + dy, y: pivot.y - dx };
    default:
      return { x, y };
  }
}

/** World position of a pin. */
export function pinWorld(def, pin, place) {
  const r = rotateLocal(pin.x, pin.y, place?.rotation || 0, pivotOf(def));
  return { x: (place?.x || 0) + r.x * PITCH, y: (place?.y || 0) + r.y * PITCH };
}

/** World-space bounding box of a placed part. */
export function worldBox(def, place) {
  const b = def.box;
  const pv = pivotOf(def);
  const corners = [
    rotateLocal(b.x, b.y, place?.rotation || 0, pv),
    rotateLocal(b.x + b.w, b.y, place?.rotation || 0, pv),
    rotateLocal(b.x, b.y + b.h, place?.rotation || 0, pv),
    rotateLocal(b.x + b.w, b.y + b.h, place?.rotation || 0, pv)
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return {
    x: (place?.x || 0) + x0 * PITCH,
    y: (place?.y || 0) + y0 * PITCH,
    w: (Math.max(...xs) - x0) * PITCH,
    h: (Math.max(...ys) - y0) * PITCH
  };
}

export function snap(v) {
  return Math.round(v / PITCH) * PITCH;
}

const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;

/** Every breadboard hole on the canvas, by world position. */
export function holeIndex(circuit) {
  const index = new Map();
  for (const c of circuit.components) {
    const def = getComponentDef(c.type);
    if (!def?.breadboard) continue;
    const place = circuit.layout.components[c.id];
    if (!place) continue;
    for (const pin of def.pins) {
      const w = pinWorld(def, pin, place);
      index.set(key(w.x, w.y), `${c.id}.${pin.id}`);
    }
  }
  return index;
}

/**
 * Which holes the given parts' pins sit in right now.
 * @param {any} circuit
 * @param {string[]} componentIds  parts to check (breadboards themselves are skipped)
 * @param {Map<string, string>} [index]
 * @returns {Array<{ from: string; to: string }>}
 */
export function mountsFor(circuit, componentIds, index = holeIndex(circuit)) {
  const out = [];
  if (!index.size) return out;
  const wanted = new Set(componentIds);
  for (const c of circuit.components) {
    if (!wanted.has(c.id)) continue;
    const def = getComponentDef(c.type);
    if (!canMount(def)) continue;
    const place = circuit.layout.components[c.id];
    if (!place) continue;
    for (const pin of def.pins) {
      const w = pinWorld(def, pin, place);
      const hole = index.get(key(w.x, w.y));
      if (hole) out.push({ from: `${c.id}.${pin.id}`, to: hole });
    }
  }
  return out;
}

/**
 * World rectangles of boards whose PCB sits over a breadboard and hides the holes underneath
 * (only boards that are actually plugged in). Shrunk a hair so a hole exactly on the edge counts
 * as free.
 * @returns {Array<{ inst: string; x0: number; y0: number; x1: number; y1: number; pins: Set<string> }>}
 */
export function coveringBoards(circuit) {
  const plugged = new Set();
  for (const k of circuit.connections) if (k.kind === "mount") plugged.add(String(k.from).split(".")[0]);
  const out = [];
  for (const c of circuit.components) {
    const def = getComponentDef(c.type);
    if (!def?.covers || !plugged.has(c.id)) continue;
    const place = circuit.layout.components[c.id];
    if (!place) continue;
    const b = worldBox(def, place);
    const e = 0.02 * PITCH;
    out.push({ inst: c.id, x0: b.x + e, y0: b.y + e, x1: b.x + b.w - e, y1: b.y + b.h - e, pins: new Set(def.pins.map((p) => `${c.id}.${p.id}`)) });
  }
  return out;
}

/** World position of any pin ref ("bb1.c12", "led1.anode"), or null. */
export function pinRefWorld(circuit, ref) {
  const dot = String(ref).indexOf(".");
  if (dot < 1) return null;
  const inst = ref.slice(0, dot);
  const comp = circuit.components.find((c) => c.id === inst);
  const def = getComponentDef(comp?.type);
  const pin = def?.pinById.get(ref.slice(dot + 1));
  const place = circuit.layout.components[inst];
  return pin && place ? pinWorld(def, pin, place) : null;
}

/** Midpoint-free orthogonal path for a wire: from, waypoints, to. */
export function wirePath(points) {
  if (!points.length) return "";
  return points.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
}
