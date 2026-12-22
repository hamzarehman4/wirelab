/**
 * Wave 1 of the parts library: the common kit (Phase 2 of docs/electronic-lab-next-level-plan.md).
 *
 * Same schema as lib/components.js (positions in pitch units, 0.1″ = 2.54 mm). Sizes and pin
 * orders follow the common module boards students buy (noted per part). The estimate models live in
 * lib/dcModels.js, the devices that answer a running sketch in lib/avr/devices/.
 */

const MM = 1 / 2.54;

/** A straight header: pins left→right (dir "x") or top→bottom (dir "y"). */
function header(specs, x0, y0, dir = "x", step = 1) {
  return specs.map((s, i) => ({ ...s, x: dir === "x" ? x0 + i * step : x0, y: dir === "y" ? y0 + i * step : y0 }));
}

/** A module whose header runs along its bottom edge, centred under a w × h (mm) board. */
function bottomBoard(wMm, hMm, pinCount) {
  const w = wMm * MM;
  const h = hMm * MM;
  return { x: (pinCount - 1) / 2 - w / 2, y: 0.5 - h, w, h };
}

const CMP = "LM393 comparator board";

/** @type {Record<string, any>} */
export const WAVE1_DEFS = {
  /* ───────────── Inputs ───────────── */
  "keypad-4x4": {
    name: "Keypad 4×4 (membrane)",
    idPrefix: "keypad",
    category: "sensors",
    description: "16 keys in 4 rows and 4 columns. Read it with the Keypad library.",
    // 69 × 77 mm membrane, 8-way ribbon ending in a female 0.1″ header.
    box: { x: 3.5 - (69 * MM) / 2, y: -4 - 77 * MM, w: 69 * MM, h: 77 * MM + 4.5 },
    mount: false,
    pins: header(["R1", "R2", "R3", "R4", "C1", "C2", "C3", "C4"].map((id) => ({ id, label: `${id[0] === "R" ? "Row" : "Column"} ${id[1]}`, role: "passive" })), 0, 0),
    docs: {
      summary: "Pressing a key joins its row wire to its column wire. The Keypad library drives the columns one at a time and reads the rows, so wire all 8 pins to digital pins.",
      notes: ["Pin 1 is Row 1 (left end of the ribbon with the keys facing you).", "On an Uno, D2–D9 is a common choice; avoid D0/D1 (USB serial)."],
      url: "https://playground.arduino.cc/Code/Keypad/"
    },
    art: { kind: "keypad" }
  },
  "rotary-encoder": {
    name: "Rotary encoder KY-040",
    idPrefix: "enc",
    category: "sensors",
    description: "A knob that clicks round endlessly; CLK and DT pulse as it turns. The shaft is also a push button.",
    // 26 × 19 mm board, 5-pin header: GND, +, SW, DT, CLK.
    box: bottomBoard(19, 26, 5),
    pins: header(
      [
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "+ (3.3–5 V)", role: "power-in" },
        { id: "SW", label: "SW (push, to GND)", role: "signal-out", level: "open-drain" },
        { id: "DT", label: "DT (B)", role: "signal-out", level: "vcc" },
        { id: "CLK", label: "CLK (A)", role: "signal-out", level: "vcc" }
      ],
      0,
      0
    ),
    power: { min: 3, max: 5.5, typical: 5, currentmA: 1 },
    docs: {
      summary: "Turning one click makes CLK and DT change one after the other; which changes first gives the direction. SW reads LOW while the knob is pressed — use INPUT_PULLUP on it.",
      notes: ["The board has 10 kΩ pull-ups on CLK and DT to +, but none on SW.", "20 clicks per turn on most KY-040 boards."],
      url: "https://www.handsontec.com/dataspecs/module/Rotary%20Encoder.pdf"
    },
    art: { kind: "module", pcb: "#1e3a8a", label: "KY-040", labelY: -2.6, features: [{ shape: "knob", x: 2, y: -6.2, r: 2.4 }] }
  },
  joystick: {
    name: "Joystick module KY-023",
    idPrefix: "joy",
    category: "sensors",
    description: "Two potentiometers (X, Y) and a push button under one stick.",
    // 34 × 26 mm board, 5-pin header: GND, +5V, VRx, VRy, SW.
    box: bottomBoard(26, 34, 5),
    pins: header(
      [
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "+5V", role: "power-in" },
        { id: "VRX", label: "VRx (X, analog)", role: "analog-out" },
        { id: "VRY", label: "VRy (Y, analog)", role: "analog-out" },
        { id: "SW", label: "SW (push, to GND)", role: "signal-out", level: "open-drain" }
      ],
      0,
      0
    ),
    power: { min: 3, max: 5.5, typical: 5, currentmA: 1 },
    docs: {
      summary: "VRx and VRy go to analog pins: about half the supply in the middle, 0 and full supply at the ends. SW reads LOW while the stick is pressed — use INPUT_PULLUP.",
      notes: ["On an ESP32 power it from 3.3 V so the outputs stay inside the ADC range."]
    },
    art: { kind: "module", pcb: "#111827", label: "JOYSTICK", labelY: -2.6, features: [{ shape: "stick", x: 2, y: -7.6, r: 4.2 }] }
  },
  "touch-ttp223": {
    name: "Touch sensor TTP223",
    idPrefix: "touch",
    category: "sensors",
    description: "Capacitive touch pad. OUT goes HIGH while a finger is on the pad.",
    // 15 × 11 mm board, 3 pins: GND, I/O, VCC.
    box: bottomBoard(11, 15, 3),
    pins: header(
      [
        { id: "GND", label: "GND", role: "ground" },
        { id: "OUT", label: "I/O (out)", role: "signal-out", level: "vcc" },
        { id: "VCC", label: "VCC (2–5.5 V)", role: "power-in" }
      ],
      0,
      0
    ),
    power: { min: 2, max: 5.5, typical: 5, currentmA: 0.01 },
    docs: { summary: "Read OUT with digitalRead(): HIGH while touched. The chip calibrates for about half a second after power-up — don't touch it then.", url: "https://www.tontek.com.tw/uploads/product/106/TTP223-BA6_EN_V1.0.pdf" },
    art: { kind: "module", pcb: "#dc2626", label: "", features: [{ shape: "pad", x: 1, y: -3.4, r: 1.5 }] }
  },
  "tilt-switch": {
    name: "Tilt switch (SW-520D)",
    idPrefix: "tilt",
    category: "sensors",
    description: "A ball inside joins the two legs while it stands upright; tilting it opens the switch.",
    box: { x: -0.7, y: -5.4, w: 2.4, h: 5.8 },
    pins: [
      { id: "1", label: "Leg 1", x: 0, y: 0, role: "passive" },
      { id: "2", label: "Leg 2", x: 1, y: 0, role: "passive" }
    ],
    switch: { sides: [["1"], ["2"]] },
    docs: { summary: "Wire like a button: one leg to a pin with INPUT_PULLUP, the other to GND. Upright reads LOW, tilted reads HIGH. It bounces a lot — read it a few times." },
    art: { kind: "tilt" }
  },
  "reed-switch": {
    name: "Reed switch",
    idPrefix: "reed",
    category: "sensors",
    description: "Glass switch that closes when a magnet comes near.",
    box: { x: -0.4, y: -0.7, w: 4.8, h: 1.4 },
    pins: [
      { id: "1", label: "Lead 1", x: 0, y: 0, role: "passive" },
      { id: "2", label: "Lead 2", x: 4, y: 0, role: "passive" }
    ],
    switch: { sides: [["1"], ["2"]] },
    docs: { summary: "Wire like a button (INPUT_PULLUP, other lead to GND): a magnet near it reads LOW. Used in door alarms and bike speedometers.", notes: ["The glass is fragile: bend the leads a few millimetres away from it."] },
    art: { kind: "reed" }
  },
  "slide-pot": {
    name: "Slide potentiometer 10 kΩ",
    idPrefix: "slide",
    category: "sensors",
    description: "A potentiometer with a straight 60 mm track.",
    box: { x: -1.2, y: -4.2, w: 75 * MM, h: 4.6 },
    pins: [
      { id: "1", label: "End 1 (to GND)", x: 0, y: 0, role: "passive" },
      { id: "wiper", label: "Wiper (to analog pin)", x: 1, y: 0, role: "passive", analogSource: true },
      { id: "3", label: "End 3 (to 5 V / 3.3 V)", x: 2, y: 0, role: "passive" }
    ],
    properties: [{ key: "resistance", label: "Value (Ω)", kind: "number", min: 1000, max: 100000, default: 10000, presets: [10000, 50000] }],
    docs: { summary: "Same wiring as a round potentiometer: ends to GND and the supply, wiper to an analog pin." },
    art: { kind: "slide-pot" }
  },
  "sound-sensor": {
    name: "Sound sensor KY-038",
    idPrefix: "sound",
    category: "sensors",
    description: "Microphone with an analog output and a comparator output (threshold set by the blue trimmer).",
    // 44 × 15 mm board; pins AO, GND, +, DO.
    box: bottomBoard(15, 44, 4),
    pins: header(
      [
        { id: "AO", label: "AO (analog)", role: "analog-out" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "+ (3.3–5 V)", role: "power-in" },
        { id: "DO", label: "DO (HIGH on loud sound)", role: "signal-out", level: "vcc" }
      ],
      0,
      0
    ),
    power: { min: 3.3, max: 5.5, typical: 5, currentmA: 4 },
    docs: {
      summary: "AO sits near half the supply and swings with sound. DO goes HIGH when the sound is louder than the trimmer's setting.",
      notes: ["It's good for claps and loud noises, not for measuring sound level accurately.", CMP]
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "KY-038", labelY: -3.2, features: [{ shape: "circle", x: 1.5, y: -14.4, r: 1.9, fill: "#cbd5e1" }, { shape: "trimmer", x: 0.2, y: -10.6 }, { shape: "chip", x: 0.4, y: -6.8, w: 2.2, h: 1.6 }] }
  },

  /* ───────────── Environment ───────────── */
  "soil-moisture": {
    name: "Soil moisture sensor (FC-28)",
    idPrefix: "soil",
    category: "sensors",
    description: "Two-prong probe with an LM393 board. AO falls as the soil gets wetter.",
    box: { x: -2.2, y: -24, w: 7.4, h: 24.5 },
    pins: header(
      [
        { id: "VCC", label: "VCC (3.3–5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "DO", label: "DO (LOW when wet)", role: "signal-out", level: "vcc" },
        { id: "AO", label: "AO (analog)", role: "analog-out" }
      ],
      0,
      0
    ),
    power: { min: 3.3, max: 5.5, typical: 5, currentmA: 5 },
    docs: {
      summary: "Dry soil reads high on AO (close to the supply), wet soil low. DO goes LOW once it's wetter than the trimmer setting.",
      notes: ["The bare probe corrodes if it's powered all the time: power it from a pin and switch it on only to read.", CMP]
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "SOIL", labelY: -7.8, features: [{ shape: "fork", x: -1.2, y: -23.6, w: 5.4, h: 15 }, { shape: "trimmer", x: 0.2, y: -6.6 }, { shape: "chip", x: 0.4, y: -3.8, w: 2.2, h: 1.6 }] }
  },
  "water-level": {
    name: "Water level sensor",
    idPrefix: "water",
    category: "sensors",
    description: "Exposed traces that conduct more the deeper they sit in water. Analog output.",
    // 62 × 20 mm board; pins S, +, −.
    box: bottomBoard(20, 62, 3),
    pins: header(
      [
        { id: "S", label: "S (analog)", role: "analog-out" },
        { id: "VCC", label: "+ (3–5 V)", role: "power-in" },
        { id: "GND", label: "−", role: "ground" }
      ],
      0,
      0
    ),
    power: { min: 3, max: 5.5, typical: 5, currentmA: 20 },
    docs: { summary: "S reads near 0 when dry and rises as more of the traces are under water. Calibrate the readings in your own container.", notes: ["Like the soil probe, it corrodes when powered all the time."] },
    art: { kind: "module", pcb: "#b91c1c", label: "WATER", labelY: -5, features: [{ shape: "traces", x: -1.8, y: -22.8, w: 5.6, h: 15 }] }
  },
  "rain-sensor": {
    name: "Rain sensor (FC-37)",
    idPrefix: "rain",
    category: "sensors",
    description: "Detection plate and LM393 board. DO goes LOW when water drops land on the plate.",
    box: { x: -5.5, y: -21.5, w: 14, h: 22 },
    pins: header(
      [
        { id: "VCC", label: "VCC (3.3–5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "DO", label: "DO (LOW when wet)", role: "signal-out", level: "vcc" },
        { id: "AO", label: "AO (analog)", role: "analog-out" }
      ],
      0,
      0
    ),
    power: { min: 3.3, max: 5.5, typical: 5, currentmA: 5 },
    docs: { summary: "AO drops as the plate gets wetter; DO goes LOW past the trimmer setting.", notes: [CMP] },
    art: { kind: "module", pcb: "#1d4ed8", label: "RAIN", labelY: -6.6, features: [{ shape: "traces", x: -5, y: -21, w: 13, h: 13 }, { shape: "trimmer", x: 4.6, y: -5.6 }, { shape: "chip", x: -4.2, y: -5.2, w: 2.2, h: 1.6 }] }
  },
  "flame-sensor": {
    name: "Flame sensor (IR)",
    idPrefix: "flame",
    category: "sensors",
    description: "An infrared photodiode that sees flames. DO goes LOW when it does.",
    // 36 × 15 mm board; pins AO, GND, +, DO.
    box: bottomBoard(15, 36, 4),
    pins: header(
      [
        { id: "AO", label: "AO (analog)", role: "analog-out" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "+ (3.3–5 V)", role: "power-in" },
        { id: "DO", label: "DO (LOW on flame)", role: "signal-out", level: "vcc" }
      ],
      0,
      0
    ),
    power: { min: 3.3, max: 5.5, typical: 5, currentmA: 5 },
    docs: { summary: "AO falls as the flame gets closer or brighter. Range about 1 m for a lighter flame. Sunlight and halogen lamps can trigger it too.", notes: ["For learning only — never use it as a real fire alarm.", CMP] },
    art: { kind: "module", pcb: "#1d4ed8", label: "FLAME", labelY: -2.6, features: [{ shape: "circle", x: 1.5, y: -12.4, r: 1, fill: "#111827" }, { shape: "trimmer", x: 0.2, y: -10 }, { shape: "chip", x: 0.4, y: -6, w: 2.2, h: 1.6 }] }
  },
  "mq2-gas": {
    name: "Gas sensor MQ-2",
    idPrefix: "mq2",
    category: "sensors",
    description: "Smoke / LPG / methane sensor. Its heater draws about 150 mA and gets hot.",
    // 32 × 22 mm board; pins VCC, GND, DO, AO.
    box: bottomBoard(22, 32, 4),
    pins: header(
      [
        { id: "VCC", label: "VCC (5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "DO", label: "DO (LOW on gas)", role: "signal-out", level: "vcc" },
        { id: "AO", label: "AO (analog)", role: "analog-out" }
      ],
      0,
      0
    ),
    power: { min: 4.5, max: 5.5, typical: 5, currentmA: 150 },
    docs: {
      summary: "AO rises with the gas concentration. Let it warm up for a few minutes (24 h for the first use) before trusting the readings.",
      notes: ["The heater needs 5 V and about 150 mA — fine from an Uno's 5V pin, too much for a 3.3 V pin.", "For learning only — not a certified gas alarm.", CMP],
      url: "https://www.pololu.com/file/0J309/MQ2.pdf"
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "MQ-2", labelY: -2.4, features: [{ shape: "circle", x: 1.5, y: -7.2, r: 3.9, fill: "#cbd5e1" }] }
  },
  ds18b20: {
    name: "Temperature sensor DS18B20",
    idPrefix: "ds",
    category: "sensors",
    description: "Digital thermometer on a 1-Wire bus, ±0.5 °C. Needs a 4.7 kΩ pull-up on DQ.",
    box: { x: -0.6, y: -1.4, w: 3.2, h: 3.9 },
    pins: [
      { id: "GND", label: "GND", x: 0, y: 2, role: "ground" },
      { id: "DQ", label: "DQ (data)", x: 1, y: 2, role: "signal-out", level: "open-drain" },
      { id: "VDD", label: "VDD (3–5.5 V)", x: 2, y: 2, role: "power-in" }
    ],
    power: { min: 3, max: 5.5, typical: 5, currentmA: 1.5 },
    docs: {
      summary: "Flat side facing you: GND, DQ, VDD. Put a 4.7 kΩ resistor between DQ and VDD, and read it with the OneWire and DallasTemperature libraries.",
      notes: ["Several DS18B20s can share one data pin: each has its own 64-bit address.", "A conversion at full resolution takes 750 ms."],
      url: "https://www.analog.com/media/en/technical-documentation/data-sheets/DS18B20.pdf"
    },
    art: { kind: "to92", label: "18B20" }
  },
  bh1750: {
    name: "Light sensor BH1750 (I²C)",
    idPrefix: "bh",
    category: "sensors",
    description: "Measures light in lux (1–65535 lx). GY-302 board with its own regulator.",
    // GY-302: 18.5 × 13.9 mm; pins VCC, GND, SCL, SDA, ADDR.
    box: bottomBoard(18.5, 13.9, 5),
    pins: header(
      [
        { id: "VCC", label: "VCC (3–5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "SCL", label: "SCL", role: "i2c-scl", level: 3.3 },
        { id: "SDA", label: "SDA", role: "i2c-sda", level: 3.3 },
        { id: "ADDR", label: "ADDR (address select)", role: "nc" }
      ],
      0,
      0
    ),
    power: { min: 3, max: 5.5, typical: 5, currentmA: 0.2 },
    i2cAddress: "0x23 (ADDR low or open) or 0x5C (ADDR high)",
    docs: { summary: "BH1750 library: lightMeter.begin(), then readLightLevel() gives lux. Office light is about 300–500 lx, daylight outdoors 10 000+ lx.", url: "https://www.mouser.com/datasheet/2/348/bh1750fvi-e-186247.pdf" },
    art: { kind: "module", pcb: "#1d4ed8", label: "BH1750", labelY: -2.4, features: [{ shape: "chip", x: 1.4, y: -4.4, w: 1.2, h: 0.9 }] }
  },
  mpu6050: {
    name: "Accelerometer + gyro MPU6050",
    idPrefix: "mpu",
    category: "sensors",
    description: "3-axis accelerometer and 3-axis gyroscope on I²C (GY-521 board).",
    // GY-521: 21.2 × 16.4 mm; pins VCC, GND, SCL, SDA, XDA, XCL, AD0, INT.
    box: bottomBoard(21.2, 16.4, 8),
    pins: header(
      [
        { id: "VCC", label: "VCC (3.3–5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "SCL", label: "SCL", role: "i2c-scl", level: 3.3 },
        { id: "SDA", label: "SDA", role: "i2c-sda", level: 3.3 },
        { id: "XDA", label: "XDA (aux I²C)", role: "nc" },
        { id: "XCL", label: "XCL (aux I²C)", role: "nc" },
        { id: "AD0", label: "AD0 (address select)", role: "nc" },
        { id: "INT", label: "INT", role: "signal-out", level: 3.3 }
      ],
      0,
      0
    ),
    power: { min: 3, max: 5.5, typical: 5, currentmA: 4 },
    i2cAddress: "0x68 (AD0 low or open) or 0x69 (AD0 high)",
    docs: {
      summary: "Adafruit MPU6050 library: getEvent() gives acceleration (m/s²), rotation (rad/s) and temperature. Lying flat it reads about 9.8 m/s² on Z.",
      notes: ["The board has a 3.3 V regulator and pull-ups to 3.3 V, so it's fine on a 5 V Uno."],
      url: "https://invensense.tdk.com/wp-content/uploads/2015/02/MPU-6000-Datasheet1.pdf"
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "GY-521", labelY: -2.5, features: [{ shape: "chip", x: 2.7, y: -5.4, w: 1.6, h: 1.6 }] }
  },
  vl53l0x: {
    name: "Laser distance sensor VL53L0X",
    idPrefix: "tof",
    category: "sensors",
    description: "Time-of-flight distance sensor, about 3–200 cm, on I²C.",
    // GY-VL53L0XV2: 25 × 10.7 mm; pins VIN, GND, SCL, SDA, GPIO1, XSHUT.
    box: bottomBoard(25, 10.7, 6),
    pins: header(
      [
        { id: "VIN", label: "VIN (3–5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "SCL", label: "SCL", role: "i2c-scl", level: "vcc" },
        { id: "SDA", label: "SDA", role: "i2c-sda", level: "vcc" },
        { id: "GPIO1", label: "GPIO1 (interrupt)", role: "signal-out", level: 2.8 },
        { id: "XSHUT", label: "XSHUT (shutdown, active LOW)", role: "control" }
      ],
      0,
      0
    ),
    power: { min: 2.6, max: 5.5, typical: 5, currentmA: 19 },
    i2cAddress: "0x29",
    docs: { summary: "Pololu VL53L0X library: init(), then readRangeSingleMillimeters(). Works best on matte surfaces; very shiny or dark ones read short.", url: "https://www.st.com/resource/en/datasheet/vl53l0x.pdf" },
    art: { kind: "module", pcb: "#7c3aed", label: "VL53L0X", labelX: 5.4, labelY: -2.8, features: [{ shape: "chip", x: 1.2, y: -3.4, w: 1.2, h: 0.8 }] }
  },
  "ir-receiver": {
    name: "IR receiver VS1838B",
    idPrefix: "irrx",
    category: "sensors",
    description: "Picks up 38 kHz remote-control signals. OUT is LOW while a burst arrives.",
    box: { x: -0.7, y: -3.6, w: 3.4, h: 4 },
    pins: [
      { id: "OUT", label: "OUT", x: 0, y: 0, role: "signal-out", level: "vcc" },
      { id: "GND", label: "GND", x: 1, y: 0, role: "ground" },
      { id: "VCC", label: "VCC (2.7–5.5 V)", x: 2, y: 0, role: "power-in" }
    ],
    power: { min: 2.7, max: 5.5, typical: 5, currentmA: 1 },
    docs: {
      summary: "Dome facing you: OUT, GND, VCC. Decode remotes with the IRremote library; each button gives a command number.",
      notes: ["Pin orders differ between receivers (some are GND, VCC, OUT) — check yours."]
    },
    art: { kind: "ir-receiver" }
  },

  /* ───────────── Time ───────────── */
  ds3231: {
    name: "Real-time clock DS3231",
    idPrefix: "rtc",
    category: "sensors",
    description: "Keeps the date and time (±2 ppm) with a coin cell; I²C at 0x68.",
    // ZS-042: 38 × 22 mm; pins 32K, SQW, SCL, SDA, VCC, GND.
    box: bottomBoard(38, 22, 6),
    pins: header(
      [
        { id: "32K", label: "32K (32 kHz out)", role: "signal-out", level: "open-drain" },
        { id: "SQW", label: "SQW (alarm / square wave)", role: "signal-out", level: "open-drain" },
        { id: "SCL", label: "SCL", role: "i2c-scl", level: "vcc" },
        { id: "SDA", label: "SDA", role: "i2c-sda", level: "vcc" },
        { id: "VCC", label: "VCC (3.3–5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" }
      ],
      0,
      0
    ),
    power: { min: 2.3, max: 5.5, typical: 5, currentmA: 0.2 },
    i2cAddress: "0x68",
    docs: {
      summary: "RTClib: rtc.begin(), then rtc.now() gives the date and time. Set it once with rtc.adjust(DateTime(F(__DATE__), F(__TIME__))).",
      notes: ["Shares address 0x68 with the MPU6050 — use the MPU's AD0 pin to move it to 0x69."],
      url: "https://www.analog.com/media/en/technical-documentation/data-sheets/DS3231.pdf"
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "DS3231", labelY: -2.6, features: [{ shape: "chip", x: -3.4, y: -7.4, w: 4, h: 3 }, { shape: "chip", x: 3.6, y: -6.8, w: 2.2, h: 1.8 }] }
  },

  /* ───────────── Displays ───────────── */
  "seven-segment": {
    name: "7-segment display (1 digit)",
    idPrefix: "seg",
    category: "outputs",
    description: "Eight LEDs (a–g and the dot) with a common cathode. Each segment needs its own resistor.",
    // 5161AS: 12.6 × 19 mm, two rows of 5 pins 0.6″ apart.
    box: { x: 2 - (12.6 * MM) / 2, y: 3 - (19 * MM) / 2, w: 12.6 * MM, h: 19 * MM },
    pins: [
      ...header(["g", "f", "COM1", "a", "b"].map((id) => ({ id, label: id.startsWith("COM") ? "Common cathode (−)" : `Segment ${id}`, role: "passive", polarity: id.startsWith("COM") ? "-" : "+" })), 0, 0),
      ...header(["e", "d", "COM2", "c", "dp"].map((id) => ({ id, label: id.startsWith("COM") ? "Common cathode (−)" : id === "dp" ? "Decimal point" : `Segment ${id}`, role: "passive", polarity: id.startsWith("COM") ? "-" : "+" })), 0, 6)
    ],
    buses: [["COM1", "COM2"]],
    electrical: { maxCurrentmA: 20, forwardVoltage: 2.0 },
    docs: {
      summary: "Common pins to GND, each segment through a 220 Ω resistor to a pin. HIGH lights a segment.",
      notes: ["Common-anode versions are wired the other way round (common to +, LOW lights a segment).", "Driving several digits takes many pins: the TM1637 4-digit module or a 74HC595 saves them."]
    },
    art: { kind: "seg7" }
  },
  tm1637: {
    name: "4-digit display TM1637",
    idPrefix: "tm",
    category: "outputs",
    description: "Four 7-segment digits with a colon, driven over two wires (CLK, DIO).",
    // 42 × 24 mm board; pins CLK, DIO, VCC, GND.
    box: bottomBoard(42, 24, 4),
    pins: header(
      [
        { id: "CLK", label: "CLK", role: "signal-in" },
        { id: "DIO", label: "DIO", role: "signal-in" },
        { id: "VCC", label: "VCC (3.3–5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" }
      ],
      0,
      0
    ),
    power: { min: 3.3, max: 5.5, typical: 5, currentmA: 30 },
    docs: { summary: "TM1637Display library: display.setBrightness(7); display.showNumberDec(1234). CLK and DIO go to any two digital pins.", url: "https://github.com/avishorp/TM1637" },
    art: { kind: "module", pcb: "#1d4ed8", label: "", screen: { x: -5.7, y: -8.1, w: 14.4, h: 5.6, kind: "digits" } }
  },
  "max7219-matrix": {
    name: "8×8 LED matrix MAX7219",
    idPrefix: "matrix",
    category: "outputs",
    description: "64 red LEDs driven by a MAX7219 over three wires (DIN, CS, CLK).",
    // 50 × 32 mm board; input header VCC, GND, DIN, CS, CLK.
    box: bottomBoard(32, 50, 5),
    pins: header(
      [
        { id: "VCC", label: "VCC (5 V)", role: "power-in" },
        { id: "GND", label: "GND", role: "ground" },
        { id: "DIN", label: "DIN", role: "signal-in" },
        { id: "CS", label: "CS (LOAD)", role: "signal-in" },
        { id: "CLK", label: "CLK", role: "signal-in" }
      ],
      0,
      0
    ),
    power: { min: 4, max: 5.5, typical: 5, currentmA: 150 },
    docs: {
      summary: "LedControl library: lc.shutdown(0, false); lc.setIntensity(0, 8); lc.setLed(0, row, col, true). All LEDs on at full brightness draw a few hundred mA.",
      notes: ["Chain more matrices from the output header on the other end."],
      url: "https://www.analog.com/media/en/technical-documentation/data-sheets/MAX7219-MAX7221.pdf"
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "", screen: { x: -4.3, y: -15.7, w: 12.6, h: 12.6, kind: "matrix" } }
  },
  "lcd-parallel": {
    name: "LCD 16×2 (parallel)",
    idPrefix: "lcdp",
    category: "outputs",
    description: "HD44780 character display wired directly: RS, E and four data pins (D4–D7).",
    // 80 × 36 mm; 16 pins along the top edge from 8 mm in.
    box: { x: -8 * MM, y: -2 * MM, w: 80 * MM, h: 36 * MM },
    pins: header(
      [
        { id: "VSS", label: "VSS (GND)", role: "ground" },
        { id: "VDD", label: "VDD (5 V)", role: "power-in" },
        { id: "V0", label: "V0 (contrast)", role: "passive" },
        { id: "RS", label: "RS", role: "signal-in" },
        { id: "RW", label: "RW (to GND)", role: "signal-in" },
        { id: "E", label: "E (enable)", role: "signal-in" },
        { id: "D0", label: "D0 (unused in 4-bit)", role: "signal-in" },
        { id: "D1", label: "D1 (unused in 4-bit)", role: "signal-in" },
        { id: "D2", label: "D2 (unused in 4-bit)", role: "signal-in" },
        { id: "D3", label: "D3 (unused in 4-bit)", role: "signal-in" },
        { id: "D4", label: "D4", role: "signal-in" },
        { id: "D5", label: "D5", role: "signal-in" },
        { id: "D6", label: "D6", role: "signal-in" },
        { id: "D7", label: "D7", role: "signal-in" },
        { id: "A", label: "A (backlight +)", role: "passive", polarity: "+" },
        { id: "K", label: "K (backlight −)", role: "passive", polarity: "-" }
      ],
      0,
      0
    ),
    power: { min: 4.5, max: 5.5, typical: 5, currentmA: 2 },
    docs: {
      summary: "LiquidCrystal library: LiquidCrystal lcd(rs, en, d4, d5, d6, d7). RW to GND, V0 to a 10 kΩ potentiometer's wiper (or about 0.5 V), A through 220 Ω to 5 V, K to GND.",
      notes: ["Nothing on screen but a row of blocks? Turn the contrast pot.", "The I²C backpack version needs only 4 wires."]
    },
    art: { kind: "module", pcb: "#166534", label: "", screen: { x: -0.1, y: 3.07, w: 25.4, h: 6.46, fill: "#65a30d" } }
  },

  /* ───────────── Motors ───────────── */
  "stepper-28byj48": {
    name: "Stepper motor 28BYJ-48 + ULN2003",
    idPrefix: "stepper",
    category: "outputs",
    description: "5 V geared stepper (2048 steps per turn) on its ULN2003 driver board.",
    // ULN2003 board 35 × 32 mm, motor Ø28 mm beside it.
    box: { x: -1.8, y: -12.2, w: 28, h: 12.7 },
    pins: [
      ...header(["IN1", "IN2", "IN3", "IN4"].map((id) => ({ id, label: id, role: "signal-in" })), 0, 0),
      { id: "GND", label: "− (GND)", x: 8, y: 0, role: "ground" },
      { id: "VCC", label: "+ (5–12 V)", x: 9, y: 0, role: "power-in" }
    ],
    power: { min: 4.5, max: 12, typical: 5, currentmA: 240 },
    docs: {
      summary: "IN1–IN4 to four digital pins; power + and − from 5 V. Use the Stepper library with 2048 steps per turn (pin order IN1, IN3, IN2, IN4) or AccelStepper.",
      notes: ["It draws about 240 mA while holding — don't power it from a 3.3 V pin.", "Top speed is about 15 RPM."]
    },
    art: { kind: "module", pcb: "#14532d", label: "ULN2003", labelX: 5, labelY: -3.4, pcbW: 13.8, features: [{ shape: "chip", x: 0.6, y: -10.2, w: 7.6, h: 2.5 }, { shape: "coils", x: 1, y: -6 }, { shape: "stepper", x: 19.5, y: -6.2, r: 5.5 }] }
  },
  l298n: {
    name: "Motor driver L298N",
    idPrefix: "l298",
    category: "outputs",
    description: "Dual H-bridge: runs two DC motors forwards and backwards (up to 2 A each, 5–35 V).",
    // 43 × 43 mm board with screw terminals.
    box: { x: -4, y: -16.4, w: 43 * MM, h: 43 * MM },
    mount: false,
    pins: [
      { id: "OUT1", label: "OUT1 (motor A)", x: -3, y: -12, role: "load-terminal" },
      { id: "OUT2", label: "OUT2 (motor A)", x: -3, y: -10, role: "load-terminal" },
      { id: "OUT3", label: "OUT3 (motor B)", x: 12, y: -12, role: "load-terminal" },
      { id: "OUT4", label: "OUT4 (motor B)", x: 12, y: -10, role: "load-terminal" },
      { id: "VS", label: "+12V (motor supply, 5–35 V)", x: -1, y: 0, role: "power-in" },
      { id: "GND", label: "GND", x: 1, y: 0, role: "ground" },
      { id: "5V", label: "+5V (out when the 5V jumper is on)", x: 3, y: 0, role: "power-out", regulated: 5, needsInput: "VS", maxCurrentmA: 400 },
      ...header(["ENA", "IN1", "IN2", "IN3", "IN4", "ENB"].map((id) => ({ id, label: id.startsWith("EN") ? `${id} (speed, PWM)` : id, role: "signal-in", pwm: id.startsWith("EN") }))
        , 5, 0)
    ],
    properties: [
      { key: "enaJumper", label: "ENA jumper fitted (full speed)", kind: "boolean", default: true },
      { key: "enbJumper", label: "ENB jumper fitted (full speed)", kind: "boolean", default: true }
    ],
    power: { min: 5, max: 35, typical: 9, currentmA: 36 },
    docs: {
      summary: "IN1 HIGH + IN2 LOW turns motor A one way, swapped turns it back, both the same stops it. Remove the ENA jumper and PWM the ENA pin for speed.",
      notes: ["It drops about 2 V, so a 6 V motor on a 6 V supply runs slow.", "Join its GND to the Arduino's GND.", "The +5V pin only gives 5 V out while the 5V jumper is on and the motor supply is 7–12 V."],
      url: "https://www.st.com/resource/en/datasheet/l298.pdf"
    },
    art: { kind: "module", pcb: "#b91c1c", label: "L298N", labelX: 4.5, labelY: -6.4, features: [{ shape: "heatsink", x: 1.5, y: -15.6, w: 6, h: 6.6 }, { shape: "terminal", x: -3.9, y: -13, w: 1.8, h: 4 }, { shape: "terminal", x: 11.1, y: -13, w: 1.8, h: 4 }, { shape: "terminal", x: -2, y: -1, w: 6, h: 1.8 }] }
  },
  "vibration-motor": {
    name: "Vibration motor module",
    idPrefix: "vib",
    category: "outputs",
    description: "Coin vibration motor with its own transistor: IN HIGH makes it buzz.",
    box: bottomBoard(21, 30, 3),
    pins: header(
      [
        { id: "GND", label: "GND", role: "ground" },
        { id: "VCC", label: "VCC (3.3–5 V)", role: "power-in" },
        { id: "IN", label: "IN (signal)", role: "signal-in" }
      ],
      0,
      0
    ),
    power: { min: 3, max: 5.5, typical: 5, currentmA: 80 },
    docs: { summary: "IN to a pin: HIGH vibrates, analogWrite() gives a gentler buzz. The motor current comes from VCC, not from the pin." },
    art: { kind: "module", pcb: "#1d4ed8", label: "VIBRATION", labelY: -3, features: [{ shape: "coin", x: 1, y: -7, r: 2 }] }
  },
  "servo-mg996r": {
    name: "Servo MG996R (metal gear)",
    idPrefix: "servo",
    category: "outputs",
    description: "Strong 180° servo. Needs its own 5–6 V supply: up to 2.5 A when stalled.",
    // 40.7 × 19.7 mm body, 54.5 mm across the mounting ears (top view).
    box: { x: -2.8, y: -13, w: 54.5 * MM, h: 13.5 },
    pins: [
      { id: "GND", label: "GND (brown)", x: 2, y: 0, role: "ground" },
      { id: "VCC", label: "V+ (red, 4.8–7.2 V)", x: 3, y: 0, role: "power-in" },
      { id: "SIG", label: "Signal (orange)", x: 4, y: 0, role: "signal-in", pwm: true }
    ],
    power: { min: 4.8, max: 7.2, typical: 6, currentmA: 2500 },
    docs: {
      summary: "Same signal as the SG90 (Servo library), but far more current: power it from a separate 5–6 V supply and join the grounds.",
      notes: ["Powering it from the Uno's 5V pin resets the board when the servo moves."]
    },
    art: { kind: "servo", model: "MG996R", scale: 1.75 }
  },

  /* ───────────── Sound and light ───────────── */
  "laser-module": {
    name: "Laser module KY-008",
    idPrefix: "laser",
    category: "outputs",
    description: "5 mW red laser diode. S HIGH switches it on.",
    box: bottomBoard(15, 18.5, 3),
    pins: header(
      [
        { id: "S", label: "S (signal, powers the laser)", role: "signal-in" },
        { id: "NC", label: "Middle (not connected)", role: "nc" },
        { id: "GND", label: "− (GND)", role: "ground" }
      ],
      0,
      0
    ),
    electrical: { currentmA: 30 },
    docs: {
      summary: "S to a pin: HIGH turns it on. The laser runs straight off the pin at about 30 mA — near an Uno pin's limit.",
      notes: ["Never point it at eyes, people or animals, even briefly.", "Drive it from a transistor if you'll use more than one."]
    },
    art: { kind: "module", pcb: "#111827", label: "KY-008", labelY: -2.1, features: [{ shape: "laser", x: 1, y: -6.4 }] }
  },
  "traffic-light": {
    name: "Traffic light LED module",
    idPrefix: "traffic",
    category: "outputs",
    description: "Red, yellow and green LEDs with built-in resistors, common GND.",
    box: bottomBoard(16, 56, 4),
    pins: header(
      [
        { id: "GND", label: "GND", role: "ground" },
        { id: "R", label: "R (red)", role: "signal-in" },
        { id: "Y", label: "Y (yellow)", role: "signal-in" },
        { id: "G", label: "G (green)", role: "signal-in" }
      ],
      0,
      0
    ),
    electrical: { seriesOhms: 330 },
    docs: { summary: "Each colour pin to a digital pin, GND to GND. HIGH lights that colour; the resistors are already on the board." },
    art: { kind: "module", pcb: "#111827", label: "", features: [{ shape: "lamp", x: 1.5, y: -18.6, r: 1.9, color: "red" }, { shape: "lamp", x: 1.5, y: -13.4, r: 1.9, color: "yellow" }, { shape: "lamp", x: 1.5, y: -8.2, r: 1.9, color: "green" }] }
  },

  /* ───────────── Basic parts ───────────── */
  "pnp-transistor": {
    name: "PNP transistor (2N3906)",
    idPrefix: "q",
    category: "basic",
    description: "Switches a load on the high side. Pins E-B-C, flat side facing you.",
    box: { x: -0.6, y: -1.4, w: 3.2, h: 3.9 },
    pins: [
      { id: "e", label: "Emitter (E)", x: 0, y: 2, role: "passive" },
      { id: "b", label: "Base (B)", x: 1, y: 2, role: "passive" },
      { id: "c", label: "Collector (C)", x: 2, y: 2, role: "passive" }
    ],
    electrical: { maxCurrentmA: 200 },
    docs: {
      summary: "Emitter to the + supply, load from collector to GND, base through 1 kΩ to a pin. The pin going LOW turns it on.",
      notes: ["The base must go close to the emitter voltage to turn it off — a 3.3 V pin can't fully turn off a PNP on 5 V."],
      url: "https://www.onsemi.com/download/data-sheet/pdf/2n3906-d.pdf"
    },
    art: { kind: "to92", label: "3906" }
  },
  "mosfet-n": {
    name: "N-MOSFET (IRLZ44N, logic level)",
    idPrefix: "fet",
    category: "basic",
    description: "Switches big loads (motors, LED strips) from a 5 V or 3.3 V pin. Pins G-D-S.",
    box: { x: -1.2, y: -6.6, w: 4.4, h: 7 },
    pins: [
      { id: "G", label: "Gate (G)", x: 0, y: 0, role: "passive" },
      { id: "D", label: "Drain (D)", x: 1, y: 0, role: "passive" },
      { id: "S", label: "Source (S)", x: 2, y: 0, role: "passive" }
    ],
    electrical: { maxCurrentmA: 10000, vth: 2, rdsOn: 0.025 },
    docs: {
      summary: "Source to GND, load between + and drain, gate to a pin through 100–220 Ω, plus 10 kΩ from gate to GND so it stays off at reset.",
      notes: ["Add a diode across motors and relay coils.", "A logic-level part like the IRLZ44N turns fully on at 5 V on the gate; the IRF540 doesn't."],
      url: "https://www.infineon.com/dgdl/irlz44npbf.pdf?fileId=5546d462533600a40153567217c32725"
    },
    art: { kind: "to220", label: "IRLZ44N" }
  },
  "zener-diode": {
    name: "Zener diode",
    idPrefix: "dz",
    category: "basic",
    description: "Conducts backwards above its zener voltage. Used to clamp or make a simple reference.",
    box: { x: -0.4, y: -0.7, w: 4.8, h: 1.4 },
    pins: [
      { id: "anode", label: "Anode", x: 0, y: 0, role: "passive", polarity: "+" },
      { id: "cathode", label: "Cathode (band)", x: 4, y: 0, role: "passive", polarity: "-" }
    ],
    properties: [{ key: "voltage", label: "Zener voltage", kind: "select", options: ["3.3", "5.1", "12"], optionLabels: { 3.3: "3.3 V (1N4728A)", 5.1: "5.1 V (1N4733A)", 12: "12 V (1N4742A)" }, default: "5.1" }],
    electrical: { maxPowerW: 1 },
    docs: { summary: "Cathode (band) to the higher voltage, always with a series resistor. It holds about its zener voltage across it once enough current flows." },
    art: { kind: "diode", body: "#f59e0b", band: "#111827" }
  },
  "regulator-7805": {
    name: "5 V regulator (7805)",
    idPrefix: "reg",
    category: "power",
    description: "Turns 7–25 V into a steady 5 V (up to about 1 A with a heatsink). Pins IN-GND-OUT.",
    box: { x: -1.2, y: -6.6, w: 4.4, h: 7 },
    pins: [
      { id: "VIN", label: "IN (7–25 V)", x: 0, y: 0, role: "power-in" },
      { id: "GND", label: "GND", x: 1, y: 0, role: "ground" },
      { id: "VOUT", label: "OUT (5 V)", x: 2, y: 0, role: "power-out", regulated: 5, needsInput: "VIN", maxCurrentmA: 1000 }
    ],
    power: { min: 7, max: 25, typical: 9, currentmA: 5 },
    electrical: { dropout: 2 },
    docs: {
      summary: "Put 0.33 µF on the input and 0.1 µF on the output. It needs at least 7 V in; the extra voltage turns into heat.",
      notes: ["Heat = (Vin − 5 V) × current. 12 V in at 300 mA is 2.1 W — it needs a heatsink."],
      url: "https://www.ti.com/lit/ds/symlink/lm340.pdf"
    },
    art: { kind: "to220", label: "7805" }
  },
  "shift-register-595": {
    name: "Shift register 74HC595",
    idPrefix: "sr",
    category: "basic",
    description: "Turns 3 pins into 8 outputs. Chain them for more.",
    // DIP-16, rows 0.3″ apart: pin 1 bottom-left, pin 16 above it.
    box: { x: -0.8, y: -0.5, w: 8.6, h: 4 },
    pins: [
      ...header(
        [
          { id: "QB", label: "QB (pin 1)", role: "signal-out", level: "vcc" },
          { id: "QC", label: "QC (pin 2)", role: "signal-out", level: "vcc" },
          { id: "QD", label: "QD (pin 3)", role: "signal-out", level: "vcc" },
          { id: "QE", label: "QE (pin 4)", role: "signal-out", level: "vcc" },
          { id: "QF", label: "QF (pin 5)", role: "signal-out", level: "vcc" },
          { id: "QG", label: "QG (pin 6)", role: "signal-out", level: "vcc" },
          { id: "QH", label: "QH (pin 7)", role: "signal-out", level: "vcc" },
          { id: "GND", label: "GND (pin 8)", role: "ground" }
        ],
        0,
        3
      ),
      ...header(
        [
          { id: "VCC", label: "VCC (pin 16, 2–6 V)", role: "power-in" },
          { id: "QA", label: "QA (pin 15)", role: "signal-out", level: "vcc" },
          { id: "SER", label: "SER / DS (pin 14, data)", role: "signal-in" },
          { id: "OE", label: "OE (pin 13, LOW = outputs on)", role: "signal-in" },
          { id: "RCLK", label: "RCLK / ST_CP (pin 12, latch)", role: "signal-in" },
          { id: "SRCLK", label: "SRCLK / SH_CP (pin 11, clock)", role: "signal-in" },
          { id: "SRCLR", label: "SRCLR / MR (pin 10, HIGH = run)", role: "signal-in" },
          { id: "QH2", label: "QH′ (pin 9, to the next chip)", role: "signal-out", level: "vcc" }
        ],
        0,
        0
      )
    ],
    power: { min: 2, max: 6, typical: 5, currentmA: 0.1 },
    electrical: { maxCurrentmA: 35, totalCurrentmA: 70 },
    docs: {
      summary: "shiftOut(dataPin, clockPin, MSBFIRST, value) then pulse the latch: the 8 outputs change together. Tie OE to GND and SRCLR to 5 V.",
      notes: ["Each output can give about 6 mA comfortably and 70 mA for the whole chip — use 470 Ω–1 kΩ for LEDs, or a driver for bigger loads.", "Notch facing left: pin 1 is bottom-left."],
      url: "https://www.ti.com/lit/ds/symlink/sn74hc595.pdf"
    },
    art: { kind: "dip", label: "74HC595" }
  },
  "optocoupler-pc817": {
    name: "Optocoupler PC817",
    idPrefix: "opto",
    category: "basic",
    description: "An LED and a phototransistor in one package: switches a separate circuit with light.",
    box: { x: -0.8, y: -0.5, w: 2.6, h: 4 },
    pins: [
      { id: "A", label: "Anode (pin 1)", x: 0, y: 3, role: "passive", polarity: "+" },
      { id: "K", label: "Cathode (pin 2)", x: 1, y: 3, role: "passive", polarity: "-" },
      { id: "E", label: "Emitter (pin 3)", x: 1, y: 0, role: "passive" },
      { id: "C", label: "Collector (pin 4)", x: 0, y: 0, role: "passive" }
    ],
    electrical: { maxCurrentmA: 50, ctr: 1 },
    docs: { summary: "Drive the LED side like any LED (about 5–10 mA through a resistor). The transistor side then pulls its collector down — it works even with separate grounds.", url: "https://www.farnell.com/datasheets/73758.pdf" },
    art: { kind: "dip", label: "PC817" }
  },

  /* ───────────── Power ───────────── */
  "battery-9v": {
    name: "9 V battery",
    idPrefix: "bat",
    category: "power",
    description: "PP3 battery with a snap clip. Small capacity: fine for a sensor, poor for motors.",
    box: { x: -2.5, y: -19.5, w: 26.5 * MM, h: 48.5 * MM + 0.4 },
    pins: [
      { id: "plus", label: "+ (red)", x: 0, y: 0, role: "power-out", voltage: 9, maxCurrentmA: 300 },
      { id: "minus", label: "− (black)", x: 2, y: 0, role: "ground" }
    ],
    electrical: { internalOhms: 1.7 },
    docs: { summary: "About 9 V new, 7 V when nearly empty. Its internal resistance (about 1.5–2 Ω) makes the voltage sag under heavy load." },
    art: { kind: "battery-pack", label: "9V", color: "#111827", w: 26.5, h: 48.5 }
  },
  "battery-aa4": {
    name: "Battery holder 4 × AA",
    idPrefix: "bat",
    category: "power",
    description: "Four AA cells in series: about 6 V (4.8 V with rechargeables).",
    box: { x: -6, y: -24.3, w: 62 * MM, h: 24.8 },
    pins: [
      { id: "plus", label: "+ (red)", x: 0, y: 0, role: "power-out", voltage: 6, maxCurrentmA: 2000 },
      { id: "minus", label: "− (black)", x: 2, y: 0, role: "ground" }
    ],
    electrical: { internalOhms: 0.6 },
    docs: { summary: "A good supply for small motors and servos. Use it through a regulator for 5 V logic." },
    art: { kind: "battery-pack", label: "4 × AA", color: "#1f2937", w: 62, h: 58 }
  },
  "battery-18650": {
    name: "Li-ion cell 18650 (holder)",
    idPrefix: "bat",
    category: "power",
    description: "One 3.7 V lithium-ion cell (4.2 V full, 3.0 V empty).",
    box: { x: -2.5, y: -31.5, w: 21 * MM, h: 32 },
    pins: [
      { id: "plus", label: "+ (red)", x: 0, y: 0, role: "power-out", voltage: 3.7, maxCurrentmA: 3000 },
      { id: "minus", label: "− (black)", x: 2, y: 0, role: "ground" }
    ],
    electrical: { internalOhms: 0.1 },
    docs: {
      summary: "Can give several amps. Use a cell with protection, and a proper Li-ion charger module (TP4056).",
      notes: ["Short circuits can make a Li-ion cell overheat or catch fire. Never puncture or crush it."]
    },
    art: { kind: "battery-pack", label: "18650", color: "#1d4ed8", w: 21, h: 77 }
  },
  "buck-lm2596": {
    name: "Buck converter LM2596",
    idPrefix: "buck",
    category: "power",
    description: "Steps a higher voltage (4.5–40 V) down to a lower one, set with its trimmer. Up to 2 A.",
    // 43 × 21 mm board; IN pads on the left, OUT pads on the right.
    box: { x: -1.2, y: -7.4, w: 43 * MM, h: 21 * MM },
    pins: [
      { id: "INP", label: "IN+ (4.5–40 V)", x: 0, y: -6, role: "power-in" },
      { id: "INM", label: "IN− (GND)", x: 0, y: -1, role: "ground" },
      { id: "OUTP", label: "OUT+", x: 15, y: -6, role: "power-out", regulatedProperty: "vout", needsInput: "INP", maxCurrentmA: 2000 },
      { id: "OUTM", label: "OUT− (GND)", x: 15, y: -1, role: "ground" }
    ],
    buses: [["INM", "OUTM"]],
    properties: [{ key: "vout", label: "Output voltage (V)", kind: "number", min: 1.25, max: 30, step: 0.05, default: 5, presets: [3.3, 5, 9, 12] }],
    power: { min: 4.5, max: 40, typical: 12, currentmA: 5 },
    electrical: { dropout: 1.5, efficiency: 0.85 },
    docs: {
      summary: "Measure OUT with a multimeter and turn the trimmer before connecting anything: new boards often come set to the full input voltage.",
      notes: ["Unlike a 7805 it stays cool: about 85 % of the power reaches the output.", "The input must be at least 1.5 V above the output."],
      url: "https://www.ti.com/lit/ds/symlink/lm2596.pdf"
    },
    art: { kind: "module", pcb: "#1d4ed8", label: "LM2596", labelX: 9.6, labelY: -5.6, features: [{ shape: "coil", x: 4, y: -3.8, r: 2.6 }, { shape: "chip", x: 8, y: -3.4, w: 2.4, h: 2 }, { shape: "trimmer", x: 11.4, y: -6.6 }] }
  }
};
