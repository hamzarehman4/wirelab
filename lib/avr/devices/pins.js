/**
 * Wave 1 parts that answer the running sketch on ordinary pins (no I²C), timed in the chip's own
 * clock cycles like timed.js:
 *   Keypad      — a held key joins its row and column: whichever one the sketch drives, the other follows.
 *   Encoder     — turning it plays the KY-040's CLK / DT sequence (DT leads clockwise).
 *   IrNec       — a remote button sends one NEC frame on OUT (9 ms burst, 4.5 ms gap, 32 bits).
 *   OneWireBus  — DS18B20 sensors on one data pin: reset / presence, ROM search, convert, scratchpad.
 *   Tm1637      — the TM1637's two-wire protocol (start / stop, LSB-first bytes) → 4 digits + colon.
 *   Max7219     — 16-bit words clocked in on CLK, latched on CS rising → 8 × 8 LEDs.
 *   Hc595Chain  — one or more 74HC595s sharing the clock and latch pins; outputs feed the estimate.
 *   ParallelLcd — HD44780 wired directly (RS, E, D4–D7), sharing the decoder in lcd1602.js.
 *   Stepper     — 28BYJ-48 on a ULN2003: counts half-steps from the coil pattern on IN1–IN4.
 */
import { Lcd1602 } from "./lcd1602.js";

const US = 16; // cycles per µs at 16 MHz

/** Level a pin shows the outside world: output → its PORT bit; input → `idle` (pull-ups on the module). */
const levelOf = (d, idle = true) => (d.out ? d.level : idle);

export class Keypad {
  constructor(runner, { rows, cols, key = "" }) {
    this.runner = runner;
    this.rows = rows; // board pin or null, R1..R4
    this.cols = cols; // C1..C4
    this.key = "";
    this.drivenPins = new Set();
    const pins = [...new Set([...rows, ...cols].filter(Boolean))];
    this.unwatch = pins.map((p) => runner.watch(p, () => this.sync()));
    this.update({ key });
  }

  update({ key }) {
    this.key = typeof key === "string" ? key : "";
    this.sync();
  }

  sync() {
    const map = ["123A", "456B", "789C", "*0#D"];
    let r = -1;
    let c = -1;
    map.forEach((row, i) => {
      const k = row.indexOf(this.key);
      if (this.key && k >= 0) {
        r = i;
        c = k;
      }
    });
    const want = new Map();
    const rp = r >= 0 ? this.rows[r] : null;
    const cp = c >= 0 ? this.cols[c] : null;
    if (rp && cp) {
      const rd = this.runner.pinDrive(rp);
      const cd = this.runner.pinDrive(cp);
      if (cd.out && !rd.out) want.set(rp, cd.level);
      else if (rd.out && !cd.out) want.set(cp, rd.level);
    }
    for (const p of this.drivenPins) if (!want.has(p)) this.runner.drive(p, null);
    for (const [p, lvl] of want) this.runner.drive(p, lvl);
    this.drivenPins = new Set(want.keys());
  }

  detach() {
    this.unwatch.forEach((u) => u());
    for (const p of this.drivenPins) this.runner.drive(p, null);
  }
}

export class Encoder {
  constructor(runner, { clk, dt, position = 0 }) {
    this.runner = runner;
    this.clk = clk;
    this.dt = dt;
    this.position = Number(position) || 0;
    this.queue = 0;
    this.busy = false;
    this.cancel = null;
  }

  update({ position }) {
    const p = Number(position) || 0;
    this.queue = Math.max(-40, Math.min(40, this.queue + (p - this.position)));
    this.position = p;
    if (!this.busy) this.next();
  }

  next() {
    if (!this.queue) {
      this.busy = false;
      this.runner.drive(this.clk, null);
      this.runner.drive(this.dt, null);
      return;
    }
    this.busy = true;
    const cw = this.queue > 0;
    this.queue += cw ? -1 : 1;
    // One detent = one full quadrature cycle; clockwise DT changes first.
    const [a, b] = cw ? [this.dt, this.clk] : [this.clk, this.dt];
    const steps = [[a, false], [b, false], [a, true], [b, true]];
    let i = 0;
    const tick = () => {
      if (i >= steps.length) return this.next();
      const [pin, lvl] = steps[i++];
      this.runner.drive(pin, lvl);
      this.cancel = this.runner.after(1500, tick);
    };
    tick();
  }

  detach() {
    this.cancel?.();
    this.runner.drive(this.clk, null);
    this.runner.drive(this.dt, null);
  }
}

export class IrNec {
  constructor(runner, { out, seq = 0 }) {
    this.runner = runner;
    this.out = out;
    this.seq = seq;
    this.cancel = null;
    this.sent = 0;
  }

  update({ code, seq }) {
    if (seq === this.seq) return;
    this.seq = seq;
    if (Number.isInteger(code)) this.send(code & 0xff);
  }

  send(cmd) {
    this.cancel?.();
    this.sent += 1;
    const bytes = [0x00, 0xff, cmd, ~cmd & 0xff];
    const steps = [[false, 9000], [true, 4500]];
    for (const byte of bytes) for (let i = 0; i < 8; i++) steps.push([false, 562], [true, (byte >> i) & 1 ? 1687 : 562]);
    steps.push([false, 562]);
    let i = 0;
    const next = () => {
      if (i >= steps.length) {
        this.runner.drive(this.out, null);
        this.cancel = null;
        return;
      }
      const [lvl, us] = steps[i++];
      this.runner.drive(this.out, lvl);
      this.cancel = this.runner.after(us, next);
    };
    next();
  }

  detach() {
    this.cancel?.();
    this.runner.drive(this.out, null);
  }
}

/* ───────────── 1-Wire (DS18B20) ───────────── */

export function crc8(bytes) {
  let crc = 0;
  for (let b of bytes) {
    for (let i = 0; i < 8; i++) {
      const mix = (crc ^ b) & 1;
      crc >>= 1;
      if (mix) crc ^= 0x8c;
      b >>= 1;
    }
  }
  return crc;
}

/** A DS18B20's 64-bit ROM: family 0x28, six serial bytes from the part id, CRC. */
export function ds18b20Rom(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const serial = [h & 0xff, (h >>> 8) & 0xff, (h >>> 16) & 0xff, (h >>> 24) & 0xff, (h * 7) & 0xff, 0x00];
  const rom = [0x28, ...serial];
  return [...rom, crc8(rom)];
}

class Ds18b20Chip {
  constructor(id, tempC) {
    this.id = id;
    this.rom = ds18b20Rom(id);
    this.tempC = tempC;
    this.raw = 0x0550; // 85 °C until the first conversion
    this.th = 0x4b;
    this.tl = 0x46;
    this.cfg = 0x7f; // 12-bit
    this.doneAt = null;
    this.pending = null;
  }

  bits() {
    return 9 + ((this.cfg >> 5) & 3);
  }

  convert(now) {
    const keep = this.bits() - 9;
    let raw = Math.round(Math.max(-55, Math.min(125, this.tempC)) * 16);
    raw &= ~((1 << (3 - keep)) - 1);
    this.pending = raw & 0xffff;
    this.doneAt = now + Math.round(93.75 * 2 ** keep * 1000 * US);
  }

  settle(now) {
    if (this.doneAt !== null && now >= this.doneAt) {
      this.raw = this.pending;
      this.doneAt = null;
    }
  }

  scratchpad(now) {
    this.settle(now);
    const b = [this.raw & 0xff, (this.raw >> 8) & 0xff, this.th, this.tl, this.cfg, 0xff, 0x0c, 0x10];
    return [...b, crc8(b)];
  }
}

const toBits = (bytes) => bytes.flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> i) & 1));

export class OneWireBus {
  constructor(runner, { pin, sensors = [] }) {
    this.runner = runner;
    this.pin = pin;
    this.chips = sensors.map((s) => new Ds18b20Chip(s.id, Number(s.tempC) || 0));
    this.low = false;
    this.fall = 0;
    this.mode = "idle";
    this.rx = [];
    this.tx = [];
    this.then = null;
    this.selected = [];
    this.active = [];
    this.searchBit = 0;
    this.cancels = [];
    this.resets = 0;
    this.unwatch = runner.watch(pin, (out, level, cycles) => {
      const low = out && !level;
      if (low === this.low) return;
      this.low = low;
      if (low) {
        this.fall = cycles;
        this.slotStart(cycles);
      } else this.slotEnd((cycles - this.fall) / US, cycles);
    });
  }

  update({ temps }) {
    if (!Array.isArray(temps)) return;
    this.chips.forEach((c, i) => {
      if (Number.isFinite(Number(temps[i]))) c.tempC = Number(temps[i]);
    });
  }

  pull(us) {
    // Hold the line LOW for `us` from now (a 0 bit or a presence pulse).
    this.runner.drive(this.pin, false);
    this.cancels.push(this.runner.after(us, () => this.runner.drive(this.pin, null)));
  }

  /** What the sensors put on the line in a read slot (1 = leave it HIGH), or null in a write slot. */
  readBit(now) {
    switch (this.mode) {
      case "send":
        return this.tx.length ? this.tx[0] : 1;
      case "convert":
        return this.selected.some((c) => c.doneAt !== null && now < c.doneAt) ? 0 : 1;
      case "power":
        return 1; // powered from VDD, not parasite
      case "search0":
        return this.active.every((c) => (c.rom[this.searchBit >> 3] >> (this.searchBit & 7)) & 1) ? 1 : 0;
      case "search1":
        return this.active.every((c) => !((c.rom[this.searchBit >> 3] >> (this.searchBit & 7)) & 1)) ? 1 : 0;
      default:
        return null;
    }
  }

  slotStart(now) {
    const bit = this.readBit(now);
    if (bit === 0) this.pull(30);
  }

  slotEnd(lowUs) {
    if (lowUs >= 400) return this.reset();
    switch (this.mode) {
      case "send":
        this.tx.shift();
        if (!this.tx.length && this.then) {
          this.mode = this.then;
          this.then = null;
        }
        return;
      case "search0":
        this.mode = "search1";
        return;
      case "search1":
        this.mode = "search2";
        return;
      case "search2": {
        const dir = lowUs < 15 ? 1 : 0;
        const i = this.searchBit;
        this.active = this.active.filter((c) => ((c.rom[i >> 3] >> (i & 7)) & 1) === dir);
        this.searchBit += 1;
        if (this.searchBit >= 64 || !this.active.length) {
          this.selected = this.active.slice(0, 1);
          this.mode = this.selected.length ? "func" : "idle";
        } else this.mode = "search0";
        return;
      }
      case "rom":
      case "func":
      case "match":
      case "write":
        this.rx.push(lowUs < 15 ? 1 : 0);
        if (this.rx.length % 8 === 0) this.byte(this.rx.slice(-8).reduce((v, b, k) => v | (b << k), 0));
        return;
      default:
    }
  }

  reset() {
    for (const c of this.cancels) c();
    this.cancels = [];
    this.runner.drive(this.pin, null);
    this.rx = [];
    this.tx = [];
    this.then = null;
    this.mode = this.chips.length ? "rom" : "idle";
    this.active = this.chips.slice();
    this.selected = [];
    if (!this.chips.length) return;
    this.resets += 1;
    this.cancels.push(this.runner.after(20, () => this.pull(120)));
  }

  byte(b) {
    const now = this.runner.cpu.cycles;
    if (this.mode === "rom") {
      this.rx = [];
      if (b === 0x33) {
        // READ ROM (one sensor on the bus; several give a wired-AND mix, as on a real bus)
        const rom = this.chips[0].rom.map((_, k) => this.chips.reduce((v, c) => v & c.rom[k], 0xff));
        this.selected = this.chips.slice(0, 1);
        this.tx = toBits(rom);
        this.mode = "send";
        this.then = "func";
      } else if (b === 0xcc) {
        this.selected = this.chips.slice();
        this.mode = "func";
      } else if (b === 0x55) this.mode = "match";
      else if (b === 0xf0) {
        this.mode = "search0";
        this.searchBit = 0;
        this.active = this.chips.slice();
      } else this.mode = "idle"; // alarm search and others: nobody answers
      return;
    }
    if (this.mode === "match") {
      if (this.rx.length < 64) return;
      const rom = Array.from({ length: 8 }, (_, k) => this.rx.slice(k * 8, k * 8 + 8).reduce((v, bit, j) => v | (bit << j), 0));
      this.rx = [];
      this.selected = this.chips.filter((c) => c.rom.every((x, k) => x === rom[k]));
      this.mode = this.selected.length ? "func" : "idle";
      return;
    }
    if (this.mode === "func") {
      this.rx = [];
      if (b === 0x44) {
        for (const c of this.selected) c.convert(now);
        this.mode = "convert";
      } else if (b === 0xbe) {
        this.tx = this.selected.length ? toBits(this.selected[0].scratchpad(now)) : [];
        this.mode = "send";
      } else if (b === 0x4e) this.mode = "write";
      else if (b === 0xb4) this.mode = "power";
      else this.mode = "idle";
      return;
    }
    if (this.mode === "write") {
      if (this.rx.length < 24) return;
      const [th, tl, cfg] = [0, 1, 2].map((k) => this.rx.slice(k * 8, k * 8 + 8).reduce((v, bit, j) => v | (bit << j), 0));
      for (const c of this.selected) {
        c.th = th;
        c.tl = tl;
        c.cfg = (cfg & 0x60) | 0x1f;
      }
      this.rx = [];
      this.mode = "idle";
    }
  }

  detach() {
    this.unwatch();
    for (const c of this.cancels) c();
    this.runner.drive(this.pin, null);
  }
}

/* ───────────── displays ───────────── */

export class Tm1637 {
  constructor(runner, { clk, dio }) {
    this.runner = runner;
    this.pins = { clk, dio };
    this.segs = [0, 0, 0, 0, 0, 0];
    this.on = false;
    this.brightness = 0;
    this.clk = true;
    this.dio = true;
    this.inFrame = false;
    this.bits = 0;
    this.cur = 0;
    this.bytes = [];
    this.acking = false;
    this.dirty = true;
    this.unwatch = [runner.watch(clk, () => this.sync()), runner.watch(dio, () => this.sync())];
  }

  sync() {
    const clk = levelOf(this.runner.pinDrive(this.pins.clk));
    // While the chip acknowledges a byte it holds DIO LOW itself.
    const dio = this.acking ? false : levelOf(this.runner.pinDrive(this.pins.dio));
    if (!clk && this.clk && this.inFrame) {
      // Falling clock: after the 8th bit the chip starts its ACK; after the 9th clock it lets go.
      if (this.bits === 8 && !this.acking) {
        this.acking = true;
        this.runner.drive(this.pins.dio, false);
      } else if (this.acking && this.bits === 0) {
        this.acking = false;
        this.runner.drive(this.pins.dio, null);
      }
    }
    if (clk && this.clk && dio !== this.dio) {
      if (!dio) {
        this.inFrame = true;
        this.bits = 0;
        this.cur = 0;
        this.bytes = [];
      } else if (this.inFrame) {
        this.inFrame = false;
        this.frame(this.bytes);
      }
    } else if (clk && !this.clk && this.inFrame) {
      if (this.bits < 8) {
        this.cur |= (dio ? 1 : 0) << this.bits;
        this.bits += 1;
      } else {
        this.bytes.push(this.cur);
        this.bits = 0;
        this.cur = 0;
      }
    }
    this.clk = clk;
    this.dio = dio;
  }

  frame(bytes) {
    if (!bytes.length) return;
    const [cmd, ...data] = bytes;
    if ((cmd & 0xc0) === 0xc0) {
      let a = cmd & 0x07;
      for (const d of data) {
        if (a < 6) this.segs[a] = d;
        a += 1;
      }
      this.dirty = true;
    } else if ((cmd & 0xc0) === 0x80) {
      this.on = Boolean(cmd & 0x08);
      this.brightness = cmd & 0x07;
      this.dirty = true;
    }
  }

  state() {
    return { kind: "digits", segs: this.segs.slice(0, 4), on: this.on, brightness: this.brightness };
  }

  detach() {
    this.unwatch.forEach((u) => u());
    if (this.acking) this.runner.drive(this.pins.dio, null);
  }
}

export class Max7219 {
  constructor(runner, { din, clk, cs }) {
    this.runner = runner;
    this.pins = { din, clk, cs };
    this.rows = new Array(8).fill(0);
    this.shutdown = true;
    this.test = false;
    this.intensity = 0;
    this.scan = 7;
    this.decode = 0;
    this.shift = 0;
    this.clk = false;
    this.cs = true;
    this.dirty = true;
    this.unwatch = [runner.watch(clk, () => this.sync()), runner.watch(cs, () => this.sync())];
  }

  sync() {
    const clk = levelOf(this.runner.pinDrive(this.pins.clk), false);
    const cs = levelOf(this.runner.pinDrive(this.pins.cs), true);
    if (clk && !this.clk) this.shift = ((this.shift << 1) | (levelOf(this.runner.pinDrive(this.pins.din), false) ? 1 : 0)) & 0xffff;
    if (cs && !this.cs) this.latch(this.shift);
    this.clk = clk;
    this.cs = cs;
  }

  latch(word) {
    const reg = (word >> 8) & 0x0f;
    const v = word & 0xff;
    if (reg >= 1 && reg <= 8) this.rows[reg - 1] = v;
    else if (reg === 0x09) this.decode = v;
    else if (reg === 0x0a) this.intensity = v & 0x0f;
    else if (reg === 0x0b) this.scan = v & 7;
    else if (reg === 0x0c) this.shutdown = !(v & 1);
    else if (reg === 0x0f) this.test = Boolean(v & 1);
    else return;
    this.dirty = true;
  }

  state() {
    return { kind: "matrix", rows: this.rows.map((r, i) => (i <= this.scan ? r : 0)), on: !this.shutdown, test: this.test, intensity: this.intensity };
  }

  detach() {
    this.unwatch.forEach((u) => u());
  }
}

export class Hc595Chain {
  /** @param {{ ser: string, srclk: string, rclk: string, ids: string[] }} cfg chips in chain order */
  constructor(runner, { ser, srclk, rclk, ids }) {
    this.runner = runner;
    this.pins = { ser, srclk, rclk };
    this.ids = ids;
    this.shift = ids.map(() => 0);
    this.store = ids.map(() => 0);
    this.sr = false;
    this.rc = false;
    this.dirty = true;
    this.unwatch = [runner.watch(srclk, () => this.sync()), runner.watch(rclk, () => this.sync())];
  }

  sync() {
    const sr = levelOf(this.runner.pinDrive(this.pins.srclk), false);
    const rc = levelOf(this.runner.pinDrive(this.pins.rclk), false);
    if (sr && !this.sr) {
      let bit = levelOf(this.runner.pinDrive(this.pins.ser), false) ? 1 : 0;
      for (let k = 0; k < this.shift.length; k++) {
        const out = (this.shift[k] >> 7) & 1;
        this.shift[k] = ((this.shift[k] << 1) | bit) & 0xff;
        bit = out;
      }
      this.dirty = true; // QH′ changed
    }
    if (rc && !this.rc) {
      this.store = this.shift.slice();
      this.dirty = true;
    }
    this.sr = sr;
    this.rc = rc;
  }

  /** One entry per chip: its latched outputs (QA = bit 0) and QH′. */
  states() {
    const out = {};
    this.ids.forEach((id, k) => {
      // shiftOut(MSBFIRST) puts the first bit sent on QH, the last on QA: QA is bit 0 of the register.
      out[id] = { kind: "shift", q: this.store[k], qh2: (this.shift[k] >> 7) & 1 };
    });
    return out;
  }

  detach() {
    this.unwatch.forEach((u) => u());
  }
}

export class ParallelLcd {
  constructor(runner, { rs, e, d4, d5, d6, d7, backlight = true }) {
    this.runner = runner;
    this.pins = { rs, e, d: [d4, d5, d6, d7] };
    this.core = new Lcd1602();
    this.core.port = backlight ? 0x08 : 0;
    this.e = false;
    this.unwatch = runner.watch(e, () => {
      const hi = levelOf(runner.pinDrive(e), false);
      if (this.e && !hi) {
        const rsHi = levelOf(runner.pinDrive(rs), false);
        let nib = 0;
        this.pins.d.forEach((p, k) => {
          if (p && levelOf(runner.pinDrive(p), false)) nib |= 1 << k;
        });
        this.core.latch((nib << 4) | (rsHi ? 1 : 0));
      }
      this.e = hi;
    });
  }

  update({ backlight }) {
    const p = backlight ? 0x08 : 0;
    if (p !== this.core.port) {
      this.core.port = p;
      this.core.dirty = true;
    }
  }

  get dirty() {
    return this.core.dirty;
  }

  set dirty(v) {
    this.core.dirty = v;
  }

  state() {
    return this.core.state();
  }

  detach() {
    this.unwatch();
  }
}

/** Coil pattern (IN1..IN4 bits) → electrical position in half-steps. */
const PHASE = { 0b0001: 0, 0b0011: 1, 0b0010: 2, 0b0110: 3, 0b0100: 4, 0b1100: 5, 0b1000: 6, 0b1001: 7 };
export const HALF_STEPS_PER_TURN = 4096;

export class Stepper {
  constructor(runner, { ins }) {
    this.runner = runner;
    this.ins = ins; // IN1..IN4 board pins (null when not wired)
    this.halfSteps = 0;
    this.last = null;
    this.coils = 0;
    this.dirty = true;
    this.cancel = null;
    // The sketch changes the four pins one after another; only a pattern that stays 200 µs counts.
    this.unwatch = ins.filter(Boolean).map((p) =>
      runner.watch(p, () => {
        this.cancel?.();
        this.cancel = runner.after(200, () => {
          this.cancel = null;
          this.sync();
        });
      })
    );
  }

  sync() {
    let pattern = 0;
    this.ins.forEach((p, k) => {
      if (p) {
        const d = this.runner.pinDrive(p);
        if (d.out && d.level) pattern |= 1 << k;
      }
    });
    if (pattern === this.coils) return;
    this.coils = pattern;
    this.dirty = true;
    const idx = PHASE[pattern];
    if (idx === undefined) return;
    if (this.last !== null) {
      let d = (idx - this.last + 8) % 8;
      if (d > 4) d -= 8;
      if (d === 4) d = 0; // opposite coils: can't tell which way
      this.halfSteps += d;
    }
    this.last = idx;
  }

  state() {
    const turn = this.halfSteps / HALF_STEPS_PER_TURN;
    return { kind: "stepper", halfSteps: this.halfSteps, angle: Math.round((((turn * 360) % 360) + 360) % 360), turns: turn, coils: [0, 1, 2, 3].map((k) => Boolean(this.coils & (1 << k))) };
  }

  detach() {
    this.unwatch.forEach((u) => u());
    this.cancel?.();
  }
}
