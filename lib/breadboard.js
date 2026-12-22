/**
 * Breadboard model: hole positions and which holes are joined inside the board.
 *
 * Connectivity is explicit data, never inferred from how close things look:
 * - each numbered column is two nodes: rows a–e, and rows f–j (the centre channel separates them);
 * - each power rail is one node along its length (or two halves when "split rails" is on, like many
 *   full-size boards that break the rail in the middle).
 *
 * Positions are in pitch units (0.1"). Pin ids: "a12" (row a, column 12) and rails "tp7" / "tn7"
 * (top +/−, 7th hole) and "bp7" / "bn7" (bottom +/−).
 */

const MAIN_ROWS_TOP = ["a", "b", "c", "d", "e"];
const MAIN_ROWS_BOTTOM = ["f", "g", "h", "i", "j"];
const ROW_Y = { a: 5, b: 6, c: 7, d: 8, e: 9, f: 12, g: 13, h: 14, i: 15, j: 16 };
const RAILS = [
  { id: "tp", y: 1, sign: "+", label: "Top + rail" },
  { id: "tn", y: 2, sign: "−", label: "Top − rail" },
  { id: "bp", y: 19, sign: "+", label: "Bottom + rail" },
  { id: "bn", y: 20, sign: "−", label: "Bottom − rail" }
];

export const BREADBOARD_KINDS = {
  "breadboard-full": { columns: 63, railHoles: 50, label: "Full breadboard (830 points)" },
  "breadboard-half": { columns: 30, railHoles: 25, label: "Half breadboard (400 points)" }
};

/** Rail holes come in groups of five with a gap, like a real board. */
function railX(k) {
  return 3 + k + Math.floor(k / 5);
}

/** @param {keyof typeof BREADBOARD_KINDS} kind */
export function breadboardGeometry(kind) {
  const spec = BREADBOARD_KINDS[kind];
  if (!spec) return null;
  const pins = [];
  for (const rail of RAILS) {
    for (let k = 0; k < spec.railHoles; k += 1) {
      pins.push({
        id: `${rail.id}${k + 1}`,
        label: `${rail.label}, hole ${k + 1}`,
        x: railX(k),
        y: rail.y,
        role: "hole",
        rail: rail.id
      });
    }
  }
  for (let c = 1; c <= spec.columns; c += 1) {
    for (const row of [...MAIN_ROWS_TOP, ...MAIN_ROWS_BOTTOM]) {
      pins.push({ id: `${row}${c}`, label: `Row ${row.toUpperCase()}, column ${c}`, x: c + 1, y: ROW_Y[row], role: "hole", column: c, row });
    }
  }
  return {
    pins,
    box: { x: 0, y: 0, w: spec.columns + 3, h: 21 },
    columns: spec.columns,
    railHoles: spec.railHoles,
    rails: RAILS,
    rowY: ROW_Y
  };
}

/**
 * Groups of holes joined inside the board.
 * @param {keyof typeof BREADBOARD_KINDS} kind
 * @param {{ splitRails?: boolean }} [properties]
 * @returns {string[][]}
 */
export function breadboardBuses(kind, properties = {}) {
  const spec = BREADBOARD_KINDS[kind];
  if (!spec) return [];
  const buses = [];
  for (let c = 1; c <= spec.columns; c += 1) {
    buses.push(MAIN_ROWS_TOP.map((r) => `${r}${c}`));
    buses.push(MAIN_ROWS_BOTTOM.map((r) => `${r}${c}`));
  }
  const split = Boolean(properties.splitRails) && spec.railHoles >= 50;
  for (const rail of RAILS) {
    const holes = Array.from({ length: spec.railHoles }, (_, k) => `${rail.id}${k + 1}`);
    if (split) {
      const half = spec.railHoles / 2;
      buses.push(holes.slice(0, half), holes.slice(half));
    } else {
      buses.push(holes);
    }
  }
  return buses;
}

/** Human name for the node a hole belongs to ("column 12, rows a–e"). */
export function breadboardNodeName(pinId) {
  const m = /^([a-j])(\d+)$/.exec(pinId);
  if (m) return `column ${m[2]}, rows ${"abcde".includes(m[1]) ? "a–e" : "f–j"}`;
  const r = /^(tp|tn|bp|bn)(\d+)$/.exec(pinId);
  if (r) return RAILS.find((x) => x.id === r[1])?.label || "rail";
  return pinId;
}
