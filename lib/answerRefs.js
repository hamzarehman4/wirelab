/**
 * What an answer's `inline code` points at in the project: a part ("led1"), a pin ("uno.D9"), a file
 * or a line in it ("sketch.ino:12"). The rest is just code.
 */
import { getComponentDef } from "./components.js";
import { partName, pinName } from "./names.js";

const FILE_RE = /^([\w.-]+\.(?:ino|h|hpp|c|cpp|txt|md))(?::(\d{1,5}))?$/i;

/** @returns {(code: string) => { ref: string, title: string } | null} */
export function refFinder(circuit, fileNames) {
  const types = new Map(circuit.components.map((c) => [c.id, c.type]));
  const files = new Set(fileNames);
  return (code) => {
    const file = code.match(FILE_RE);
    if (file) return files.has(file[1]) ? { ref: code, title: file[2] ? `Show line ${file[2]} of ${file[1]}` : `Show ${file[1]}` } : null;
    const [inst, pin, extra] = code.split(".");
    if (!types.has(inst) || extra !== undefined) return null;
    if (pin === undefined) return { ref: inst, title: `Show ${partName(circuit, inst)} on the bench` };
    return getComponentDef(types.get(inst))?.pinById.has(pin) ? { ref: code, title: `Show ${pinName(circuit, code)} on the bench` } : null;
  };
}

/** "sketch.ino:12" → { file, line }; "uno.D9" → { part, pin }. */
export function readRef(ref) {
  const file = ref.match(FILE_RE);
  if (file) return { file: file[1], line: Number(file[2]) || 1 };
  const [part, pin] = ref.split(".");
  return { part, pin: pin ? ref : null };
}
