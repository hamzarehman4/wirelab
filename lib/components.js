/**
 * WireLab — component registry.
 *
 * Every part is described as data: pins (position + electrical role), properties, supply range,
 * documentation and how it is drawn. The circuit editor, validation and the AI assistant all read
 * this registry, so a new part is added here without touching the editor.
 *
 * Positions are pitch units (0.1"). Pin roles:
 *   gpio        microcontroller I/O (capabilities live in the board profile, lib/boards.js)
 *   power-out   a supply source (`voltage`, or `regulated` for a regulator output)
 *   ground      0 V reference
 *   power-in    a module's supply input (range in `power`)
 *   signal-in   input the microcontroller drives (servo signal, relay IN, TRIG…)
 *   signal-out  output the module drives; `level` is "vcc" (follows its supply) or a fixed voltage
 *   analog-out  analog voltage output
 *   i2c-sda / i2c-scl  I²C lines; `level` "vcc" when the module pulls them up to its own supply
 *   passive     two-terminal parts and terminals with no fixed direction (`polarity` when it matters)
 *   load        relay contacts (switched circuit, electrically separate from the logic side)
 *   control     reset / enable pins
 *   nc          not connected inside
 *   hole        breadboard hole
 *
 * Simulation: parts with a model in lib/dc.js have `simulation.status` "dc-estimate" — Simulate
 * mode estimates their steady DC voltages and currents. That is not a run of the code and not a
 * measurement; nothing here claims more. Breadboards stay "none" (they're only wiring).
 */

import { BREADBOARD_KINDS, breadboardBuses, breadboardGeometry } from "./breadboard.js";
import { WAVE1_DEFS } from "./parts/wave1.js";

export const COMPONENT_CATEGORIES = [
  { id: "microcontrollers", label: "Microcontrollers" },
  { id: "basic", label: "Basic electronics" },
  { id: "sensors", label: "Sensors" },
  { id: "outputs", label: "Output devices" },
  { id: "power", label: "Power" },
  { id: "prototyping", label: "Prototyping" }
];

const NO_SIM = { status: "none", note: "Visual design and wiring checks only — no simulation model yet." };
const DC_SIM = { status: "dc-estimate", note: "Simulate mode estimates its steady DC voltages and currents from a simple model. Not a measurement." };
const DC_SIM_MODULE = {
  status: "dc-estimate",
  note: "Simulate mode treats it as a fixed supply load (plus its pull-ups and output level). The chip inside isn't simulated."
};
const MODULE_TYPES = new Set(["hc-sr04", "dht22", "bmp280", "pir", "ir-sensor", "lm35", "servo", "oled", "lcd", "led-strip"]);

/** A straight header: pins left→right (dir "x") or top→bottom (dir "y"). */
function header(specs, x0, y0, dir = "x") {
  return specs.map((s, i) => ({
    ...s,
    x: dir === "x" ? x0 + i : x0,
    y: dir === "y" ? y0 + i : y0
  }));
}

const ESP32_LEFT = [
  { id: "EN", label: "EN (reset)", role: "control" },
  { id: "VP", label: "VP · GPIO36", role: "gpio" },
  { id: "VN", label: "VN · GPIO39", role: "gpio" },
  { id: "D34", label: "D34 · GPIO34", role: "gpio" },
  { id: "D35", label: "D35 · GPIO35", role: "gpio" },
  { id: "D32", label: "D32 · GPIO32", role: "gpio" },
  { id: "D33", label: "D33 · GPIO33", role: "gpio" },
  { id: "D25", label: "D25 · GPIO25", role: "gpio" },
  { id: "D26", label: "D26 · GPIO26", role: "gpio" },
  { id: "D27", label: "D27 · GPIO27", role: "gpio" },
  { id: "D14", label: "D14 · GPIO14", role: "gpio" },
  { id: "D12", label: "D12 · GPIO12", role: "gpio" },
  { id: "D13", label: "D13 · GPIO13", role: "gpio" },
  { id: "GND_L", label: "GND", role: "ground" },
  { id: "VIN", label: "VIN (5 V from USB)", role: "power-out", voltage: 5, maxCurrentmA: 500 }
];
const ESP32_RIGHT = [
  { id: "D23", label: "D23 · GPIO23", role: "gpio" },
  { id: "D22", label: "D22 · GPIO22 (SCL)", role: "gpio" },
  { id: "TX0", label: "TX0 · GPIO1", role: "gpio" },
  { id: "RX0", label: "RX0 · GPIO3", role: "gpio" },
  { id: "D21", label: "D21 · GPIO21 (SDA)", role: "gpio" },
  { id: "D19", label: "D19 · GPIO19", role: "gpio" },
  { id: "D18", label: "D18 · GPIO18", role: "gpio" },
  { id: "D5", label: "D5 · GPIO5", role: "gpio" },
  { id: "TX2", label: "TX2 · GPIO17", role: "gpio" },
  { id: "RX2", label: "RX2 · GPIO16", role: "gpio" },
  { id: "D4", label: "D4 · GPIO4", role: "gpio" },
  { id: "D2", label: "D2 · GPIO2 (LED)", role: "gpio" },
  { id: "D15", label: "D15 · GPIO15", role: "gpio" },
  { id: "GND_R", label: "GND", role: "ground" },
  { id: "3V3", label: "3V3 (3.3 V out)", role: "power-out", voltage: 3.3, maxCurrentmA: 500 }
];

/*
 * Arduino Uno R3 headers, from the A000066 datasheet (board outline & mounting holes, and the
 * pinout figure). Positions there are in mils with the origin at the board's lower-left corner
 * (USB and power jack on the left). Here local x = X / 100 and y = 20 − Y / 100, so the digital
 * header is the row y = 0 and the power/analog headers the row y = 19 (1.9″ apart, as on the board).
 * The digital header is split with the R3's 160 mil step between D8 and D7, which is why the Uno's
 * pins are off the 0.1″ grid — and why it can't (and in reality doesn't) plug into a breadboard.
 */
const UNO_TOP = [
  { id: "SCL", label: "SCL (same as A5)", role: "gpio" },
  { id: "SDA", label: "SDA (same as A4)", role: "gpio" },
  { id: "AREF", label: "AREF", role: "control" },
  { id: "GND_T", label: "GND", role: "ground" },
  { id: "D13", label: "D13 (LED)", role: "gpio" },
  { id: "D12", label: "D12", role: "gpio" },
  { id: "D11", label: "D11 ~", role: "gpio" },
  { id: "D10", label: "D10 ~", role: "gpio" },
  { id: "D9", label: "D9 ~", role: "gpio" },
  { id: "D8", label: "D8", role: "gpio" }
];
const UNO_TOP2 = [
  { id: "D7", label: "D7", role: "gpio" },
  { id: "D6", label: "D6 ~", role: "gpio" },
  { id: "D5", label: "D5 ~", role: "gpio" },
  { id: "D4", label: "D4", role: "gpio" },
  { id: "D3", label: "D3 ~", role: "gpio" },
  { id: "D2", label: "D2", role: "gpio" },
  { id: "D1", label: "D1 · TX", role: "gpio" },
  { id: "D0", label: "D0 · RX", role: "gpio" }
];
const UNO_POWER = [
  { id: "NC", label: "NC (not connected)", role: "nc" },
  { id: "IOREF", label: "IOREF", role: "nc" },
  { id: "RESET", label: "RESET", role: "control" },
  { id: "3V3", label: "3.3V (50 mA max)", role: "power-out", voltage: 3.3, maxCurrentmA: 50 },
  { id: "5V", label: "5V", role: "power-out", voltage: 5, maxCurrentmA: 400 },
  { id: "GND1", label: "GND", role: "ground" },
  { id: "GND2", label: "GND", role: "ground" },
  { id: "VIN", label: "VIN (7–12 V in)", role: "power-in", range: { min: 7, max: 12 } }
];
const UNO_ANALOG = ["A0", "A1", "A2", "A3", "A4", "A5"].map((id) => ({
  id,
  label: id === "A4" ? "A4 (SDA)" : id === "A5" ? "A5 (SCL)" : id,
  role: "gpio"
}));

const NANO_LEFT = [
  { id: "D13", label: "D13 (LED)", role: "gpio" },
  { id: "3V3", label: "3V3 (50 mA max)", role: "power-out", voltage: 3.3, maxCurrentmA: 50 },
  { id: "REF", label: "AREF", role: "control" },
  ...["A0", "A1", "A2", "A3", "A4", "A5", "A6", "A7"].map((id) => ({
    id,
    label: id === "A4" ? "A4 (SDA)" : id === "A5" ? "A5 (SCL)" : id === "A6" || id === "A7" ? `${id} (analog in only)` : id,
    role: "gpio"
  })),
  { id: "5V", label: "5V", role: "power-out", voltage: 5, maxCurrentmA: 400 },
  { id: "RST_L", label: "RST", role: "control" },
  { id: "GND_L", label: "GND", role: "ground" },
  { id: "VIN", label: "VIN (7–12 V in)", role: "power-in", range: { min: 7, max: 12 } }
];
const NANO_RIGHT = [
  ...["D12", "D11", "D10", "D9", "D8", "D7", "D6", "D5", "D4", "D3", "D2"].map((id) => ({
    id,
    label: ["D11", "D10", "D9", "D6", "D5", "D3"].includes(id) ? `${id} ~` : id,
    role: "gpio"
  })),
  { id: "GND_R", label: "GND", role: "ground" },
  { id: "RST_R", label: "RST", role: "control" },
  { id: "D0", label: "RX0 · D0", role: "gpio" },
  { id: "D1", label: "TX1 · D1", role: "gpio" }
];

const MM = 1 / 2.54; // millimetres → pitch units

/*
 * Physical description used by the 3D bench, the 2D drawing and the checks (all in pitch units):
 *   box      the board outline's bounding box (the PCB itself, measured — not padding)
 *   outline  polygon for boards that aren't a plain rectangle
 *   holes    mounting holes { x, y, d }
 *   pivot    rotation centre. Kept at its original value when an outline is corrected, so saved
 *            projects with rotated parts don't shift (rotation turns about a whole-pitch pivot).
 *   mount    false for parts that can't plug into a breadboard (the Uno's headers are female)
 *   covers   the board's PCB sits over the breadboard and hides the holes underneath it
 *   ref      where the dimensions come from
 */

/** @type {Record<string, any>} */
const DEFS = {
  /* ───────────── Microcontrollers ───────────── */
  "esp32-devkit": {
    name: "ESP32 DevKit V1 (30-pin)",
    idPrefix: "esp32",
    category: "microcontrollers",
    board: "esp32-devkit",
    description: "ESP32-WROOM-32 board with Wi‑Fi and Bluetooth. 3.3 V logic — its pins are not 5 V tolerant.",
    // 28.2 × 51.8 mm; pin rows 1.0″ (25.4 mm) apart; first pin ≈ 6.4 mm from the antenna end.
    box: { x: -(28.2 * MM - 10) / 2, y: -6.4 * MM, w: 28.2 * MM, h: 51.8 * MM },
    pivot: { x: 5, y: 8 },
    covers: true,
    ref: {
      source: "Measured DOIT ESP32 DevKit V1 (30-pin, micro-USB): 28.2 × 51.8 mm, rows 25.4 mm apart (Fritzing forum measurements; DeepBlueMbedded pinout guide).",
      url: "https://forum.fritzing.org/t/doit-esp32-devkit-v1/6158",
      note: "Newer USB-C 30-pin clones are 0.9″ (22.9 mm) between rows — a different board."
    },
    pins: [...header(ESP32_LEFT, 0, 0, "y"), ...header(ESP32_RIGHT, 10, 0, "y")],
    buses: [["GND_L", "GND_R"]],
    docs: {
      summary: "Dual-core 240 MHz microcontroller with Wi‑Fi. Powered over USB; 3V3 and VIN pins can feed small parts.",
      notes: [
        "GPIO 34, 35, 36 (VP) and 39 (VN) are input only.",
        "GPIO 0, 2, 5, 12 and 15 decide how the chip boots — keep pull-ups and pull-downs off them, especially GPIO12.",
        "ADC2 pins (GPIO 0, 2, 4, 12–15, 25–27) can't read analog while Wi‑Fi is on — use GPIO 32–39 for sensors.",
        "Never connect a 5 V signal straight to a GPIO: the absolute maximum is 3.6 V.",
        "It's wide: on one standard breadboard it covers every hole on one side, leaving one free row on the other. Many people use two breadboards side by side."
      ],
      url: "https://docs.espressif.com/projects/esp-idf/en/latest/esp32/hw-reference/esp32/get-started-devkitc.html"
    },
    art: { kind: "board", pcb: "#1e3a5f", label: "ESP32 DevKit", chip: { x: 1.5, y: -2.4, w: 7, h: 8, label: "ESP32-WROOM-32" }, usb: "bottom" }
  },
  "arduino-uno": {
    name: "Arduino Uno R3",
    idPrefix: "uno",
    category: "microcontrollers",
    board: "arduino-uno",
    description: "ATmega328P board, 5 V logic, 14 digital and 6 analog pins.",
    // 68.58 × 53.34 mm (2.7″ × 2.1″) with the R3's notched right edge; positions from the A000066 drawing.
    box: { x: 0, y: -1, w: 27, h: 21 },
    outline: [
      [0, -1],
      [25.4, -1],
      [26, -0.4],
      [26, 4.1],
      [27, 5.1],
      [27, 18],
      [26, 19],
      [26, 20],
      [0, 20]
    ],
    holes: [
      { x: 6, y: 0, d: 3.2 * MM },
      { x: 5.5, y: 19, d: 3.2 * MM },
      { x: 26, y: 6, d: 3.2 * MM },
      { x: 26, y: 17, d: 3.2 * MM }
    ],
    pivot: { x: 15, y: 11 },
    mount: false,
    ref: {
      source: "Arduino UNO R3 datasheet (A000066): board outline & mounting holes drawing, and pinout figure.",
      url: "https://docs.arduino.cc/resources/datasheets/A000066-datasheet.pdf",
      note: "Headers: digital row 0.1″ from the top edge, power/analog row 0.1″ from the bottom edge; 160 mil step between D8 and D7."
    },
    pins: [
      ...header(UNO_TOP, 7.4, 0),
      ...header(UNO_TOP2, 18, 0),
      ...header(UNO_POWER, 11, 19),
      ...header(UNO_ANALOG, 20, 19)
    ],
    buses: [["GND_T", "GND1", "GND2"], ["SDA", "A4"], ["SCL", "A5"]],
    docs: {
      summary: "The classic learning board. Runs at 5 V; each pin can safely give about 20 mA.",
      notes: [
        "PWM (analogWrite) works on pins 3, 5, 6, 9, 10 and 11.",
        "D0 and D1 are the USB serial line — leave them free while uploading or using the Serial Monitor.",
        "The 3.3V pin gives only about 50 mA.",
        "Its headers are female sockets, so it doesn't plug into a breadboard: run jumper wires from its pins."
      ],
      url: "https://docs.arduino.cc/hardware/uno-rev3/"
    },
    art: { kind: "board", pcb: "#0f6e7a", label: "Arduino Uno R3", chip: { x: 11.3, y: 12.24, w: 14, h: 2.6, label: "ATmega328P" }, usb: "left" }
  },
  "arduino-nano": {
    name: "Arduino Nano",
    idPrefix: "nano",
    category: "microcontrollers",
    board: "arduino-nano",
    description: "Small breadboard-friendly ATmega328P board, 5 V logic.",
    // 43.2 × 18 mm; rows 15.24 mm (0.6″) apart; Ø1.8 mm holes at the ends of both pin rows, 40.64 mm apart.
    box: { x: -(18 * MM - 6) / 2, y: -1 - 1.28 * MM, w: 18 * MM, h: 43.2 * MM },
    holes: [
      { x: 0, y: -1, d: 1.8 * MM },
      { x: 6, y: -1, d: 1.8 * MM },
      { x: 0, y: 15, d: 1.8 * MM },
      { x: 6, y: 15, d: 1.8 * MM }
    ],
    pivot: { x: 3, y: 6 },
    covers: true,
    ref: {
      source: "Arduino Nano datasheet (A000005): mechanical drawing (43.2 × 18 mm, 15.24 mm rows, Ø1.8 mm holes 40.64 mm apart) and pinout.",
      url: "https://docs.arduino.cc/resources/datasheets/A000005-datasheet.pdf"
    },
    pins: [...header(NANO_LEFT, 0, 0, "y"), ...header(NANO_RIGHT, 6, 0, "y")],
    buses: [["GND_L", "GND_R"], ["RST_L", "RST_R"]],
    docs: {
      summary: "Same chip as the Uno in a 30-pin package that plugs across a breadboard's centre channel.",
      notes: ["A6 and A7 are analog input only.", "D0 and D1 are the USB serial line.", "PWM on D3, D5, D6, D9, D10, D11.", "Across the channel it leaves two or three free holes on each side for wiring."],
      url: "https://docs.arduino.cc/hardware/nano/"
    },
    art: { kind: "board", pcb: "#0f6e7a", label: "Nano", chip: { x: 1.5, y: 5, w: 3, h: 3, label: "328P" }, usb: "top" }
  },

  /* ───────────── Basic electronics ───────────── */
  led: {
    name: "LED (5 mm)",
    idPrefix: "led",
    category: "basic",
    description: "Light-emitting diode. Always needs a series resistor.",
    box: { x: -0.7, y: -0.6, w: 2.4, h: 4 },
    pins: [
      { id: "cathode", label: "Cathode (−, short leg)", x: 0, y: 3, role: "passive", polarity: "-" },
      { id: "anode", label: "Anode (+, long leg)", x: 1, y: 3, role: "passive", polarity: "+" }
    ],
    properties: [{ key: "color", label: "Colour", kind: "select", options: ["red", "green", "yellow", "blue", "white"], default: "red" }],
    electrical: { maxCurrentmA: 20, forwardVoltage: { red: 2.0, green: 2.1, yellow: 2.1, blue: 3.1, white: 3.1 } },
    docs: {
      summary: "Current flows from the long leg (anode) to the short leg (cathode). Limit it to about 10–20 mA with a resistor.",
      notes: ["Resistor = (supply − LED voltage) ÷ current. For a red LED on 3.3 V at 10 mA: (3.3 − 2.0) ÷ 0.010 ≈ 130 Ω → use 150 Ω or 220 Ω."]
    },
    art: { kind: "led" }
  },
  "rgb-led": {
    name: "RGB LED (common cathode)",
    idPrefix: "rgb",
    category: "basic",
    description: "Three LEDs in one package sharing a cathode. Each colour needs its own resistor.",
    box: { x: -0.7, y: -0.6, w: 4.4, h: 4.6 },
    pins: [
      { id: "red", label: "Red anode", x: 0, y: 3, role: "passive", polarity: "+", channel: "red" },
      { id: "cathode", label: "Common cathode (−, longest leg)", x: 1, y: 3, role: "passive", polarity: "-" },
      { id: "green", label: "Green anode", x: 2, y: 3, role: "passive", polarity: "+", channel: "green" },
      { id: "blue", label: "Blue anode", x: 3, y: 3, role: "passive", polarity: "+", channel: "blue" }
    ],
    electrical: { maxCurrentmA: 20, forwardVoltage: { red: 2.0, green: 3.0, blue: 3.1 } },
    docs: { summary: "Mix colours with PWM on the three anodes. Connect the common cathode to GND." },
    art: { kind: "rgb-led" }
  },
  resistor: {
    name: "Resistor",
    idPrefix: "r",
    category: "basic",
    description: "Limits current. Value in ohms.",
    box: { x: -0.4, y: -0.7, w: 4.8, h: 1.4 },
    pins: [
      { id: "1", label: "Lead 1", x: 0, y: 0, role: "passive" },
      { id: "2", label: "Lead 2", x: 4, y: 0, role: "passive" }
    ],
    properties: [
      {
        key: "resistance",
        label: "Resistance (Ω)",
        kind: "number",
        min: 1,
        max: 10000000,
        default: 220,
        presets: [100, 150, 220, 330, 470, 1000, 2200, 4700, 10000, 100000]
      }
    ],
    docs: { summary: "Resistors have no direction. Common values: 220 Ω for LEDs, 10 kΩ for pull-up / pull-down." },
    art: { kind: "resistor" }
  },
  capacitor: {
    name: "Ceramic capacitor",
    idPrefix: "c",
    category: "basic",
    description: "Small non-polarised capacitor, e.g. 100 nF decoupling.",
    box: { x: -0.6, y: -0.6, w: 2.2, h: 3.2 },
    pins: [
      { id: "1", label: "Lead 1", x: 0, y: 2, role: "passive" },
      { id: "2", label: "Lead 2", x: 1, y: 2, role: "passive" }
    ],
    properties: [
      { key: "capacitance", label: "Capacitance (µF)", kind: "number", min: 0.000001, max: 100, default: 0.1, presets: [0.01, 0.1, 1] },
      { key: "ratedVoltage", label: "Voltage rating (V)", kind: "number", min: 1, max: 1000, default: 50 }
    ],
    docs: { summary: "Place 100 nF close to a chip's power pins to steady its supply." },
    art: { kind: "capacitor" }
  },
  "capacitor-electrolytic": {
    name: "Electrolytic capacitor",
    idPrefix: "ce",
    category: "basic",
    description: "Polarised capacitor for larger values. The stripe marks the − leg.",
    box: { x: -0.7, y: -1.4, w: 2.4, h: 4.1 },
    pins: [
      { id: "minus", label: "− (stripe side)", x: 0, y: 2, role: "passive", polarity: "-" },
      { id: "plus", label: "+ (long leg)", x: 1, y: 2, role: "passive", polarity: "+" }
    ],
    properties: [
      { key: "capacitance", label: "Capacitance (µF)", kind: "number", min: 0.1, max: 100000, default: 100, presets: [10, 47, 100, 470, 1000] },
      { key: "ratedVoltage", label: "Voltage rating (V)", kind: "number", min: 1, max: 1000, default: 16 }
    ],
    docs: { summary: "Fitted backwards or above its voltage rating it can bulge or burst. + goes to the higher voltage." },
    art: { kind: "capacitor-e" }
  },
  diode: {
    name: "Diode (1N4007)",
    idPrefix: "d",
    category: "basic",
    description: "Lets current flow one way. The band marks the cathode.",
    box: { x: -0.4, y: -0.7, w: 4.8, h: 1.4 },
    pins: [
      { id: "anode", label: "Anode", x: 0, y: 0, role: "passive", polarity: "+" },
      { id: "cathode", label: "Cathode (band)", x: 4, y: 0, role: "passive", polarity: "-" }
    ],
    docs: { summary: "Use one across a motor or relay coil (band to +) to absorb the voltage spike when it switches off." },
    art: { kind: "diode" }
  },
  "npn-transistor": {
    name: "NPN transistor (PN2222A)",
    idPrefix: "q",
    category: "basic",
    description: "Switches a bigger current (motor, LED strip) from a GPIO pin. Pins E-B-C, flat side facing you.",
    box: { x: -0.6, y: -1.4, w: 3.2, h: 3.9 },
    pins: [
      { id: "e", label: "Emitter (E)", x: 0, y: 2, role: "passive" },
      { id: "b", label: "Base (B)", x: 1, y: 2, role: "passive" },
      { id: "c", label: "Collector (C)", x: 2, y: 2, role: "passive" }
    ],
    electrical: { maxCurrentmA: 600 },
    docs: {
      summary: "Emitter to GND, load between + supply and collector, GPIO → 1 kΩ → base.",
      notes: ["Pin order differs between models (BC547 is C-B-E). This part is PN2222A / 2N2222 in TO-92: E-B-C."]
    },
    art: { kind: "transistor" }
  },
  "push-button": {
    name: "Push button (tactile)",
    idPrefix: "btn",
    category: "basic",
    description: "Momentary switch. Legs on the same side are always joined; pressing joins the two sides.",
    box: { x: -0.5, y: -0.5, w: 3, h: 4 },
    pins: [
      { id: "1a", label: "Side 1", x: 0, y: 0, role: "passive", side: 1 },
      { id: "1b", label: "Side 1", x: 0, y: 3, role: "passive", side: 1 },
      { id: "2a", label: "Side 2", x: 2, y: 0, role: "passive", side: 2 },
      { id: "2b", label: "Side 2", x: 2, y: 3, role: "passive", side: 2 }
    ],
    buses: [["1a", "1b"], ["2a", "2b"]],
    switch: { sides: [["1a", "1b"], ["2a", "2b"]] },
    docs: {
      summary: "Wire one side to a GPIO and the other to GND, then use pinMode(pin, INPUT_PULLUP): pressed reads LOW.",
      notes: ["Placed across the breadboard channel, each side joins the column above and below."]
    },
    art: { kind: "button" }
  },
  "slide-switch": {
    name: "Slide switch (SPDT)",
    idPrefix: "sw",
    category: "basic",
    description: "Joins the middle pin to one end or the other.",
    box: { x: -0.7, y: -1.5, w: 3.4, h: 2.4 },
    pins: [
      { id: "1", label: "End 1", x: 0, y: 0, role: "passive" },
      { id: "common", label: "Common (middle)", x: 1, y: 0, role: "passive" },
      { id: "2", label: "End 2", x: 2, y: 0, role: "passive" }
    ],
    switch: { sides: [["1"], ["common"], ["2"]] },
    docs: { summary: "Common to a GPIO, one end to GND: pinMode INPUT_PULLUP reads LOW in that position." },
    art: { kind: "switch" }
  },
  potentiometer: {
    name: "Potentiometer",
    idPrefix: "pot",
    category: "basic",
    description: "Variable resistor; the wiper gives a voltage between the two ends.",
    box: { x: -0.8, y: -2.6, w: 3.6, h: 3.4 },
    pins: [
      { id: "1", label: "End 1 (to GND)", x: 0, y: 0, role: "passive" },
      { id: "wiper", label: "Wiper (to analog pin)", x: 1, y: 0, role: "passive", analogSource: true },
      { id: "3", label: "End 3 (to 3.3 V / 5 V)", x: 2, y: 0, role: "passive" }
    ],
    properties: [{ key: "resistance", label: "Value (Ω)", kind: "number", min: 100, max: 1000000, default: 10000, presets: [1000, 10000, 100000] }],
    docs: { summary: "Ends to GND and the board's supply, wiper to an analog pin. On ESP32 use 3.3 V, not 5 V." },
    art: { kind: "pot" }
  },
  buzzer: {
    name: "Buzzer",
    idPrefix: "bz",
    category: "outputs",
    description: "Active buzzers beep on a HIGH pin; passive ones need tone().",
    box: { x: -1.5, y: -3.6, w: 6, h: 4.4 },
    pins: [
      { id: "plus", label: "+ (long leg)", x: 0, y: 0, role: "signal-in", polarity: "+" },
      { id: "minus", label: "−", x: 3, y: 0, role: "passive", polarity: "-" }
    ],
    properties: [{ key: "kind", label: "Type", kind: "select", options: ["active", "passive"], default: "active" }],
    electrical: { currentmA: 25 },
    docs: { summary: "+ to a GPIO, − to GND. Small buzzers draw about 25–30 mA — fine for one pin; louder ones need a transistor." },
    art: { kind: "buzzer" }
  },

  /* ───────────── Sensors ───────────── */
  "hc-sr04": {
    name: "Ultrasonic sensor HC-SR04",
    idPrefix: "sonar",
    category: "sensors",
    description: "Measures distance 2–400 cm with sound pulses. 5 V part.",
    box: { x: 0, y: -0.5, w: 18, h: 9 },
    pins: header(
      [
        { id: "VCC", label: "VCC (5 V)", role: "power-in" },
        { id: "TRIG", label: "Trig", role: "signal-in" },
        { id: "ECHO", label: "Echo (5 V output)", role: "signal-out", level: "vcc" },
        { id: "GND", label: "GND", role: "ground" }
      ],
      7,
      8
    ),
    power: { min: 4.5, max: 5.5, typical: 5, currentmA: 15 },
    docs: {
      summary: "Send a 10 µs pulse on TRIG; ECHO stays HIGH for the round-trip time. Distance (cm) = time (µs) ÷ 58.",
      notes: ["Powered from 5 V, ECHO outputs 5 V. On an ESP32 put a divider on ECHO (1 kΩ from ECHO, 2 kΩ to GND) or use a level shifter."]
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "HC-SR04", features: [{ shape: "circle", x: 4, y: 3.5, r: 3.2, fill: "#cbd5e1" }, { shape: "circle", x: 14, y: 3.5, r: 3.2, fill: "#cbd5e1" }] }
  },
  dht22: {
    name: "Temperature & humidity DHT22",
    idPrefix: "dht",
    category: "sensors",
    description: "Digital temperature and humidity module (AM2302), 3-pin.",
    box: { x: 0, y: -0.5, w: 7, h: 11 },
    pins: header(
      [
        { id: "VCC", label: "+ VCC", role: "power-in" },
        { id: "DATA", label: "Data (out)", role: "signal-out", level: "vcc" },
        { id: "GND", label: "− GND", role: "ground" }
      ],
      2,
      10
    ),
    power: { min: 3.3, max: 6, typical: 3.3, currentmA: 2 },
    docs: {
      summary: "One-wire style data line; read it with the DHT sensor library at most every 2 seconds.",
      notes: ["The module pulls DATA up to its own supply: on an ESP32 power it from 3.3 V."]
    },
    art: { kind: "module", pcb: "#f8fafc", stroke: "#94a3b8", label: "DHT22", dark: true, features: [{ shape: "grille", x: 1, y: 0.5, w: 5, h: 7 }] }
  },
  ldr: {
    name: "Light sensor (LDR)",
    idPrefix: "ldr",
    category: "sensors",
    description: "Resistance falls as light rises. Needs a fixed resistor to make a voltage divider.",
    box: { x: -0.6, y: -1.8, w: 3.2, h: 3.2 },
    pins: [
      { id: "1", label: "Lead 1", x: 0, y: 0, role: "passive" },
      { id: "2", label: "Lead 2", x: 2, y: 0, role: "passive" }
    ],
    docs: { summary: "Supply → LDR → analog pin → 10 kΩ → GND. More light = higher reading." },
    art: { kind: "ldr" }
  },
  bmp280: {
    name: "Pressure sensor BMP280 (I²C)",
    idPrefix: "bmp",
    category: "sensors",
    description: "Barometric pressure and temperature. Most blue GY-BMP280 boards are 3.3 V only.",
    box: { x: -0.5, y: -0.5, w: 7, h: 6.5 },
    pins: header(
      [
        { id: "VCC", label: "VCC (3.3 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "SCL", label: "SCL", role: "i2c-scl", level: "vcc" },
        { id: "SDA", label: "SDA", role: "i2c-sda", level: "vcc" },
        { id: "CSB", label: "CSB (leave open for I²C)", role: "nc" },
        { id: "SDO", label: "SDO (address select)", role: "nc" }
      ],
      0,
      5
    ),
    power: { min: 1.8, max: 3.6, typical: 3.3, currentmA: 1 },
    i2cAddress: "0x76 or 0x77",
    docs: { summary: "I²C address 0x76 (SDO to GND) or 0x77. Do not feed this board 5 V unless it has a regulator." },
    art: { kind: "module", pcb: "#7c3aed", label: "BMP280", features: [{ shape: "rect", x: 2.4, y: 1, w: 1.6, h: 1.6, fill: "#cbd5e1" }] }
  },
  pir: {
    name: "Motion sensor PIR (HC-SR501)",
    idPrefix: "pir",
    category: "sensors",
    description: "Detects moving people. Output is 3.3 V HIGH, so it's safe on ESP32.",
    box: { x: -2.5, y: -6.5, w: 9, h: 9 },
    pins: header(
      [
        { id: "VCC", label: "VCC (5–20 V)", role: "power-in" },
        { id: "OUT", label: "OUT (3.3 V)", role: "signal-out", level: 3.3 },
        { id: "GND", label: "GND", role: "ground" }
      ],
      1,
      2
    ),
    power: { min: 4.5, max: 20, typical: 5, currentmA: 1 },
    docs: { summary: "Give it about a minute to settle after power-up. The two knobs set sensitivity and hold time." },
    art: { kind: "module", pcb: "#166534", label: "PIR", features: [{ shape: "dome", x: 2, y: -2, r: 3.6 }] }
  },
  "ir-sensor": {
    name: "IR obstacle sensor",
    idPrefix: "ir",
    category: "sensors",
    description: "Infrared reflection sensor; OUT goes LOW when something is close.",
    box: { x: -0.5, y: -0.5, w: 4, h: 10 },
    pins: header(
      [
        { id: "OUT", label: "OUT", role: "signal-out", level: "vcc" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "VCC (3.3–5 V)", role: "power-in" }
      ],
      0,
      9
    ),
    power: { min: 3.3, max: 5.5, typical: 3.3, currentmA: 20 },
    docs: { summary: "Power it from the same voltage as your board's logic so OUT is a safe level." },
    art: { kind: "module", pcb: "#1d4ed8", label: "IR", features: [{ shape: "circle", x: 1, y: 0.8, r: 0.8, fill: "#e2e8f0" }, { shape: "circle", x: 2.6, y: 0.8, r: 0.8, fill: "#111827" }] }
  },
  lm35: {
    name: "Temperature sensor LM35",
    idPrefix: "lm35",
    category: "sensors",
    description: "Analog temperature sensor: 10 mV per °C.",
    box: { x: -0.6, y: -1.4, w: 3.2, h: 3.9 },
    pins: [
      { id: "VS", label: "+Vs", x: 0, y: 2, role: "power-in" },
      { id: "VOUT", label: "Vout (10 mV/°C)", x: 1, y: 2, role: "analog-out" },
      { id: "GND", label: "GND", x: 2, y: 2, role: "ground" }
    ],
    power: { min: 4, max: 30, typical: 5, currentmA: 0.1 },
    docs: { summary: "°C = Vout (mV) ÷ 10. Needs at least 4 V supply; the output stays low enough for any analog pin." },
    art: { kind: "lm35" }
  },

  /* ───────────── Output devices ───────────── */
  servo: {
    name: "Servo SG90",
    idPrefix: "servo",
    category: "outputs",
    description: "Small 180° servo. Needs 5 V; peaks around 650 mA when stalled.",
    box: { x: -1, y: -9, w: 9, h: 10 },
    pins: [
      { id: "GND", label: "GND (brown)", x: 2, y: 0, role: "ground" },
      { id: "VCC", label: "V+ (red, 5 V)", x: 3, y: 0, role: "power-in" },
      { id: "SIG", label: "Signal (orange)", x: 4, y: 0, role: "signal-in", pwm: true }
    ],
    power: { min: 4.8, max: 6, typical: 5, currentmA: 650 },
    docs: {
      summary: "Signal takes a 50 Hz PWM pulse (1–2 ms). Use the Servo (Uno) or ESP32Servo library.",
      notes: ["Power it from 5 V. A servo on the 3.3 V pin may jitter or reset the board."]
    },
    art: { kind: "servo" }
  },
  "dc-motor": {
    name: "DC motor (3–6 V)",
    idPrefix: "m",
    category: "outputs",
    description: "Small hobby motor. Never drive it straight from a GPIO pin.",
    box: { x: -2, y: -6, w: 5, h: 7 },
    pins: [
      { id: "1", label: "Terminal 1", x: 0, y: 0, role: "load-terminal" },
      { id: "2", label: "Terminal 2", x: 1, y: 0, role: "load-terminal" }
    ],
    power: { min: 3, max: 6, typical: 5, currentmA: 250 },
    docs: { summary: "Switch it with a transistor or a motor driver (L298N, DRV8833) and add a diode across it." },
    art: { kind: "motor" }
  },
  relay: {
    name: "Relay module (1-channel, 5 V)",
    idPrefix: "relay",
    category: "outputs",
    description: "Switches a separate circuit. The contact side can carry mains — keep that to qualified adults.",
    box: { x: -0.5, y: -0.5, w: 11, h: 8 },
    pins: [
      ...header(
        [
          { id: "VCC", label: "VCC (5 V)", role: "power-in" },
          { id: "GND", label: "GND", role: "ground" },
          { id: "IN", label: "IN (signal)", role: "signal-in" }
        ],
        0,
        7
      ),
      ...header(
        [
          { id: "NO", label: "NO (normally open)", role: "load" },
          { id: "COM", label: "COM", role: "load" },
          { id: "NC", label: "NC (normally closed)", role: "load" }
        ],
        7,
        0
      )
    ],
    properties: [
      {
        key: "trigger",
        label: "Switches on when IN is",
        kind: "select",
        options: ["low", "high"],
        optionLabels: { low: "LOW (most modules)", high: "HIGH" },
        default: "low"
      }
    ],
    power: { min: 4.5, max: 5.5, typical: 5, currentmA: 70 },
    docs: {
      summary: "Many modules are active-LOW: IN pulled LOW switches the relay on. Set 'Switches on when IN is' to match yours (often a jumper marked L / H).",
      notes: ["Some 5 V modules don't switch reliably from a 3.3 V ESP32 pin.", "Never work on mains wiring while it's plugged in."]
    },
    art: { kind: "module", pcb: "#1e3a8a", label: "RELAY", features: [{ shape: "rect", x: 2.5, y: 1.5, w: 5, h: 4, fill: "#2563eb" }] }
  },
  oled: {
    name: "OLED display 128×64 (I²C)",
    idPrefix: "oled",
    category: "outputs",
    description: "0.96\" SSD1306 display (128×64), address 0x3C.",
    // Real board ≈ 27 × 28 mm; the 21.7 × 10.9 mm active area sits in the upper middle.
    box: { x: -3.9, y: -0.6, w: 10.8, h: 11 },
    pins: header(
      [
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "VCC", role: "power-in" },
        { id: "SCL", label: "SCL", role: "i2c-scl", level: "vcc" },
        { id: "SDA", label: "SDA", role: "i2c-sda", level: "vcc" }
      ],
      0,
      0
    ),
    properties: [{ key: "address", label: "I²C address", kind: "select", options: ["0x3C", "0x3D"], default: "0x3C" }],
    power: { min: 3.3, max: 5.5, typical: 3.3, currentmA: 20 },
    i2cAddress: "0x3C",
    docs: { summary: "Use the Adafruit SSD1306 or U8g2 library. Check the pin order printed on your board — some put VCC first." },
    art: { kind: "module", pcb: "#0f172a", label: "OLED", screen: { x: -2.8, y: 2.6, w: 8.6, h: 4.3 } }
  },
  lcd: {
    name: "LCD 16×2 with I²C backpack",
    idPrefix: "lcd",
    category: "outputs",
    description: "Character display, address 0x27 or 0x3F. Needs 5 V for contrast.",
    box: { x: -6, y: -0.5, w: 31, h: 12 },
    pins: header(
      [
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "VCC (5 V)", role: "power-in" },
        { id: "SDA", label: "SDA", role: "i2c-sda", level: "vcc" },
        { id: "SCL", label: "SCL", role: "i2c-scl", level: "vcc" }
      ],
      0,
      0
    ),
    properties: [{ key: "address", label: "I²C address", kind: "select", options: ["0x27", "0x3F"], default: "0x27" }],
    power: { min: 4.5, max: 5.5, typical: 5, currentmA: 30 },
    i2cAddress: "0x27 or 0x3F",
    docs: {
      summary: "LiquidCrystal_I2C library. Turn the blue trimmer on the back if you only see blocks.",
      notes: ["Its I²C lines are pulled up to 5 V — on an ESP32 use a level shifter."]
    },
    art: { kind: "module", pcb: "#166534", label: "LCD 16×2", screen: { x: -4.5, y: 2.5, w: 28, h: 7.5, fill: "#65a30d" } }
  },
  "led-strip": {
    name: "RGB LED strip WS2812B",
    idPrefix: "strip",
    category: "outputs",
    description: "Addressable LEDs; each can draw up to 60 mA at full white.",
    box: { x: -0.5, y: -1, w: 16, h: 4 },
    pins: header(
      [
        { id: "5V", label: "+5V", role: "power-in" },
        { id: "DIN", label: "DIN (data in)", role: "signal-in" },
        { id: "GND", label: "GND", role: "ground" }
      ],
      0,
      2
    ),
    properties: [{ key: "ledCount", label: "LEDs", kind: "number", min: 1, max: 300, default: 8 }],
    power: { min: 4, max: 5.5, typical: 5, perLedmA: 60 },
    docs: {
      summary: "FastLED or Adafruit NeoPixel library. Add a 330 Ω resistor in the data line and 1000 µF across 5V/GND.",
      notes: ["Plan for 60 mA per LED at full white; more than a few LEDs need their own 5 V supply."]
    },
    art: { kind: "strip" }
  },

  /* ───────────── Power ───────────── */
  "usb-power": {
    name: "USB power (5 V)",
    idPrefix: "usb",
    category: "power",
    description: "A 5 V USB supply or power bank breakout.",
    box: { x: -0.5, y: -4, w: 3, h: 5 },
    pins: [
      { id: "5V", label: "+5 V", x: 0, y: 0, role: "power-out", voltage: 5, maxCurrentmA: 2000 },
      { id: "GND", label: "GND", x: 2, y: 0, role: "ground" }
    ],
    docs: { summary: "A phone charger gives 1–2 A at 5 V — enough for servos and LED strips." },
    art: { kind: "module", pcb: "#334155", label: "USB 5V" }
  },
  battery: {
    name: "Battery pack",
    idPrefix: "bat",
    category: "power",
    description: "Battery with selectable voltage.",
    box: { x: -1, y: -9, w: 5, h: 10 },
    pins: [
      { id: "plus", label: "+", x: 0, y: 0, role: "power-out", voltageProperty: "voltage" },
      { id: "minus", label: "−", x: 3, y: 0, role: "ground" }
    ],
    properties: [
      {
        key: "voltage",
        label: "Battery",
        kind: "select",
        options: ["3", "3.7", "6", "9"],
        optionLabels: { 3: "2 × AA (3 V)", 3.7: "Li-ion cell (3.7 V)", 6: "4 × AA (6 V)", 9: "9 V battery" },
        default: "6"
      }
    ],
    docs: { summary: "9 V batteries can't give much current — use AA packs or a Li-ion cell for motors." },
    art: { kind: "battery" }
  },
  "breadboard-psu": {
    name: "Breadboard power supply (MB102)",
    idPrefix: "psu",
    category: "power",
    description: "Gives 5 V or 3.3 V on each side (jumper-selected) from a 6.5–12 V barrel jack or USB.",
    box: { x: -0.5, y: -6, w: 9, h: 7 },
    pins: [
      { id: "A_PLUS", label: "Side A +", x: 0, y: 0, role: "power-out", voltageProperty: "sideA" },
      { id: "A_MINUS", label: "Side A −", x: 1, y: 0, role: "ground" },
      { id: "B_PLUS", label: "Side B +", x: 7, y: 0, role: "power-out", voltageProperty: "sideB" },
      { id: "B_MINUS", label: "Side B −", x: 8, y: 0, role: "ground" }
    ],
    properties: [
      { key: "sideA", label: "Side A voltage", kind: "select", options: ["3.3", "5"], default: "5" },
      { key: "sideB", label: "Side B voltage", kind: "select", options: ["3.3", "5"], default: "3.3" }
    ],
    docs: { summary: "Up to about 700 mA. Set each side's jumper before powering anything." },
    art: { kind: "module", pcb: "#7f1d1d", label: "MB102" }
  },
  "regulator-3v3": {
    name: "3.3 V regulator (AMS1117)",
    idPrefix: "reg",
    category: "power",
    description: "Turns 4.5–12 V into a steady 3.3 V (up to about 800 mA).",
    box: { x: -0.5, y: -5, w: 3, h: 6 },
    pins: [
      { id: "VIN", label: "VIN (4.5–12 V)", x: 0, y: 0, role: "power-in" },
      { id: "GND", label: "GND", x: 1, y: 0, role: "ground" },
      { id: "VOUT", label: "VOUT (3.3 V)", x: 2, y: 0, role: "power-out", regulated: 3.3, needsInput: "VIN", maxCurrentmA: 800 }
    ],
    power: { min: 4.5, max: 12, typical: 5, currentmA: 5 },
    docs: { summary: "Add 10 µF on input and output. It gets hot above a few hundred mA." },
    art: { kind: "module", pcb: "#1d4ed8", label: "3V3" }
  },

  /* ───────────── Prototyping ───────────── */
  "breadboard-full": {
    name: "Breadboard (830 points)",
    idPrefix: "bb",
    category: "prototyping",
    description: "Full-size solderless breadboard with two power rails on each side.",
    breadboard: "breadboard-full",
    properties: [{ key: "splitRails", label: "Rails break in the middle", kind: "boolean", default: false }],
    docs: {
      summary: "Each column's five holes (a–e, and f–j) are joined. Rails run the length of the board.",
      notes: ["Some full-size boards break each rail in the middle (look for a gap in the red/blue line). Tick 'Rails break in the middle' if yours does."]
    },
    art: { kind: "breadboard" }
  },
  "breadboard-half": {
    name: "Breadboard (400 points)",
    idPrefix: "bb",
    category: "prototyping",
    description: "Half-size solderless breadboard.",
    breadboard: "breadboard-half",
    docs: { summary: "Each column's five holes (a–e, and f–j) are joined. Rails run the full length." },
    art: { kind: "breadboard" }
  }
};

/* Wave 1 of the parts library (lib/parts/wave1.js), listed after the original parts. */
for (const [type, def] of Object.entries(WAVE1_DEFS)) {
  if (DEFS[type]) throw new Error(`Duplicate part type ${type}`);
  DEFS[type] = def;
  if (def.pins.some((p) => p.role === "power-in")) MODULE_TYPES.add(type);
}

/* Fill in breadboard geometry and shared defaults once. */
for (const [type, def] of Object.entries(DEFS)) {
  def.type = type;
  def.simulation = def.simulation || (def.breadboard ? NO_SIM : MODULE_TYPES.has(type) ? DC_SIM_MODULE : DC_SIM);
  def.properties = def.properties || [];
  def.buses = def.buses || [];
  if (def.breadboard) {
    const geo = breadboardGeometry(def.breadboard);
    def.pins = geo.pins;
    def.box = geo.box;
    def.geometry = geo;
  }
  def.pinById = new Map(def.pins.map((p) => [p.id, p]));
}

export const COMPONENT_TYPES = Object.keys(DEFS);

/** @param {string} type */
export function getComponentDef(type) {
  return DEFS[type] || null;
}

/** Parts on hold in this version (the paused boards; see PAUSED_BOARD_IDS in boards.js). */
export const PAUSED_PART_TYPES = new Set(["esp32-devkit"]);

/** Parts grouped for the library panel (breadboards and boards included, paused parts left out). */
export function listComponentsByCategory() {
  return COMPONENT_CATEGORIES.map((cat) => ({
    ...cat,
    items: COMPONENT_TYPES.map((t) => DEFS[t]).filter((d) => d.category === cat.id && !PAUSED_PART_TYPES.has(d.type))
  }));
}

/** Default property values for a new instance. */
export function defaultProperties(def) {
  const out = {};
  for (const p of def?.properties || []) out[p.key] = p.default;
  return out;
}

/**
 * Coerce stored properties to the def's schema: unknown keys dropped, bad values reset to default.
 * @returns {Record<string, unknown>}
 */
export function cleanProperties(def, raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const p of def?.properties || []) {
    const v = src[p.key];
    if (p.kind === "number") {
      const n = Number(v);
      out[p.key] = Number.isFinite(n) && n >= p.min && n <= p.max ? n : p.default;
    } else if (p.kind === "select") {
      const s = v === undefined || v === null ? "" : String(v);
      out[p.key] = p.options.includes(s) ? s : p.default;
    } else if (p.kind === "boolean") {
      out[p.key] = typeof v === "boolean" ? v : p.default;
    }
  }
  return out;
}

/** Internally joined pin groups for an instance (breadboard rails depend on a property). */
export function busesFor(def, properties) {
  if (def?.breadboard) return breadboardBuses(def.breadboard, properties || {});
  return def?.buses || [];
}

/** Supply voltage a power-out pin gives, or null when it depends on another net (regulators). */
export function pinSourceVoltage(def, pin, properties) {
  if (pin.role !== "power-out") return null;
  if (typeof pin.voltage === "number") return pin.voltage;
  if (pin.voltageProperty) {
    const n = Number((properties || {})[pin.voltageProperty]);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** For lists and the AI: a short line describing a part. */
export function describeComponentType(def) {
  return `${def.name} — ${def.description}`;
}

export const BREADBOARD_TYPES = Object.keys(BREADBOARD_KINDS);
