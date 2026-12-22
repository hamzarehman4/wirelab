/**
 * Editing operations on a circuit document. Each returns a new document (the editor keeps old
 * ones for undo), so these are plain functions that are easy to test.
 */

import { LAB_LIMITS, PITCH, WIRE_COLOR_IDS, WIRE_STYLE_IDS } from "./constants.js";
import { cleanProperties, defaultProperties, getComponentDef } from "./components.js";
import { holeIndex, mountsFor, snap, worldBox } from "./geometry.js";
import { connectionKey, nextConnectionId, nextInstanceId, parsePinRef } from "./schema.js";

const clone = (c) => ({
  ...c,
  components: [...c.components],
  connections: [...c.connections],
  layout: { components: { ...c.layout.components }, wires: { ...c.layout.wires } }
});

/** Recompute every pin-in-hole mount from current positions (wires are untouched). */
export function remountAll(circuit) {
  const next = clone(circuit);
  next.connections = next.connections.filter((k) => k.kind !== "mount");
  const index = holeIndex(next);
  const taken = new Set(next.connections.map((k) => k.id));
  const seen = new Set(next.connections.map((k) => connectionKey(k.from, k.to)));
  const ids = next.components.map((c) => c.id);
  for (const m of mountsFor(next, ids, index)) {
    const ck = connectionKey(m.from, m.to);
    if (seen.has(ck)) continue;
    seen.add(ck);
    const id = nextConnectionId(next, "mount", taken);
    taken.add(id);
    next.connections.push({ id, from: m.from, to: m.to, kind: "mount" });
  }
  return next;
}

/** @returns {{ circuit: any; id: string | null; error?: string }} */
export function addComponent(circuit, type, place, extra = {}) {
  const def = getComponentDef(type);
  if (!def) return { circuit, id: null, error: "Unknown part" };
  if (circuit.components.length >= LAB_LIMITS.components) {
    return { circuit, id: null, error: `A project can hold up to ${LAB_LIMITS.components} parts.` };
  }
  const next = clone(circuit);
  const id = extra.id && !next.components.some((c) => c.id === extra.id) ? extra.id : nextInstanceId(next, type);
  next.components.push({
    id,
    type,
    label: String(extra.label || "").slice(0, LAB_LIMITS.labelLength),
    properties: cleanProperties(def, { ...defaultProperties(def), ...(extra.properties || {}) })
  });
  next.layout.components[id] = { x: snap(place?.x || 0), y: snap(place?.y || 0), rotation: place?.rotation || 0 };
  return { circuit: remountAll(next), id };
}

/** Parts sitting in the given breadboards' holes (they travel with the board). */
export function partsMountedOn(circuit, boardIds) {
  const boards = new Set(boardIds);
  const out = new Set();
  for (const k of circuit.connections) {
    if (k.kind !== "mount") continue;
    const a = parsePinRef(k.from)?.inst;
    const b = parsePinRef(k.to)?.inst;
    if (boards.has(b)) out.add(a);
    if (boards.has(a)) out.add(b);
  }
  for (const id of boards) out.delete(id);
  return out;
}

/** Everything that moves when these parts move (a breadboard carries what's plugged into it). */
export function movingSet(circuit, ids) {
  const set = new Set(ids);
  const boards = ids.filter((id) => getComponentDef(circuit.components.find((c) => c.id === id)?.type)?.breadboard);
  for (const id of partsMountedOn(circuit, boards)) set.add(id);
  return set;
}

export function moveComponents(circuit, ids, dx, dy) {
  if (!ids.length || (!dx && !dy)) return circuit;
  const next = clone(circuit);
  const moving = movingSet(circuit, ids);
  for (const id of moving) {
    const p = next.layout.components[id];
    if (!p) continue;
    next.layout.components[id] = { ...p, x: snap(p.x + dx), y: snap(p.y + dy) };
  }
  // Wire bends between two moving parts move with them.
  for (const k of next.connections) {
    if (k.kind !== "wire") continue;
    const a = parsePinRef(k.from)?.inst;
    const b = parsePinRef(k.to)?.inst;
    const w = next.layout.wires[k.id];
    if (w?.points?.length && moving.has(a) && moving.has(b)) {
      next.layout.wires[k.id] = { ...w, points: w.points.map((pt) => ({ x: snap(pt.x + dx), y: snap(pt.y + dy) })) };
    }
  }
  return remountAll(next);
}

export function rotateComponents(circuit, ids, delta = 90) {
  if (!ids.length) return circuit;
  const next = clone(circuit);
  for (const id of ids) {
    const p = next.layout.components[id];
    const def = getComponentDef(next.components.find((c) => c.id === id)?.type);
    if (!p || !def || def.breadboard) continue;
    next.layout.components[id] = { ...p, rotation: (((p.rotation || 0) + delta) % 360 + 360) % 360 };
  }
  return remountAll(next);
}

/** Remove parts (and every connection touching them) and connections. */
export function deleteItems(circuit, { components = [], connections = [] }) {
  const parts = new Set(components);
  const conns = new Set(connections);
  if (!parts.size && !conns.size) return circuit;
  const next = clone(circuit);
  next.components = next.components.filter((c) => !parts.has(c.id));
  for (const id of parts) delete next.layout.components[id];
  next.connections = next.connections.filter((k) => {
    const gone = conns.has(k.id) || parts.has(parsePinRef(k.from)?.inst) || parts.has(parsePinRef(k.to)?.inst);
    if (gone) delete next.layout.wires[k.id];
    return !gone;
  });
  return remountAll(next);
}

/** @returns {{ circuit: any; id: string | null; error?: string }} */
export function addWire(circuit, from, to, opts = {}) {
  if (!from || !to || from === to) return { circuit, id: null, error: "Pick two different pins." };
  const pins = [parsePinRef(from), parsePinRef(to)];
  for (const r of pins) {
    const c = r && circuit.components.find((x) => x.id === r.inst);
    if (!c || !getComponentDef(c.type)?.pinById.has(r.pin)) return { circuit, id: null, error: "That pin no longer exists." };
  }
  const ck = connectionKey(from, to);
  if (circuit.connections.some((k) => connectionKey(k.from, k.to) === ck)) {
    return { circuit, id: null, error: "These two pins are already connected." };
  }
  if (circuit.connections.length >= LAB_LIMITS.connections) {
    return { circuit, id: null, error: `A project can hold up to ${LAB_LIMITS.connections} connections.` };
  }
  const next = clone(circuit);
  const id = nextConnectionId(next, "wire");
  next.connections.push({ id, from, to, kind: "wire" });
  next.layout.wires[id] = {
    color: WIRE_COLOR_IDS.includes(opts.color) ? opts.color : "green",
    points: (opts.points || []).slice(0, LAB_LIMITS.wirePoints).map((p) => ({ x: snap(p.x), y: snap(p.y) }))
  };
  if (opts.style === "flat") next.layout.wires[id].style = "flat";
  return { circuit: next, id };
}

/**
 * Move one end of a wire to another pin, keeping its id, colour, type and bends.
 * @param {"from" | "to"} end
 * @returns {{ circuit: any; ok: boolean; error?: string }}
 */
export function reconnectWire(circuit, id, end, pin) {
  const k = circuit.connections.find((c) => c.id === id && c.kind === "wire");
  if (!k || (end !== "from" && end !== "to")) return { circuit, ok: false, error: "That wire no longer exists." };
  if (k[end] === pin) return { circuit, ok: false };
  const other = end === "from" ? k.to : k.from;
  if (!pin || pin === other) return { circuit, ok: false, error: "A wire needs two different pins." };
  const r = parsePinRef(pin);
  const c = r && circuit.components.find((x) => x.id === r.inst);
  if (!c || !getComponentDef(c.type)?.pinById.has(r.pin)) return { circuit, ok: false, error: "That pin no longer exists." };
  const ck = connectionKey(pin, other);
  if (circuit.connections.some((x) => x.id !== id && connectionKey(x.from, x.to) === ck)) {
    return { circuit, ok: false, error: "These two pins are already connected." };
  }
  const next = clone(circuit);
  // Connection objects are shared with older documents (undo), so replace rather than edit.
  next.connections = next.connections.map((x) => (x.id === id ? { ...x, [end]: pin } : x));
  return { circuit: next, ok: true };
}

export function updateComponent(circuit, id, patch) {
  const i = circuit.components.findIndex((c) => c.id === id);
  if (i < 0) return circuit;
  const def = getComponentDef(circuit.components[i].type);
  const next = clone(circuit);
  const cur = next.components[i];
  next.components[i] = {
    ...cur,
    label: patch.label !== undefined ? String(patch.label).slice(0, LAB_LIMITS.labelLength) : cur.label,
    properties: patch.properties ? cleanProperties(def, { ...cur.properties, ...patch.properties }) : cur.properties
  };
  return next;
}

export function updateWire(circuit, id, patch) {
  const w = circuit.layout.wires[id];
  if (!w) return circuit;
  const next = clone(circuit);
  next.layout.wires[id] = {
    color: patch.color && WIRE_COLOR_IDS.includes(patch.color) ? patch.color : w.color,
    points: patch.points ? patch.points.slice(0, LAB_LIMITS.wirePoints).map((p) => ({ x: snap(p.x), y: snap(p.y) })) : w.points
  };
  const style = patch.style && WIRE_STYLE_IDS.includes(patch.style) ? patch.style : w.style;
  if (style === "flat") next.layout.wires[id].style = "flat";
  return next;
}

/** A copy of the selected parts and the wires between them, for the clipboard. */
export function copyFragment(circuit, ids) {
  const set = new Set(ids);
  const components = circuit.components.filter((c) => set.has(c.id));
  const wires = circuit.connections.filter(
    (k) => k.kind === "wire" && set.has(parsePinRef(k.from)?.inst) && set.has(parsePinRef(k.to)?.inst)
  );
  return {
    components: components.map((c) => ({ ...c, place: circuit.layout.components[c.id] })),
    wires: wires.map((k) => ({ ...k, look: circuit.layout.wires[k.id] }))
  };
}

/** Paste a fragment with fresh ids, offset by (dx, dy). Returns the new part ids. */
export function pasteFragment(circuit, fragment, dx = 4 * PITCH, dy = 4 * PITCH) {
  if (!fragment?.components?.length) return { circuit, ids: [] };
  let next = clone(circuit);
  const remap = new Map();
  for (const c of fragment.components) {
    if (next.components.length >= LAB_LIMITS.components) break;
    const id = nextInstanceId(next, c.type);
    remap.set(c.id, id);
    next.components.push({ id, type: c.type, label: c.label, properties: { ...c.properties } });
    const p = c.place || { x: 0, y: 0, rotation: 0 };
    next.layout.components[id] = { x: snap(p.x + dx), y: snap(p.y + dy), rotation: p.rotation || 0 };
  }
  for (const k of fragment.wires || []) {
    const a = parsePinRef(k.from);
    const b = parsePinRef(k.to);
    if (!remap.has(a?.inst) || !remap.has(b?.inst)) continue;
    const res = addWire(next, `${remap.get(a.inst)}.${a.pin}`, `${remap.get(b.inst)}.${b.pin}`, {
      color: k.look?.color,
      style: k.look?.style,
      points: (k.look?.points || []).map((pt) => ({ x: pt.x + dx, y: pt.y + dy }))
    });
    next = res.circuit;
  }
  return { circuit: remountAll(next), ids: [...remap.values()] };
}

/** Bounding box of everything on the canvas (world units), or null when empty. */
export function contentBounds(circuit) {
  let box = null;
  for (const c of circuit.components) {
    const def = getComponentDef(c.type);
    const p = circuit.layout.components[c.id];
    if (!def || !p) continue;
    const b = worldBox(def, p);
    box = box
      ? { x0: Math.min(box.x0, b.x), y0: Math.min(box.y0, b.y), x1: Math.max(box.x1, b.x + b.w), y1: Math.max(box.y1, b.y + b.h) }
      : { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h };
  }
  return box;
}

/**
 * Apply a reviewed change set (from the AI assistant) as one step:
 *   add:     [{ ref, type, label?, properties? }]   new parts; `ref` names them inside the patch
 *   connect: [{ from, to }]                          pins as "<id or ref>.<pin>"
 *   remove:  [id]                                    existing parts to delete
 * New parts are laid out in a column to the right of the current design and joined with wires.
 * @returns {{ circuit: any; added: string[]; wires: number; skipped: string[] }}
 */
export function applyCircuitPatch(circuit, patch) {
  const skipped = [];
  let next = circuit;
  if (patch?.remove?.length) next = deleteItems(next, { components: patch.remove.filter((id) => next.components.some((c) => c.id === id)) });
  const bounds = contentBounds(next);
  let x = snap((bounds ? bounds.x1 : 0) + 8 * PITCH);
  let y = snap(bounds ? bounds.y0 : 0);
  const refs = new Map();
  const added = [];
  for (const item of patch?.add || []) {
    const def = getComponentDef(item.type);
    if (!def) {
      skipped.push(`Unknown part "${item.type}"`);
      continue;
    }
    // Place so the part's box starts at (x, y).
    const probe = worldBox(def, { x: 0, y: 0, rotation: 0 });
    const res = addComponent(next, item.type, { x: x - probe.x, y: y - probe.y, rotation: 0 }, { label: item.label, properties: item.properties });
    if (!res.id) {
      skipped.push(res.error || `Couldn't add ${def.name}`);
      continue;
    }
    next = res.circuit;
    refs.set(item.ref || res.id, res.id);
    added.push(res.id);
    y += probe.h + 4 * PITCH;
    if (y - (bounds ? bounds.y0 : 0) > 60 * PITCH) {
      y = snap(bounds ? bounds.y0 : 0);
      x += 30 * PITCH;
    }
  }
  const resolve = (ref) => {
    const r = parsePinRef(ref);
    if (!r) return null;
    const inst = refs.get(r.inst) || r.inst;
    return `${inst}.${r.pin}`;
  };
  let wires = 0;
  const colors = ["green", "blue", "yellow", "orange", "purple"];
  for (const k of patch?.connect || []) {
    const from = resolve(k.from);
    const to = resolve(k.to);
    const color = /gnd|minus|cathode/i.test(`${from} ${to}`) ? "black" : /vcc|3v3|5v|vin|plus/i.test(`${from} ${to}`) ? "red" : colors[wires % colors.length];
    const res = addWire(next, from, to, { color });
    if (res.id) {
      next = res.circuit;
      wires += 1;
    } else {
      skipped.push(`${k.from} → ${k.to}: ${res.error}`);
    }
  }
  return { circuit: next, added, wires, skipped };
}
