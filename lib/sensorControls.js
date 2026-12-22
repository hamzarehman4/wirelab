/**
 * What a student can set on sensors that the running sketch reads over a data protocol
 * (the DC estimate's simple inputs — button, pot, LDR, LM35 — live in dc.js defaultControl).
 * One list for the Run panel, the bench controls and the emulated devices.
 */
export const SENSOR_CONTROLS = Object.freeze({
  dht22: [
    { key: "tempC", label: "Temperature", unit: "°C", min: -40, max: 80, step: 0.1, default: 25 },
    { key: "humidity", label: "Humidity", unit: "%", min: 0, max: 100, step: 1, default: 50 }
  ],
  bmp280: [
    { key: "tempC", label: "Temperature", unit: "°C", min: -40, max: 85, step: 0.1, default: 25 },
    { key: "pressureHpa", label: "Pressure", unit: "hPa", min: 300, max: 1100, step: 0.5, default: 1013.25 }
  ],
  "hc-sr04": [{ key: "distanceCm", label: "Distance", unit: "cm", min: 1, max: 450, step: 1, default: 50, note: "2–400 cm in range; beyond that the module times out" }],
  // Wave 1 (Phase 2). Analog modules: the estimate turns these into a voltage on AO / DO.
  "soil-moisture": [{ key: "moisture", label: "Soil moisture", unit: "%", min: 0, max: 100, step: 1, default: 30 }],
  "water-level": [{ key: "depth", label: "Under water", unit: "%", min: 0, max: 100, step: 1, default: 0 }],
  "rain-sensor": [{ key: "wetness", label: "Water on the plate", unit: "%", min: 0, max: 100, step: 1, default: 0 }],
  "flame-sensor": [{ key: "flame", label: "Flame strength", unit: "%", min: 0, max: 100, step: 1, default: 0 }],
  "mq2-gas": [{ key: "gas", label: "Gas / smoke", unit: "%", min: 0, max: 100, step: 1, default: 5 }],
  "sound-sensor": [{ key: "loudness", label: "Loudness", unit: "%", min: 0, max: 100, step: 1, default: 10 }],
  // Wave 1 sensors the sketch reads over a bus (1-Wire, I²C).
  ds18b20: [{ key: "tempC", label: "Temperature", unit: "°C", min: -55, max: 125, step: 0.5, default: 22 }],
  bh1750: [{ key: "lux", label: "Light", unit: "lx", min: 0, max: 50000, step: 10, default: 300 }],
  mpu6050: [
    { key: "tiltX", label: "Tilt forward / back", unit: "°", min: -90, max: 90, step: 1, default: 0 },
    { key: "tiltY", label: "Tilt left / right", unit: "°", min: -90, max: 90, step: 1, default: 0 },
    { key: "spin", label: "Turning (about Z)", unit: "°/s", min: -250, max: 250, step: 5, default: 0 },
    { key: "tempC", label: "Temperature", unit: "°C", min: -40, max: 85, step: 0.5, default: 25 }
  ],
  vl53l0x: [{ key: "distanceMm", label: "Distance", unit: "mm", min: 0, max: 2200, step: 5, default: 300, note: "about 30–2000 mm in range" }]
});

/** How a slider value reads ("out of range" past what the module can measure). */
export function sensorValueText(type, key, value, unit) {
  if (key === "distanceCm" && (value < 2 || value > 400)) return "out of range";
  if (key === "distanceMm" && (value < 30 || value > 2000)) return "out of range";
  return `${value} ${unit}`;
}

/** Default values for a sensor type, or undefined for types without data-protocol controls. */
export function sensorDefaults(type) {
  const spec = SENSOR_CONTROLS[type];
  if (!spec) return undefined;
  return Object.fromEntries(spec.map((s) => [s.key, s.default]));
}

/** The stored value merged over the defaults (old projects and partial values stay valid). */
export function sensorValues(type, stored) {
  const d = sensorDefaults(type);
  if (!d) return undefined;
  const out = { ...d };
  for (const s of SENSOR_CONTROLS[type]) {
    const v = Number(stored?.[s.key]);
    if (Number.isFinite(v)) out[s.key] = Math.min(s.max, Math.max(s.min, v));
  }
  return out;
}
