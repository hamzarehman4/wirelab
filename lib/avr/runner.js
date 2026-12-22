/**
 * The virtual Uno / Nano: an ATmega328P from avr8js (MIT, Wokwi) running the compiled sketch.
 *
 * It only knows about the chip. The Lab connects it to the circuit:
 *   - pinStates() → each pin's mode (driving HIGH/LOW, input, input with pull-up) plus what was
 *     measured on it (PWM duty, pulse width, frequency), for the DC estimate;
 *   - setDigital() / setAnalog() → what the circuit puts on input pins (button → LOW, pot → 2.5 V).
 *
 * Time is simulated: 16 MHz CPU cycles. `runMs()` runs that much of the chip's time.
 */
import {
  AVRADC,
  AVRIOPort,
  AVRTWI,
  AVRTimer,
  AVRUSART,
  CPU,
  PinState,
  adcConfig,
  avrInstruction,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  twiConfig,
  usart0Config
} from "avr8js";
import { parseIntelHex } from "./hex.js";
import { AVR_PIN_MAP } from "./pins.js";

export { AVR_PIN_MAP };

export const AVR_HZ = 16_000_000;
const CYCLES_PER_MS = AVR_HZ / 1000;

/** A pin that changes faster than this is treated as a waveform (PWM, servo, tone), not a level. */
export const WAVE_MIN_HZ = 40;

/**
 * Read a pin's recent edges (cycle counts) as a waveform.
 * @param {{ level: boolean, lastChange: number, lastRise: number | null, lastPulse: number | null, period: number | null }} t
 * @param {number} now cycles
 * @returns {{ duty: number, freq: number, pulseUs: number } | null} null when the pin isn't toggling
 */
export function measureWave(t, now) {
  if (!t.period || t.lastRise === null) return null;
  const freq = AVR_HZ / t.period;
  if (freq < WAVE_MIN_HZ) return null;
  // Stale: no edge for a few periods (or 50 ms) → it has settled at a level.
  if (now - t.lastChange > Math.max(3 * t.period, 50 * CYCLES_PER_MS)) return null;
  const pulse = t.lastPulse ?? 0;
  const duty = Math.min(1, Math.max(0, pulse / t.period));
  return { duty, freq, pulseUs: pulse / (AVR_HZ / 1e6) };
}

export class AvrRunner {
  /**
   * @param {string} hex Intel HEX text from the compile service
   * @param {{ onSerial?: (text: string) => void }} [opts]
   */
  constructor(hex, opts = {}) {
    const flash = parseIntelHex(hex);
    this.cpu = new CPU(new Uint16Array(flash.buffer));
    this.timers = [timer0Config, timer1Config, timer2Config].map((c) => new AVRTimer(this.cpu, c));
    this.ports = { B: new AVRIOPort(this.cpu, portBConfig), C: new AVRIOPort(this.cpu, portCConfig), D: new AVRIOPort(this.cpu, portDConfig) };
    this.usart = new AVRUSART(this.cpu, usart0Config, AVR_HZ);
    this.adc = new AVRADC(this.cpu, adcConfig);
    this.onSerial = opts.onSerial || null;
    this.serialOut = "";
    this.rxQueue = [];
    this.inputs = {}; // pinId → boolean last set from the circuit
    this.driven = {}; // pinId → boolean a device (DHT22, HC-SR04 echo…) drives; wins over the circuit
    this.twi = new AVRTWI(this.cpu, twiConfig, AVR_HZ); // I²C: devices attach through lib/avr/devices

    this.usart.onByteTransmit = (b) => {
      const ch = String.fromCharCode(b);
      if (this.onSerial) this.onSerial(ch);
      else if (this.serialOut.length < 100_000) this.serialOut += ch;
    };

    // Edge tracking for every mapped digital pin.
    this.track = {};
    for (const [pin, m] of Object.entries(AVR_PIN_MAP)) {
      if (!m.port) continue;
      this.track[pin] = { port: m.port, bit: m.bit, pulled: false, level: false, lastChange: 0, lastRise: null, lastPulse: null, period: null, watchers: null, wOut: false, wLvl: false };
    }
    for (const [name, port] of Object.entries(this.ports)) {
      const pins = Object.entries(this.track).filter(([, t]) => t.port === name);
      const ddrAddr = port.portConfig.DDR;
      port.addListener((value) => {
        const now = this.cpu.cycles;
        // Inputs nothing in the circuit drives read their own pull-up: HIGH with INPUT_PULLUP, else LOW.
        const ddr = this.cpu.data[ddrAddr];
        for (const [pin, t] of pins) {
          if (t.watchers) {
            const out = Boolean(ddr & (1 << t.bit));
            const lvl = Boolean(value & (1 << t.bit));
            if (out !== t.wOut || lvl !== t.wLvl) {
              t.wOut = out;
              t.wLvl = lvl;
              for (const w of t.watchers) w(out, lvl, now);
            }
          }
          if (this.inputs[pin] !== undefined || this.driven[pin] !== undefined || ddr & (1 << t.bit)) continue;
          const pulled = Boolean(value & (1 << t.bit));
          if (t.pulled !== pulled) {
            t.pulled = pulled;
            port.setPin(t.bit, pulled);
          }
        }
        for (const [, t] of pins) {
          const high = Boolean(value & (1 << t.bit));
          if (high === t.level) continue;
          if (high) {
            if (t.lastRise !== null) t.period = now - t.lastRise;
            t.lastRise = now;
          } else if (t.lastRise !== null) {
            t.lastPulse = now - t.lastRise;
          }
          t.level = high;
          t.lastChange = now;
        }
      });
    }
  }

  /** Simulated time so far, in ms. */
  get timeMs() {
    return this.cpu.cycles / CYCLES_PER_MS;
  }

  /**
   * Serial speed the sketch set with Serial.begin() (null before that), as the standard rate it
   * asked for: the chip's real rate is a little off (9600 → 9615 on a 16 MHz Uno).
   */
  get baud() {
    if (!this.usart.rxEnable && !this.cpu.data[usart0Config.UCSRB]) return null;
    const real = this.usart.baudRate;
    const std = [300, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 31250, 38400, 57600, 74880, 115200, 230400, 250000, 500000, 1000000, 2000000].find((b) => Math.abs(real - b) / b < 0.035);
    return std || Math.round(real);
  }

  /** Run the chip for `ms` of its own time. */
  runMs(ms) {
    const { cpu } = this;
    const end = cpu.cycles + Math.round(ms * CYCLES_PER_MS);
    while (cpu.cycles < end) {
      const stop = Math.min(end, cpu.cycles + 4000);
      while (cpu.cycles < stop) {
        avrInstruction(cpu);
        cpu.tick();
      }
      if (this.rxQueue.length && !this.usart.rxBusy && this.usart.rxEnable) this.usart.writeByte(this.rxQueue.shift());
    }
  }

  /** Text typed into the Serial Monitor (delivered at the sketch's baud rate). */
  sendSerial(text) {
    for (const b of new TextEncoder().encode(text)) if (this.rxQueue.length < 4096) this.rxQueue.push(b);
  }

  /** Serial output collected since the last call (when no onSerial callback is set). */
  takeSerial() {
    const s = this.serialOut;
    this.serialOut = "";
    return s;
  }

  /**
   * What the circuit puts on an input pin: true = HIGH, false = LOW, null = nothing drives it (the
   * pin then reads its own pull-up: HIGH with INPUT_PULLUP, otherwise LOW).
   */
  setDigital(pin, high) {
    const m = AVR_PIN_MAP[pin];
    if (!m?.port) return;
    const port = this.ports[m.port];
    if (this.driven[pin] !== undefined) {
      // A device drives this pin right now; remember the circuit's level for when it lets go.
      if (high === null || high === undefined) delete this.inputs[pin];
      else this.inputs[pin] = Boolean(high);
      return;
    }
    if (high === null || high === undefined) {
      if (this.inputs[pin] === undefined) return;
      delete this.inputs[pin];
      const pulled = Boolean(this.cpu.data[port.portConfig.PORT] & (1 << m.bit));
      this.track[pin].pulled = pulled;
      port.setPin(m.bit, pulled);
      return;
    }
    if (this.inputs[pin] === Boolean(high)) return;
    this.inputs[pin] = Boolean(high);
    port.setPin(m.bit, Boolean(high));
  }

  /**
   * A device drives an input pin (true / false), or lets go of it (null) — then the circuit's level,
   * or the pin's own pull-up, applies again.
   */
  drive(pin, level) {
    const m = AVR_PIN_MAP[pin];
    if (!m?.port) return;
    const port = this.ports[m.port];
    if (level === null || level === undefined) {
      if (this.driven[pin] === undefined) return;
      delete this.driven[pin];
      const c = this.inputs[pin];
      if (c !== undefined) port.setPin(m.bit, c);
      else {
        const pulled = Boolean(this.cpu.data[port.portConfig.PORT] & (1 << m.bit));
        this.track[pin].pulled = pulled;
        port.setPin(m.bit, pulled);
      }
      return;
    }
    if (this.driven[pin] === Boolean(level)) return;
    this.driven[pin] = Boolean(level);
    port.setPin(m.bit, Boolean(level));
  }

  /**
   * Call `fn(isOutput, level, cycles)` whenever the sketch changes a pin's direction or output level
   * (for devices that listen to a pin: DHT22 start signal, HC-SR04 trigger, NeoPixel data).
   * @returns {() => void} unwatch
   */
  watch(pin, fn) {
    const t = this.track[pin];
    if (!t) return () => {};
    if (!t.watchers) {
      t.watchers = [];
      const port = this.ports[t.port];
      t.wOut = Boolean(this.cpu.data[port.portConfig.DDR] & (1 << t.bit));
      t.wLvl = Boolean(this.cpu.data[port.portConfig.PORT] & (1 << t.bit));
    }
    t.watchers.push(fn);
    return () => {
      t.watchers = t.watchers.filter((w) => w !== fn);
      if (!t.watchers.length) t.watchers = null;
    };
  }

  /** What the sketch does with a pin right now: { out: is it an output, level: PORT bit }. */
  pinDrive(pin) {
    const t = this.track[pin];
    if (!t) return { out: false, level: false };
    const port = this.ports[t.port].portConfig;
    return { out: Boolean(this.cpu.data[port.DDR] & (1 << t.bit)), level: Boolean(this.cpu.data[port.PORT] & (1 << t.bit)) };
  }

  /** Run `fn` after `us` microseconds of the chip's time. @returns {() => void} cancel */
  after(us, fn) {
    const cb = () => fn();
    this.cpu.addClockEvent(cb, Math.max(1, Math.round(us * (AVR_HZ / 1e6))));
    return () => this.cpu.clearClockEvent(cb);
  }

  /** Voltage on an analog pin, for analogRead(). */
  setAnalog(pin, volts) {
    const m = AVR_PIN_MAP[pin];
    if (m?.adc === undefined) return;
    this.adc.channelValues[m.adc] = Math.max(0, Math.min(5, Number(volts) || 0));
  }

  /**
   * Each digital pin's state now.
   * @returns {Record<string, { mode: "high" | "low" | "input" | "pullup", wave: { duty: number, freq: number, pulseUs: number } | null }>}
   */
  pinStates() {
    const out = {};
    const now = this.cpu.cycles;
    for (const [pin, t] of Object.entries(this.track)) {
      const s = this.ports[t.port].pinState(t.bit);
      const mode = s === PinState.High ? "high" : s === PinState.Low ? "low" : s === PinState.InputPullUp ? "pullup" : "input";
      const wave = mode === "high" || mode === "low" ? measureWave(t, now) : null;
      out[pin] = { mode: wave ? "high" : mode, wave };
    }
    return out;
  }
}

/**
 * Keep a runner going in real time on the page: short slices on a timer, at most `budgetMs` of work
 * per slice so the page stays responsive. When the computer can't keep up the chip runs slower
 * (reported as `speed` < 1); when the tab is hidden it effectively pauses.
 * @param {AvrRunner} runner
 * @param {{ onFrame: (info: { speed: number, timeMs: number }) => void, budgetMs?: number }} opts
 * @returns {() => void} stop
 */
export function startRealtime(runner, { onFrame, budgetMs = 10 }) {
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  let last = now();
  let stopped = false;
  let timer = null;
  let speed = 1;
  const tick = () => {
    if (stopped) return;
    const t = now();
    const want = Math.min(t - last, 100);
    last = t;
    const start = now();
    let done = 0;
    while (done < want && now() - start < budgetMs) {
      const step = Math.min(2, want - done);
      runner.runMs(step);
      done += step;
    }
    if (want > 0) speed = speed * 0.9 + (done / want) * 0.1;
    try {
      onFrame({ speed, timeMs: runner.timeMs });
    } catch (e) {
      console.error("[lab run] frame failed", e);
    }
    if (!stopped) timer = setTimeout(tick, 4);
  };
  timer = setTimeout(tick, 0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
