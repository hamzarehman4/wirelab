/**
 * How far the Lab can bring each part to life, shown on its library card and in the Inspector:
 *   runs      — reacts to a sketch running on the virtual Uno / Nano (lights, turns, answers, prints);
 *   estimated — voltages and currents are estimated when you press Start; it has no code behaviour;
 *   visual    — placed and wired only; it carries connections but there is nothing to simulate.
 * Keep this list in step with what lib/dc.js and lib/avr/devices actually model.
 */
const RUNS = new Set([
  "arduino-uno",
  "arduino-nano",
  "led",
  "rgb-led",
  "buzzer",
  "servo",
  "push-button",
  "slide-switch",
  "potentiometer",
  "ldr",
  "pir",
  "ir-sensor",
  "lm35",
  "hc-sr04",
  "dht22",
  "bmp280",
  "oled",
  "lcd",
  "led-strip",
  "relay",
  "dc-motor",
  // Wave 1: inputs the sketch reads, modules that answer it, outputs it drives.
  "keypad-4x4",
  "rotary-encoder",
  "joystick",
  "touch-ttp223",
  "tilt-switch",
  "reed-switch",
  "slide-pot",
  "sound-sensor",
  "soil-moisture",
  "water-level",
  "rain-sensor",
  "flame-sensor",
  "mq2-gas",
  "ds18b20",
  "bh1750",
  "mpu6050",
  "vl53l0x",
  "ir-receiver",
  "ds3231",
  "seven-segment",
  "tm1637",
  "max7219-matrix",
  "lcd-parallel",
  "stepper-28byj48",
  "l298n",
  "vibration-motor",
  "servo-mg996r",
  "laser-module",
  "traffic-light",
  "pnp-transistor",
  "mosfet-n",
  "shift-register-595",
  "optocoupler-pc817"
]);
const VISUAL = new Set(["breadboard-full", "breadboard-half"]);

export const SUPPORT = Object.freeze({
  runs: { id: "runs", label: "Runs", detail: "Works with your sketch when you press Start on an Uno or Nano." },
  estimated: { id: "estimated", label: "Estimated", detail: "Its voltages and currents are estimated when you press Start. It has no code behaviour of its own." },
  visual: { id: "visual", label: "Visual", detail: "Joins parts together. There is nothing on it to simulate." }
});

const BOARD_NOTE = { "esp32-devkit": "Its wiring and voltages are estimated. Running ESP32 code on screen comes later; for now, download the sketch and upload it with the Arduino IDE." };

/** @returns {{ id: string, label: string, detail: string }} */
export function partSupport(type) {
  if (RUNS.has(type)) return SUPPORT.runs;
  if (VISUAL.has(type)) return SUPPORT.visual;
  return BOARD_NOTE[type] ? { ...SUPPORT.estimated, detail: BOARD_NOTE[type] } : SUPPORT.estimated;
}
