/**
 * Guided projects (Phase 3, learning tracks v1): the registry, step evaluation, and what a new
 * guided project starts with.
 *
 * A project document records which guide it follows in `circuit.guide` (no database change):
 *   { id: "blink", done: ["try"], completedAt?: ISO }
 * `done` keeps the "try it" steps the student already passed (wiring and code steps are checked
 * live, so they never go stale).
 */
import { getBoardProfile } from "../boards.js";
import { createStarter } from "../templates.js";
import { startSketch } from "./build.js";
import { BEGINNER } from "./projects/beginner.js";
import { INTERMEDIATE } from "./projects/intermediate.js";

export const TRACKS = [
  { id: "beginner", label: "Beginner", hint: "LEDs, buttons, sensors and sound on the breadboard", projects: BEGINNER },
  { id: "intermediate", label: "Intermediate", hint: "Modules, libraries and screens", projects: INTERMEDIATE }
];

export const GUIDED = [...BEGINNER, ...INTERMEDIATE];
const BY_ID = new Map(GUIDED.map((p) => [p.id, p]));

export function getGuided(id) {
  return BY_ID.get(String(id || "")) || null;
}

export function guidedFits(id, boardId) {
  const p = getGuided(id);
  return Boolean(p && p.boards.includes(boardId));
}

/** The next project in the same track (for "Next project"). */
export function nextGuided(id) {
  const p = getGuided(id);
  if (!p) return null;
  const list = TRACKS.find((t) => t.id === p.track)?.projects || [];
  return list[list.indexOf(p) + 1] || null;
}

const ID_RE = /^[a-z0-9-]{1,40}$/;

/** Clean a stored `guide` value (from the browser): known project, step ids only. */
export function cleanGuide(raw) {
  if (!raw || typeof raw !== "object" || !ID_RE.test(String(raw.id || ""))) return null;
  const p = getGuided(raw.id);
  if (!p) return null;
  const steps = new Set(p.steps.map((s) => s.id));
  const done = [...new Set((Array.isArray(raw.done) ? raw.done : []).map(String).filter((s) => steps.has(s)))];
  const out = { id: p.id, done };
  if (typeof raw.completedAt === "string" && !Number.isNaN(Date.parse(raw.completedAt))) out.completedAt = new Date(raw.completedAt).toISOString();
  return out;
}

/** A new guided project: its starting circuit (with the guide recorded) and starting sketch. */
export function createGuided(boardId, id) {
  const p = getGuided(id);
  const board = getBoardProfile(boardId);
  if (!p || !board || !p.boards.includes(board.id)) return null;
  const circuit = p.start ? p.start(board.id) : createStarter(board.id, "empty").circuit;
  return { circuit: { ...circuit, guide: { id: p.id, done: [] } }, files: [{ name: "sketch.ino", content: startSketch(board, p.title) }], name: p.title };
}

/**
 * Where the student is. Steps are checked in order with shared facts (which LED is on which pin),
 * so later steps can check the sketch against the wiring.
 * @param {any} project a guided project
 * @param {any} q query (lib/learn/query.js)
 * @param {{ log?: any; running?: boolean; done?: string[] }} opts
 */
export function evaluateGuide(project, q, { log = null, running = false, done = [] } = {}) {
  const f = {};
  const steps = project.steps.map((s) => {
    if (s.run) {
      if (done.includes(s.id)) return { ...s, kind: "run", result: { ok: true } };
      if (!log || (!running && !log.frames.length)) return { ...s, kind: "run", result: { ok: false, hint: "Press Start to run your sketch on the virtual board.", idle: true } };
      return { ...s, kind: "run", result: s.run(log, f, q) };
    }
    let result;
    try {
      result = s.check(q, f);
    } catch (e) {
      result = { ok: false, hint: "This step couldn't be checked." };
      console.warn("[lab guide] check failed", project.id, s.id, e);
    }
    return { ...s, kind: s.code ? "code" : "build", result };
  });
  const current = steps.findIndex((s) => !s.result.ok);
  return { steps, current, complete: current === -1, facts: f };
}

/**
 * The project's sketch for what the student wired (pins from the facts, else the reference pins).
 * @param {any} project
 * @param {{ board: any; facts?: any; q?: any }} opts
 */
export function guidedCode(project, { board, facts = null, q = null }) {
  const p = { ...project.pins, ...(facts && q ? project.codePins(facts, q) : {}) };
  return `// ${board.name}\n// ${project.title}\n\n${project.code(p)}`;
}

export { CONCEPTS, conceptFor } from "./concepts.js";
