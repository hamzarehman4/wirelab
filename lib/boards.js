/**
 * Board profiles — what a microcontroller board can do, separate from how it's drawn.
 *
 * Contract (every profile):
 *   id, name, componentType      the registry part that represents it on the canvas
 *   family                       "esp32" | "avr"
 *   logicVoltage                 volts on a HIGH output / maximum safe input
 *   absoluteMaxInput             volts a GPIO survives (beyond this it can be damaged)
 *   pinCurrentmA                 { recommended, absolute } per GPIO pin
 *   pins                         component pin id → { gpio, caps[], inputOnly?, strapping?, serial?, notes? }
 *   i2c                          default { sda, scl } pin ids (and whether other pins can be used)
 *   build                        { fqbn, platform, uploadMethod } for the compile/upload service (Phase 2)
 *   serial                       { defaultBaud }
 *   status                       "ready" — designable now; upload arrives with the hardware phase
 *
 * Capabilities: digital, pwm, adc (adc1/adc2 on ESP32), dac, touch, i2c, spi, uart.
 */

const esp32Pin = (gpio, caps, extra = {}) => ({ gpio, caps, ...extra });

const ESP32_PINS = {
  VP: esp32Pin(36, ["digital", "adc", "adc1"], { inputOnly: true }),
  VN: esp32Pin(39, ["digital", "adc", "adc1"], { inputOnly: true }),
  D34: esp32Pin(34, ["digital", "adc", "adc1"], { inputOnly: true }),
  D35: esp32Pin(35, ["digital", "adc", "adc1"], { inputOnly: true }),
  D32: esp32Pin(32, ["digital", "pwm", "adc", "adc1", "touch"]),
  D33: esp32Pin(33, ["digital", "pwm", "adc", "adc1", "touch"]),
  D25: esp32Pin(25, ["digital", "pwm", "adc", "adc2", "dac"]),
  D26: esp32Pin(26, ["digital", "pwm", "adc", "adc2", "dac"]),
  D27: esp32Pin(27, ["digital", "pwm", "adc", "adc2", "touch"]),
  D14: esp32Pin(14, ["digital", "pwm", "adc", "adc2", "touch"], { notes: "Outputs a PWM signal briefly at boot." }),
  D12: esp32Pin(12, ["digital", "pwm", "adc", "adc2", "touch"], {
    strapping: "low",
    notes: "Boot fails if this pin is HIGH at power-up (it sets the flash voltage)."
  }),
  D13: esp32Pin(13, ["digital", "pwm", "adc", "adc2", "touch"]),
  D23: esp32Pin(23, ["digital", "pwm", "spi"]),
  D22: esp32Pin(22, ["digital", "pwm", "i2c"]),
  TX0: esp32Pin(1, ["digital", "uart"], { serial: true, notes: "USB serial TX — used for uploads and the Serial Monitor." }),
  RX0: esp32Pin(3, ["digital", "uart"], { serial: true, notes: "USB serial RX — used for uploads and the Serial Monitor." }),
  D21: esp32Pin(21, ["digital", "pwm", "i2c"]),
  D19: esp32Pin(19, ["digital", "pwm", "spi"]),
  D18: esp32Pin(18, ["digital", "pwm", "spi"]),
  D5: esp32Pin(5, ["digital", "pwm", "spi"], { strapping: "high", notes: "Boot strapping pin; outputs PWM briefly at boot." }),
  TX2: esp32Pin(17, ["digital", "pwm", "uart"]),
  RX2: esp32Pin(16, ["digital", "pwm", "uart"]),
  D4: esp32Pin(4, ["digital", "pwm", "adc", "adc2", "touch"]),
  D2: esp32Pin(2, ["digital", "pwm", "adc", "adc2", "touch"], {
    strapping: "low",
    notes: "Onboard blue LED on most DevKits. Must be LOW or floating to enter upload mode."
  }),
  D15: esp32Pin(15, ["digital", "pwm", "adc", "adc2", "touch"], { strapping: "high", notes: "Boot strapping pin; outputs PWM briefly at boot." })
};

const avrPin = (gpio, caps, extra = {}) => ({ gpio, caps, ...extra });
const PWM_AVR = [3, 5, 6, 9, 10, 11];

function avrDigital(n) {
  const caps = ["digital"];
  if (PWM_AVR.includes(n)) caps.push("pwm");
  if (n === 2 || n === 3) caps.push("interrupt");
  if (n >= 10 && n <= 13) caps.push("spi");
  const extra = {};
  if (n === 0 || n === 1) {
    caps.push("uart");
    extra.serial = true;
    extra.notes = "USB serial line — keep it free while uploading or using the Serial Monitor.";
  }
  if (n === 13) extra.notes = "Onboard LED (LED_BUILTIN).";
  return avrPin(n, caps, extra);
}

function avrAnalog(i, { inputOnly = false } = {}) {
  const caps = inputOnly ? ["adc"] : ["digital", "adc"];
  if (i === 4 || i === 5) caps.push("i2c");
  return avrPin(14 + i, caps, inputOnly ? { inputOnly: true, analogOnly: true } : {});
}

const UNO_PINS = {
  ...Object.fromEntries(Array.from({ length: 14 }, (_, n) => [`D${n}`, avrDigital(n)])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`A${i}`, avrAnalog(i)])),
  SDA: { ...avrAnalog(4), alias: "A4" },
  SCL: { ...avrAnalog(5), alias: "A5" }
};

const NANO_PINS = {
  ...Object.fromEntries(Array.from({ length: 14 }, (_, n) => [`D${n}`, avrDigital(n)])),
  ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`A${i}`, avrAnalog(i)])),
  A6: avrAnalog(6, { inputOnly: true }),
  A7: avrAnalog(7, { inputOnly: true })
};

export const BOARD_PROFILES = {
  "esp32-devkit": {
    id: "esp32-devkit",
    name: "ESP32 DevKit V1",
    componentType: "esp32-devkit",
    family: "esp32",
    logicVoltage: 3.3,
    absoluteMaxInput: 3.6,
    pinCurrentmA: { recommended: 20, absolute: 40 },
    pins: ESP32_PINS,
    i2c: { sda: "D21", scl: "D22", remappable: true },
    ledPin: { pin: "D2", code: "2" },
    build: { fqbn: "esp32:esp32:esp32", platform: "esp32:esp32", uploadMethod: "esptool" },
    serial: { defaultBaud: 115200 },
    status: "ready"
  },
  "arduino-uno": {
    id: "arduino-uno",
    name: "Arduino Uno R3",
    componentType: "arduino-uno",
    family: "avr",
    logicVoltage: 5,
    absoluteMaxInput: 5.5,
    pinCurrentmA: { recommended: 20, absolute: 40 },
    pins: UNO_PINS,
    i2c: { sda: "A4", scl: "A5", remappable: false },
    ledPin: { pin: "D13", code: "LED_BUILTIN" },
    build: { fqbn: "arduino:avr:uno", platform: "arduino:avr", uploadMethod: "avrdude" },
    serial: { defaultBaud: 9600 },
    status: "ready"
  },
  "arduino-nano": {
    id: "arduino-nano",
    name: "Arduino Nano",
    componentType: "arduino-nano",
    family: "avr",
    logicVoltage: 5,
    absoluteMaxInput: 5.5,
    pinCurrentmA: { recommended: 20, absolute: 40 },
    pins: NANO_PINS,
    i2c: { sda: "A4", scl: "A5", remappable: false },
    ledPin: { pin: "D13", code: "LED_BUILTIN" },
    build: { fqbn: "arduino:avr:nano", platform: "arduino:avr", uploadMethod: "avrdude" },
    serial: { defaultBaud: 9600 },
    status: "ready"
  }
};

export const BOARD_IDS = Object.keys(BOARD_PROFILES);
export const DEFAULT_BOARD_ID = "arduino-uno";

/**
 * Boards on hold in this version (Arduino first). They can't be picked for new projects or added
 * from the library, but projects that already use them still open, so nothing is lost.
 */
export const PAUSED_BOARD_IDS = new Set(["esp32-devkit"]);
export const isPausedBoard = (id) => PAUSED_BOARD_IDS.has(id);
/** Boards students can pick now. */
export const LAB_BOARDS = Object.values(BOARD_PROFILES).filter((b) => !PAUSED_BOARD_IDS.has(b.id));

/** @param {string} id */
export function getBoardProfile(id) {
  return BOARD_PROFILES[id] || null;
}

/** Board profile for a component type (null for parts that aren't microcontroller boards). */
export function boardForComponentType(type) {
  return Object.values(BOARD_PROFILES).find((b) => b.componentType === type) || null;
}

/** The name code uses for a pin: ESP32 "13" (GPIO number), AVR "13" / "A0". */
export function codePinName(board, pinId) {
  const p = board?.pins?.[pinId];
  if (!p) return null;
  if (board.family === "esp32") return String(p.gpio);
  if (p.alias) return p.alias;
  if (/^A\d$/.test(pinId)) return pinId;
  return String(p.gpio);
}
