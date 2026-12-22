/**
 * Names people use for the parts on the bench: "LED 1 (red)", "Resistor 220 Ω", "Arduino Uno".
 * A label the student typed always wins. Parts of the same kind are numbered in the order they were
 * added, and only when there is more than one. Internal ids ("led1") stay out of the wording except
 * in the Advanced level.
 */
import { getComponentDef } from "./components.js";
import { parsePinRef } from "./schema.js";

const SHORT = {
  "esp32-devkit": "ESP32",
  "arduino-uno": "Arduino Uno",
  "arduino-nano": "Arduino Nano",
  led: "LED",
  "rgb-led": "RGB LED",
  resistor: "Resistor",
  capacitor: "Capacitor",
  "capacitor-electrolytic": "Capacitor",
  diode: "Diode",
  "npn-transistor": "Transistor",
  "push-button": "Button",
  "slide-switch": "Switch",
  potentiometer: "Potentiometer",
  buzzer: "Buzzer",
  "hc-sr04": "Ultrasonic sensor",
  dht22: "DHT22",
  ldr: "Light sensor",
  bmp280: "BMP280",
  pir: "Motion sensor",
  "ir-sensor": "IR sensor",
  lm35: "LM35",
  servo: "Servo",
  "dc-motor": "Motor",
  relay: "Relay",
  oled: "OLED",
  lcd: "LCD",
  "led-strip": "LED strip",
  "usb-power": "USB power",
  battery: "Battery",
  "breadboard-psu": "Power supply",
  "regulator-3v3": "3.3 V regulator",
  "breadboard-full": "Breadboard",
  "breadboard-half": "Breadboard",
  "keypad-4x4": "Keypad",
  "rotary-encoder": "Encoder",
  joystick: "Joystick",
  "touch-ttp223": "Touch sensor",
  "tilt-switch": "Tilt switch",
  "reed-switch": "Reed switch",
  "slide-pot": "Slide pot",
  "sound-sensor": "Sound sensor",
  "soil-moisture": "Soil sensor",
  "water-level": "Water sensor",
  "rain-sensor": "Rain sensor",
  "flame-sensor": "Flame sensor",
  "mq2-gas": "Gas sensor",
  ds18b20: "DS18B20",
  bh1750: "BH1750",
  mpu6050: "MPU6050",
  vl53l0x: "VL53L0X",
  "ir-receiver": "IR receiver",
  ds3231: "Clock (DS3231)",
  "seven-segment": "7-segment",
  tm1637: "4-digit display",
  "max7219-matrix": "LED matrix",
  "lcd-parallel": "LCD",
  "stepper-28byj48": "Stepper",
  l298n: "Motor driver",
  "vibration-motor": "Vibration motor",
  "servo-mg996r": "Servo MG996R",
  "laser-module": "Laser",
  "traffic-light": "Traffic light",
  "pnp-transistor": "PNP transistor",
  "mosfet-n": "MOSFET",
  "zener-diode": "Zener diode",
  "regulator-7805": "7805 regulator",
  "shift-register-595": "Shift register",
  "optocoupler-pc817": "Optocoupler",
  "battery-9v": "9 V battery",
  "battery-aa4": "AA battery pack",
  "battery-18650": "Li-ion cell",
  "buck-lm2596": "Buck converter"
};

/** "220 Ω", "10 kΩ", "1 MΩ". */
export function formatOhms(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  if (n >= 1e6) return `${+(n / 1e6).toFixed(2)} MΩ`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(2)} kΩ`;
  return `${+n.toFixed(1)} Ω`;
}

/** "0.1 µF", "100 µF". */
function formatFarads(uf) {
  const n = Number(uf);
  if (!Number.isFinite(n)) return "";
  return n < 1 ? `${+(n * 1000).toFixed(1)} nF` : `${+n.toFixed(1)} µF`;
}

/** What tells two parts of one kind apart, from their settings ("red", "220 Ω"). */
function detailOf(comp) {
  const p = comp.properties || {};
  switch (comp.type) {
    case "led":
      return p.color || "red";
    case "resistor":
      return formatOhms(p.resistance ?? 220);
    case "potentiometer":
      return formatOhms(p.resistance ?? 10000);
    case "capacitor":
    case "capacitor-electrolytic":
      return formatFarads(p.capacitance ?? (comp.type === "capacitor" ? 0.1 : 100));
    case "buzzer":
      return p.kind === "passive" ? "passive" : "";
    case "battery":
      return p.voltage ? `${p.voltage} V` : "";
    case "zener-diode":
      return `${p.voltage || "5.1"} V`;
    case "buck-lm2596":
      return `${p.vout ?? 5} V out`;
    case "slide-pot":
      return formatOhms(p.resistance ?? 10000);
    default:
      return "";
  }
}

const cache = new WeakMap();

/** id → name for every part in the circuit (cached per circuit object). */
export function partNames(circuit) {
  const hit = cache.get(circuit);
  if (hit) return hit;
  const count = new Map();
  for (const c of circuit.components) {
    const k = SHORT[c.type] || c.type;
    count.set(k, (count.get(k) || 0) + 1);
  }
  const seen = new Map();
  const out = new Map();
  for (const c of circuit.components) {
    if (c.label) {
      out.set(c.id, c.label);
      continue;
    }
    const k = SHORT[c.type] || getComponentDef(c.type)?.name || c.type;
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    const base = count.get(k) > 1 ? `${k} ${n}` : k;
    const d = detailOf(c);
    // LEDs read best as "LED 1 (red)"; values follow directly ("Resistor 220 Ω").
    out.set(c.id, d ? (c.type === "led" || c.type === "buzzer" ? `${base} (${d})` : `${base} ${d}`) : base);
  }
  cache.set(circuit, out);
  return out;
}

/**
 * The name for one part. `withId` adds the internal id for the Advanced level ("LED 1 (red) · led1").
 * @param {any} circuit
 * @param {string | { id: string }} part
 */
export function partName(circuit, part, { withId = false } = {}) {
  const id = typeof part === "string" ? part : part?.id;
  const name = (circuit && partNames(circuit).get(id)) || id || "";
  return withId && id && name !== id ? `${name} · ${id}` : name;
}

/** What a kind of part is called when there is no particular one yet: "Button", "LED". */
export const kindName = (type) => SHORT[type] || getComponentDef(type)?.name || type;

/** "Arduino Uno · D9": one pin, in words. */
export function pinName(circuit, ref) {
  const r = parsePinRef(ref);
  const comp = circuit.components.find((c) => c.id === r?.inst);
  const pin = getComponentDef(comp?.type)?.pinById.get(r?.pin);
  return `${comp ? partName(circuit, comp) : r?.inst} · ${pin ? pin.label.split(" (")[0] : r?.pin}`;
}
