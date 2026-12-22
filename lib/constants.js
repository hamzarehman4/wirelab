/**
 * WireLab — shared constants (client + server).
 *
 * Geometry: one "pitch" is 0.1 inch (2.54 mm), the spacing of breadboard holes and pin headers.
 * Component pins sit on whole pitch units, so anything placed on the grid lines up with holes.
 * The canvas draws PITCH world units per pitch.
 */

export const PITCH = 10;

/** Current circuit document version. Bump it and add a step to migrateCircuit() when it changes. */
export const CIRCUIT_SCHEMA_VERSION = 1;

/** Hard limits, enforced on the server on every save (the client keeps to them too). */
export const LAB_LIMITS = {
  projects: 500,
  /** Deleted projects waiting out their 30 days. They still take space, so they have a cap too. */
  trashed: 500,
  nameLength: 80,
  descriptionLength: 500,
  components: 300,
  connections: 1500,
  wirePoints: 40,
  labelLength: 60,
  files: 20,
  fileBytes: 200 * 1024,
  totalFileBytes: 600 * 1024,
  versionsKept: 40,
  /** A version snapshot is saved automatically at most this often while someone edits. */
  autoVersionEveryMs: 10 * 60 * 1000
};

/** Source files a project may hold (Arduino sketches, headers and notes). */
export const FILE_NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}\.(ino|h|hpp|c|cpp|txt|md)$/;

/** Instance ids: "led1", "esp32", "bb1"; pin refs are "<instance>.<pin>". */
export const INSTANCE_ID_RE = /^[a-z][a-z0-9_]{0,39}$/;

export const ROTATIONS = [0, 90, 180, 270];

export const WIRE_COLORS = [
  { id: "red", label: "Red", hex: "#dc2626" },
  { id: "black", label: "Black", hex: "#1f2937" },
  { id: "blue", label: "Blue", hex: "#2563eb" },
  { id: "green", label: "Green", hex: "#16a34a" },
  { id: "yellow", label: "Yellow", hex: "#ca8a04" },
  { id: "orange", label: "Orange", hex: "#ea580c" },
  { id: "purple", label: "Purple", hex: "#7c3aed" },
  { id: "white", label: "White", hex: "#94a3b8" }
];

export const WIRE_COLOR_IDS = WIRE_COLORS.map((c) => c.id);

/** How a wire looks on the bench (drawing only — both conduct the same). "jumper" is the default. */
export const WIRE_STYLES = [
  { id: "jumper", label: "Jumper", hint: "Flexible wire with plugs at both ends" },
  { id: "flat", label: "Solid core", hint: "Cut-to-length wire that lies flat on the breadboard" }
];
export const WIRE_STYLE_IDS = WIRE_STYLES.map((s) => s.id);

/** Boards whose sketches can be compiled and run on screen (Lab board id → compile service board). */
export const LAB_RUN_BOARDS = Object.freeze({ "arduino-uno": "uno", "arduino-nano": "nano" });
