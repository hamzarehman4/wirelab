/**
 * What a student can do to the Wave 1 input parts that aren't sliders (sliders live in
 * lib/sensorControls.js): touch or tilt them, press keypad keys, push a joystick, turn an
 * encoder, press a remote-control button. The value is stored per part in the Run panel's state
 * (sim.parts[id]); the DC estimate (lib/dcModels.js) and the Run devices read it.
 */

export const KEYPAD_KEYS = [
  ["1", "2", "3", "A"],
  ["4", "5", "6", "B"],
  ["7", "8", "9", "C"],
  ["*", "0", "#", "D"]
];

/** Common 17-key remote (NEC, address 0x00): label → command byte (what IRremote prints). */
export const REMOTE_KEYS = [
  ["1", 0x45],
  ["2", 0x46],
  ["3", 0x47],
  ["4", 0x44],
  ["5", 0x40],
  ["6", 0x43],
  ["7", 0x07],
  ["8", 0x15],
  ["9", 0x09],
  ["*", 0x16],
  ["0", 0x19],
  ["#", 0x0d],
  ["▲", 0x18],
  ["◀", 0x08],
  ["OK", 0x1c],
  ["▶", 0x5a],
  ["▼", 0x52]
];

export const PART_CONTROLS = Object.freeze({
  "touch-ttp223": { kind: "toggle", on: "Touching", off: "Not touched", default: false },
  "tilt-switch": { kind: "toggle", on: "Tilted", off: "Upright", default: false },
  "reed-switch": { kind: "toggle", on: "Magnet near", off: "No magnet", default: false },
  "keypad-4x4": { kind: "keypad", default: "" },
  joystick: { kind: "joystick", default: { x: 0.5, y: 0.5, pressed: false } },
  "rotary-encoder": { kind: "encoder", default: { position: 0, pressed: false } },
  "ir-receiver": { kind: "remote", default: { code: null, seq: 0 } }
});

/** A fresh default value (objects are copied so parts never share one). */
export function partControlDefault(type) {
  const spec = PART_CONTROLS[type];
  if (!spec) return undefined;
  const d = spec.default;
  return d && typeof d === "object" ? { ...d } : d;
}

/** The stored value cleaned up against the spec (old or partial values stay valid). */
export function partControlValue(type, stored) {
  const spec = PART_CONTROLS[type];
  if (!spec) return stored;
  const d = partControlDefault(type);
  switch (spec.kind) {
    case "toggle":
      return typeof stored === "boolean" ? stored : d;
    case "keypad":
      return KEYPAD_KEYS.flat().includes(stored) ? stored : "";
    case "joystick": {
      const num = (v, f) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Number(v))) : f);
      return { x: num(stored?.x, 0.5), y: num(stored?.y, 0.5), pressed: Boolean(stored?.pressed) };
    }
    case "encoder":
      return { position: Number.isFinite(Number(stored?.position)) ? Math.round(Number(stored.position)) : 0, pressed: Boolean(stored?.pressed) };
    case "remote":
      return { code: Number.isInteger(stored?.code) ? stored.code : null, seq: Number.isInteger(stored?.seq) ? stored.seq : 0 };
    default:
      return d;
  }
}

/** Keypad key → its row and column pins ("R2", "C3"). */
export function keypadPins(key) {
  for (let r = 0; r < 4; r += 1) {
    const c = KEYPAD_KEYS[r].indexOf(key);
    if (c >= 0) return { row: `R${r + 1}`, col: `C${c + 1}` };
  }
  return null;
}
