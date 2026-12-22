/** Waveforms measured on the virtual board's pins: rounding, change detection and labels. No dependencies. */

const q = (x, step) => Math.round(x / step) * step;

/** Waveform rounded so small jitter doesn't redraw the bench. */
export function roundWave(w) {
  if (!w) return null;
  const f = w.freq >= 100 ? q(w.freq, w.freq >= 1000 ? 10 : 1) : q(w.freq, 0.5);
  return { duty: q(w.duty, 0.02), freq: f, pulseUs: q(w.pulseUs, 10) };
}

/** A short string that changes only when a pin's state visibly changes. */
export function pinsSignature(pins) {
  let s = "";
  for (const [pin, p] of Object.entries(pins)) {
    const w = roundWave(p.wave);
    s += `${pin}:${p.mode}${w ? `~${w.duty}/${w.freq}/${w.pulseUs}` : ""};`;
  }
  return s;
}

/** Arduino's own analogWrite() frequencies on the Uno / Nano. */
const PWM_HZ = [490, 977];

/** How a waveform on a pin reads to a person: servo pulses, a tone, or PWM. */
export function waveLabel(w) {
  if (!w) return "";
  if (w.freq >= 30 && w.freq <= 400 && w.pulseUs >= 400 && w.pulseUs <= 2700 && w.duty < 0.2) return `pulses ${Math.round(w.pulseUs)} µs at ${w.freq} Hz`;
  const pwm = PWM_HZ.some((f) => Math.abs(w.freq - f) <= 2);
  if (!pwm && w.duty >= 0.45 && w.duty <= 0.55) return `tone ${Math.round(w.freq)} Hz`;
  return `PWM ${Math.round(w.duty * 100)}% at ${Math.round(w.freq)} Hz`;
}

