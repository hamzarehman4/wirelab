/**
 * Connects the running virtual board to the circuit's DC estimate.
 *
 *   chip → circuit: runPins() turns the chip's pin states into Simulate pin modes, and the measured
 *                   waveforms (PWM, servo pulses, tone) that adjust part readings in applyRun();
 *   circuit → chip: chipInputs() turns the estimate's input-pin levels and voltages into what the
 *                   chip reads with digitalRead() / analogRead().
 *
 * No React, no DOM, no emulator: used by the page and the tests (the chip itself runs in worker.js).
 */
import { attachedTo } from "../codeLink.js";
import { LED_LIMITS } from "../dc.js";
import { AVR_PIN_MAP } from "./pins.js";
import { roundWave } from "./wave.js";

export { pinsSignature, roundWave, waveLabel } from "./wave.js";

/** Shown while a sketch runs: what is emulated and what is only estimated. */
export const RUN_DISCLAIMER =
  "Your compiled sketch runs on an emulated ATmega328P (the Uno / Nano chip), with real timing. Modules with a chip — displays, I²C and 1-Wire sensors, keypads, encoders, remotes, shift registers, steppers — answer it the way the real ones do. The voltages and currents around it are estimated from simple part models — not a measurement.";

/**
 * Chip pin states → Simulate inputs for one board on the bench.
 * @returns {{ modes: Record<string, string>, waves: Record<string, { duty: number, freq: number, pulseUs: number }> }}
 */
export function runPins(pins, boardInst) {
  const modes = {};
  const waves = {};
  if (!boardInst) return { modes, waves };
  for (const [pin, p] of Object.entries(pins || {})) {
    const ref = `${boardInst}.${pin}`;
    modes[ref] = p.mode;
    const w = roundWave(p.wave);
    if (w) waves[ref] = w;
  }
  return { modes, waves };
}

/**
 * The estimate's input levels → what the chip reads.
 * Digital: HIGH → true, LOW → false, floating → null (the chip then reads its own pull-up).
 * Analog: the estimated voltage on A0–A7 (0 when nothing is connected).
 */
export function chipInputs(dc, boardInst, logicVoltage = 5) {
  const digital = {};
  const analog = {};
  if (!dc?.pins || !boardInst) return { digital, analog };
  for (const [pin, m] of Object.entries(AVR_PIN_MAP)) {
    const p = dc.pins[`${boardInst}.${pin}`];
    if (!p) continue;
    if (m.adc !== undefined) analog[pin] = p.floating || p.volts === null ? 0 : Math.max(0, p.volts);
    if (!m.port || !["input", "pullup", "pulldown"].includes(p.mode)) continue;
    if (p.logic === "HIGH") digital[pin] = true;
    else if (p.logic === "LOW") digital[pin] = false;
    else if (p.logic === "undefined") digital[pin] = (p.volts ?? 0) >= logicVoltage / 2;
    else digital[pin] = null;
  }
  return { digital, analog };
}

/** Servo library defaults: 544 µs = 0°, 2400 µs = 180°. */
export function servoAngle(pulseUs) {
  if (!(pulseUs >= 400 && pulseUs <= 2700)) return null;
  return Math.round(Math.min(180, Math.max(0, ((pulseUs - 544) / (2400 - 544)) * 180)));
}

const brightness = (i) => (i < LED_LIMITS.visiblemA / 1000 ? 0 : Math.min(1, 0.12 + 0.88 * Math.sqrt(i / (LED_LIMITS.ratedmA / 1000))));

/**
 * Adjust part readings for pins that carry a waveform: an LED on a PWM pin glows at its average
 * current, a servo shows the angle its pulses ask for, a passive buzzer shows the tone. The DC
 * estimate itself was solved with those pins HIGH. Returns a new result (the input isn't changed).
 */
export function applyRun(dc, { circuit, netlist, waves }) {
  if (!dc?.ok || !waves || !Object.keys(waves).length) return dc;
  const parts = { ...dc.parts };
  const touch = (id) => (parts[id] = parts[id] === dc.parts[id] ? { ...dc.parts[id] } : parts[id]);
  for (const [ref, w] of Object.entries(waves)) {
    for (const a of attachedTo(circuit, netlist, ref)) {
      const r0 = dc.parts[a.inst];
      if (!r0) continue;
      if (a.type === "led" && r0.current > 0) {
        const r = touch(a.inst);
        r.peak = r0.current;
        r.current = r0.current * w.duty;
        r.brightness = brightness(r.current);
        r.pwm = w.duty;
      } else if (a.type === "rgb-led" && r0.channels?.[a.pin]?.current > 0) {
        const r = touch(a.inst);
        const ch = { ...r0.channels[a.pin] };
        ch.peak = ch.current;
        ch.current *= w.duty;
        ch.brightness = brightness(ch.current);
        ch.pwm = w.duty;
        r.channels = { ...(r.channels || r0.channels), [a.pin]: ch };
        r.brightness = Math.max(...Object.values(r.channels).map((c) => c.brightness));
      } else if ((a.type === "servo" || a.type === "servo-mg996r") && a.pin === "SIG") {
        const r = touch(a.inst);
        r.pulseUs = w.pulseUs;
        r.angle = w.freq >= 30 && w.freq <= 400 ? servoAngle(w.pulseUs) : null;
      } else if (a.type === "buzzer") {
        const r = touch(a.inst);
        r.tone = Math.round(w.freq);
        r.sounding = w.freq >= 20 && w.freq <= 20000;
      } else if (a.type === "dc-motor" && typeof r0.speed === "number") {
        touch(a.inst).speed = r0.speed * w.duty;
      } else if (a.type === "vibration-motor" && a.pin === "IN" && r0.vibrating) {
        const r = touch(a.inst);
        r.speed = w.duty;
        r.pwm = w.duty;
      } else if (a.type === "laser-module" && a.pin === "S" && r0.on) {
        const r = touch(a.inst);
        r.current = r0.current * w.duty;
        r.pwm = w.duty;
      } else if (a.type === "l298n" && /^(ENA|ENB|IN[1-4])$/.test(a.pin)) {
        // PWM on a bridge's enable or input pin sets that motor's average speed.
        const bridge = a.pin === "ENA" || a.pin === "IN1" || a.pin === "IN2" ? "A" : "B";
        const r = touch(a.inst);
        r.duty = { ...(r.duty || r0.duty || {}), [bridge]: Math.min(r.duty?.[bridge] ?? 1, w.duty) };
      }
    }
  }
  // Motors on an L298N output follow its bridge's duty.
  for (const [id, r] of Object.entries(parts)) {
    if (r.type !== "l298n" || !r.duty) continue;
    for (const [bridge, outs] of [["A", ["OUT1", "OUT2"]], ["B", ["OUT3", "OUT4"]]]) {
      const duty = r.duty[bridge];
      if (duty === undefined) continue;
      for (const out of outs) {
        for (const a of attachedTo(circuit, netlist, `${id}.${out}`)) {
          const m = parts[a.inst];
          if (a.type !== "dc-motor" || typeof m?.speed !== "number" || m.pwmFromDriver) continue;
          parts[a.inst] = { ...m, speed: m.speed * duty, pwm: duty, pwmFromDriver: true };
        }
      }
    }
  }
  return { ...dc, parts };
}

/**
 * What emulated modules show (OLED pixels, LCD text, strip colours) → `screen` on their part
 * readings, so the 2D and 3D benches draw it. Returns a new result (the input isn't changed).
 */
export function withScreens(dc, screens) {
  if (!dc?.parts || !screens || !Object.keys(screens).length) return dc;
  const parts = { ...dc.parts };
  for (const [id, screen] of Object.entries(screens)) if (parts[id]) parts[id] = { ...parts[id], screen };
  return { ...dc, parts };
}
