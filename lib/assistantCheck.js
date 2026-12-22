/**
 * What a suggestion from the assistant would do to the project, worked out before the user decides:
 * which problems it fixes, which it brings, and how much code changes. The same wiring and code
 * checks as everywhere else; compiling is asked for separately (it needs the compile service).
 */
import { checkPatch } from "./assistantParse.js";
import { getBoardProfile } from "./boards.js";
import { checkCodeLink } from "./codeLink.js";
import { buildNetlist } from "./netlist.js";
import { applyCircuitPatch } from "./ops.js";
import { validateCircuit } from "./validate.js";

/** Problems worth telling about, by id: tips don't count. */
function problemsOf({ circuit, files, board }) {
  const link = checkCodeLink({ circuit, netlist: buildNetlist(circuit), board: getBoardProfile(board), files });
  const all = [...validateCircuit(circuit, { board }).issues, ...link.issues].filter((i) => i.severity !== "info");
  // A code issue's id carries its line, which moves when lines are added above it.
  return new Map(all.map((i) => [i.at ? `${i.code}:${i.pins.join(",")}` : i.id, i]));
}

export function withCode(files, code) {
  const next = new Map(files.map((f) => [f.name, f]));
  for (const c of code) next.set(c.file, { ...next.get(c.file), name: c.file, content: c.content });
  return [...next.values()];
}

/**
 * @param {{ circuit: any, files: Array<{ name: string, content: string }>, board: string }} project
 * @param {{ code?: Array<{ file: string, content: string }>, circuit?: any }} proposal
 * @returns {{ files: any[], fixes: string[], leaves: string[], changes: Record<string, { added: number, removed: number }> }}
 */
export function reviewProposal(project, { code = [], circuit: patch = null }) {
  const files = withCode(project.files, code);
  const circuit = patch ? applyCircuitPatch(project.circuit, checkPatch(patch, project.circuit)).circuit : project.circuit;
  const before = problemsOf(project);
  const after = problemsOf({ circuit, files, board: project.board });
  const only = (a, b) => [...new Set([...a].filter(([id]) => !b.has(id)).map(([, i]) => i.title))];
  const old = new Map(project.files.map((f) => [f.name, f.content]));
  return {
    files,
    fixes: only(before, after),
    leaves: only(after, before),
    changes: Object.fromEntries(code.map((c) => [c.file, lineChanges(old.get(c.file) ?? "", c.content)]))
  };
}

/** How many lines a change adds and removes. */
export function lineChanges(from, to) {
  const lines = (s) => (s.trimEnd() ? s.trimEnd().split("\n").map((l) => l.trimEnd()) : []);
  let a = lines(from);
  let b = lines(to);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  a = a.slice(start, a.length - end);
  b = b.slice(start, b.length - end);
  if (a.length * b.length > 4_000_000) return { added: b.length, removed: a.length }; // not worth the wait
  // Longest run of lines both have, in order; the rest was added or removed.
  let row = new Uint32Array(b.length + 1);
  for (const line of a) {
    const next = new Uint32Array(b.length + 1);
    for (let j = 0; j < b.length; j += 1) next[j + 1] = line === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]);
    row = next;
  }
  const same = row[b.length];
  return { added: b.length - same, removed: a.length - same };
}
