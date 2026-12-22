/**
 * Reading the AI assistant's reply. The model may propose changes only inside two kinds of fenced
 * blocks; everything it proposes is checked against the registry and the current circuit here,
 * and the user reviews it before anything changes:
 *
 *   ```cpp file=sketch.ino            full new contents of a project file
 *   ...
 *   ```
 *   ```lab-circuit                parts to add, pins to connect, parts to remove
 *   { "add": [...], "connect": [...], "remove": [...] }
 *   ```
 */

import { FILE_NAME_RE } from "./constants.js";
import { cleanProperties, getComponentDef } from "./components.js";
import { parsePinRef } from "./schema.js";

const CODE_RE = /```[ \t]*([A-Za-z+#-]*)[ \t]+file=([^\s`]+)[ \t]*\n([\s\S]*?)```/g;
const CIRCUIT_RE = /```[ \t]*lab-circuit[ \t]*\n([\s\S]*?)```/g;
const REF_RE = /^[a-z][a-z0-9_]{0,19}$/i;
const MAX_ADD = 20;
const MAX_CONNECT = 60;

/**
 * @param {string} reply   raw model output
 * @param {any} circuit    the project's current circuit (to check pins against)
 */
export function parseAssistantReply(reply, circuit) {
  const notes = [];
  let text = String(reply || "");

  /** @type {Array<{ file: string; content: string }>} */
  const code = [];
  text = text.replace(CODE_RE, (whole, _lang, file, body) => {
    if (!FILE_NAME_RE.test(file)) {
      notes.push(`Ignored a code suggestion for "${file.slice(0, 60)}" — not an allowed file name.`);
      return "";
    }
    if (code.some((c) => c.file === file)) return "";
    code.push({ file, content: body.replace(/\s+$/, "") + "\n" });
    return "";
  });

  let patch = null;
  text = text.replace(CIRCUIT_RE, (whole, body) => {
    if (patch) return "";
    let raw;
    try {
      raw = JSON.parse(body);
    } catch {
      notes.push("The suggested circuit change couldn't be read, so it was left out.");
      return "";
    }
    patch = checkPatch(raw, circuit);
    if (!patch.add.length && !patch.connect.length && !patch.remove.length) {
      notes.push(...patch.problems);
      patch = null;
    }
    return "";
  });

  return { text: text.replace(/\n{3,}/g, "\n\n").trim(), code, circuit: patch, notes };
}

/** Keep only valid, existing things in a proposed circuit change. */
export function checkPatch(raw, circuit) {
  const problems = [];
  const existing = new Map((circuit?.components || []).map((c) => [c.id, getComponentDef(c.type)]));
  const add = [];
  const refs = new Map();
  for (const item of (Array.isArray(raw?.add) ? raw.add : []).slice(0, MAX_ADD)) {
    const def = getComponentDef(String(item?.type || ""));
    const ref = String(item?.ref || "");
    if (!def || def.category === "microcontrollers" && [...existing.values()].some((d) => d?.category === "microcontrollers")) {
      problems.push(def ? `Skipped adding a second board (${def.name}).` : `Unknown part "${String(item?.type || "").slice(0, 40)}" skipped.`);
      continue;
    }
    if (!REF_RE.test(ref) || refs.has(ref) || existing.has(ref)) {
      problems.push(`Part reference "${ref.slice(0, 20)}" is missing or already used.`);
      continue;
    }
    refs.set(ref, def);
    add.push({ ref, type: def.type, label: String(item?.label || "").slice(0, 60), properties: cleanProperties(def, item?.properties) });
  }
  const pinOk = (ref) => {
    const r = parsePinRef(ref);
    if (!r) return false;
    const def = refs.get(r.inst) || existing.get(r.inst);
    return Boolean(def?.pinById.has(r.pin));
  };
  const connect = [];
  const seen = new Set();
  for (const k of (Array.isArray(raw?.connect) ? raw.connect : []).slice(0, MAX_CONNECT)) {
    const from = String(k?.from || "");
    const to = String(k?.to || "");
    if (!pinOk(from) || !pinOk(to) || from === to) {
      problems.push(`Connection ${from.slice(0, 40)} → ${to.slice(0, 40)} skipped (unknown pin).`);
      continue;
    }
    const key = [from, to].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    connect.push({ from, to });
  }
  const remove = (Array.isArray(raw?.remove) ? raw.remove : []).map(String).filter((id) => existing.has(id) && existing.get(id)?.category !== "microcontrollers");
  return { add, connect, remove, problems, summary: String(raw?.summary || "").slice(0, 200) };
}
