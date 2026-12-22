/**
 * Circuit document — versioned, structured, and checked on the server on every save.
 *
 * {
 *   schemaVersion: 1,
 *   components:  [{ id, type, label, properties }]                 ← electrical / logical
 *   connections: [{ id, from: "led1.anode", to: "bb1.e12", kind }] ← kind "wire" | "mount"
 *   layout: {                                                       ← drawing only
 *     components: { [id]: { x, y, rotation } },
 *     wires:      { [connectionId]: { color, points: [{x, y}], style? } }   style: "flat" (default jumper)
 *   }
 * }
 *
 * Optional `guide: { id, done: [stepId…], completedAt? }` — the guided project it follows
 * (lib/learn). Only its shape is checked here; the project id is checked when it's created.
 *
 * "mount" = a pin pushed into a breadboard hole (recorded when the part is placed); "wire" = a
 * jumper the user drew. Logical data and layout are kept apart so validation, the AI and a future
 * simulator never depend on drawing coordinates.
 */

import { CIRCUIT_SCHEMA_VERSION, FILE_NAME_RE, INSTANCE_ID_RE, LAB_LIMITS, ROTATIONS, WIRE_COLOR_IDS } from "./constants.js";
import { cleanProperties, getComponentDef } from "./components.js";

export function emptyCircuit() {
  return { schemaVersion: CIRCUIT_SCHEMA_VERSION, components: [], connections: [], layout: { components: {}, wires: {} } };
}

/** "led1.anode" → { inst: "led1", pin: "anode" } (pin ids may not contain dots). */
export function parsePinRef(ref) {
  const s = String(ref || "");
  const i = s.indexOf(".");
  if (i <= 0 || i === s.length - 1) return null;
  return { inst: s.slice(0, i), pin: s.slice(i + 1) };
}

/** Order-independent key for a connection between two pins. */
export function connectionKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Next free instance id for a part type ("led3"). */
export function nextInstanceId(circuit, type) {
  const def = getComponentDef(type);
  const prefix = (def?.idPrefix || "part").toLowerCase();
  const used = new Set(circuit.components.map((c) => c.id));
  for (let n = 1; n < 10000; n += 1) {
    const id = `${prefix}${n}`;
    if (!used.has(id)) return id;
  }
  return `${prefix}${Date.now()}`;
}

/** Next free connection id ("w12" for wires, "m40" for mounts). */
export function nextConnectionId(circuit, kind = "wire", taken = null) {
  const prefix = kind === "mount" ? "m" : "w";
  const used = taken || new Set(circuit.connections.map((c) => c.id));
  let n = circuit.connections.length + 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/**
 * Bring an older document up to the current schema. Throws on a version newer than this code
 * knows (a newer app saved it): better to refuse than to silently drop data.
 */
export function migrateCircuit(raw) {
  if (!raw || typeof raw !== "object") return emptyCircuit();
  const version = Number(raw.schemaVersion || 1);
  if (version > CIRCUIT_SCHEMA_VERSION) {
    const err = new Error(`This project was saved by a newer version of WireLab (schema ${version}). Reload the page.`);
    err.status = 409;
    throw err;
  }
  // Version 1 is the first schema: nothing to migrate yet.
  return raw;
}

const finite = (v, lo = -100000, hi = 100000) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};

/**
 * Check and clean a circuit from an untrusted source (the browser or the AI). Anything invalid is
 * dropped and listed in `dropped`, so a save never stores a broken document.
 * @returns {{ circuit: ReturnType<typeof emptyCircuit>; dropped: string[] }}
 */
export function sanitizeCircuit(input) {
  const raw = migrateCircuit(input);
  const dropped = [];
  const out = emptyCircuit();
  const rawComponents = Array.isArray(raw.components) ? raw.components : [];
  const layoutIn = raw.layout && typeof raw.layout === "object" ? raw.layout : {};
  const placesIn = layoutIn.components && typeof layoutIn.components === "object" ? layoutIn.components : {};
  const wiresIn = layoutIn.wires && typeof layoutIn.wires === "object" ? layoutIn.wires : {};

  const ids = new Set();
  for (const c of rawComponents) {
    if (out.components.length >= LAB_LIMITS.components) {
      dropped.push(`More than ${LAB_LIMITS.components} parts — the rest were not saved.`);
      break;
    }
    const id = String(c?.id || "");
    const def = getComponentDef(String(c?.type || ""));
    if (!INSTANCE_ID_RE.test(id) || ids.has(id)) {
      dropped.push(`Part with invalid or repeated id "${id.slice(0, 40)}" removed.`);
      continue;
    }
    if (!def) {
      dropped.push(`Unknown part type "${String(c?.type || "").slice(0, 40)}" removed.`);
      continue;
    }
    ids.add(id);
    out.components.push({
      id,
      type: def.type,
      label: String(c?.label || "").replace(/\s+/g, " ").trim().slice(0, LAB_LIMITS.labelLength),
      properties: cleanProperties(def, c?.properties)
    });
    const p = placesIn[id] || {};
    out.layout.components[id] = {
      x: finite(p.x) ?? 0,
      y: finite(p.y) ?? 0,
      rotation: ROTATIONS.includes(Number(p.rotation)) ? Number(p.rotation) : 0
    };
  }

  const byId = new Map(out.components.map((c) => [c.id, getComponentDef(c.type)]));
  const pinExists = (ref) => {
    const r = parsePinRef(ref);
    if (!r) return false;
    const def = byId.get(r.inst);
    return Boolean(def && def.pinById.has(r.pin));
  };

  const seen = new Set();
  const connIds = new Set();
  const rawConnections = Array.isArray(raw.connections) ? raw.connections : [];
  for (const k of rawConnections) {
    if (out.connections.length >= LAB_LIMITS.connections) {
      dropped.push(`More than ${LAB_LIMITS.connections} connections — the rest were not saved.`);
      break;
    }
    const from = String(k?.from || "");
    const to = String(k?.to || "");
    const kind = k?.kind === "mount" ? "mount" : "wire";
    if (!pinExists(from) || !pinExists(to)) {
      dropped.push(`Connection ${from.slice(0, 40)} → ${to.slice(0, 40)} points at a pin that doesn't exist.`);
      continue;
    }
    if (from === to || parsePinRef(from).inst === parsePinRef(to).inst && kind === "mount") {
      dropped.push(`Connection from ${from} to itself removed.`);
      continue;
    }
    const ck = connectionKey(from, to);
    if (seen.has(ck)) {
      dropped.push(`Duplicate connection ${from} ↔ ${to} removed.`);
      continue;
    }
    seen.add(ck);
    let id = /^[a-z][a-z0-9_-]{0,39}$/i.test(String(k?.id || "")) ? String(k.id) : "";
    if (!id || connIds.has(id)) id = nextConnectionId(out, kind, connIds);
    connIds.add(id);
    out.connections.push({ id, from, to, kind });
    if (kind === "wire") {
      const w = wiresIn[k?.id] || {};
      const points = (Array.isArray(w.points) ? w.points : [])
        .slice(0, LAB_LIMITS.wirePoints)
        .map((pt) => ({ x: finite(pt?.x), y: finite(pt?.y) }))
        .filter((pt) => pt.x !== null && pt.y !== null);
      out.layout.wires[id] = { color: WIRE_COLOR_IDS.includes(w.color) ? w.color : "green", points };
      if (w.style === "flat") out.layout.wires[id].style = "flat";
    }
  }
  const guide = cleanGuideShape(raw.guide);
  if (guide) out.guide = guide;
  return { circuit: out, dropped };
}

const GUIDE_ID_RE = /^[a-z0-9-]{1,40}$/;

/** A stored guided-project record: { id, done: [step ids], completedAt? } (shape only). */
export function cleanGuideShape(raw) {
  if (!raw || typeof raw !== "object" || !GUIDE_ID_RE.test(String(raw.id || ""))) return null;
  const done = [...new Set((Array.isArray(raw.done) ? raw.done : []).map(String).filter((s) => GUIDE_ID_RE.test(s)))].slice(0, 30);
  const out = { id: String(raw.id), done };
  if (typeof raw.completedAt === "string" && !Number.isNaN(Date.parse(raw.completedAt))) out.completedAt = new Date(raw.completedAt).toISOString();
  return out;
}

/**
 * Check and clean project source files.
 * @returns {{ files: Array<{ name: string; content: string }>; dropped: string[] }}
 */
export function sanitizeFiles(input) {
  const dropped = [];
  const files = [];
  const names = new Set();
  let total = 0;
  for (const f of Array.isArray(input) ? input : []) {
    if (files.length >= LAB_LIMITS.files) {
      dropped.push(`Only ${LAB_LIMITS.files} files per project — the rest were not saved.`);
      break;
    }
    const name = String(f?.name || "").trim();
    const content = typeof f?.content === "string" ? f.content.replaceAll("\0", "") : ""; // Postgres can't store NUL
    if (!FILE_NAME_RE.test(name)) {
      dropped.push(`File name "${name.slice(0, 60)}" isn't allowed (letters, numbers, _ . - and .ino/.h/.cpp/.c/.txt/.md).`);
      continue;
    }
    if (names.has(name.toLowerCase())) {
      dropped.push(`Duplicate file "${name}" removed.`);
      continue;
    }
    const bytes = new TextEncoder().encode(content).length;
    if (bytes > LAB_LIMITS.fileBytes) {
      dropped.push(`"${name}" is larger than ${Math.round(LAB_LIMITS.fileBytes / 1024)} KB.`);
      continue;
    }
    if (total + bytes > LAB_LIMITS.totalFileBytes) {
      dropped.push(`Project files are over ${Math.round(LAB_LIMITS.totalFileBytes / 1024)} KB in total — "${name}" not saved.`);
      continue;
    }
    total += bytes;
    names.add(name.toLowerCase());
    files.push({ name, content });
  }
  return { files, dropped };
}

export function cleanProjectName(v) {
  return String(v || "").replace(/\s+/g, " ").trim().slice(0, LAB_LIMITS.nameLength);
}

export function cleanDescription(v) {
  return String(v || "").trim().slice(0, LAB_LIMITS.descriptionLength);
}
