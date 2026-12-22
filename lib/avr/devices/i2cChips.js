/**
 * Wave 1 I²C chips, register by register as their datasheets describe them (only what the common
 * libraries use):
 *   Ds3231   — RTClib: BCD time at 0x00–0x06 (latched at the start of a read), status 0x0F, temp 0x11.
 *              It keeps time with the chip's own clock, starting from the computer's local time.
 *   Bh1750   — BH1750 library: one-byte commands, two-byte reading = lux × 1.2 (× MTreg / 69, ×2 in mode 2).
 *   Mpu6050  — Adafruit_MPU6050 / raw Wire: WHO_AM_I 0x68, reset bit, ranges at 0x1B / 0x1C, 14 data
 *              bytes from 0x3B worked out from the tilt and turn rate set in the Lab.
 *   Vl53l0x  — Pololu VL53L0X: model id 0xEE, the init sequence's polled registers, range at 0x1E.
 */

const bcd = (n) => ((Math.floor(n / 10) % 10) << 4) | n % 10;
const unbcd = (b) => (b >> 4) * 10 + (b & 0x0f);

/** Register-pointer chip: first written byte sets the pointer, then reads / writes auto-increment. */
class RegChip {
  constructor(size = 256) {
    this.regs = new Uint8Array(size);
    this.ptr = 0;
    this.first = true;
    this.size = size;
  }

  connect(write) {
    if (write) this.first = true;
    else this.beginRead?.();
  }

  write(b) {
    if (this.first) {
      this.ptr = b % this.size;
      this.first = false;
      return true;
    }
    this.writeReg(this.ptr, b);
    this.ptr = (this.ptr + 1) % this.size;
    return true;
  }

  writeReg(r, v) {
    this.regs[r] = v;
  }

  read() {
    const v = this.readReg(this.ptr);
    this.ptr = (this.ptr + 1) % this.size;
    return v;
  }

  readReg(r) {
    return this.regs[r];
  }
}

export class Ds3231 extends RegChip {
  /** @param {{ timeMs: number }} clock the chip (its timeMs drives the RTC) */
  constructor(clock, { startMs = null } = {}) {
    super(0x13);
    this.clock = clock;
    const now = startMs ?? Date.now();
    // The RTC holds local wall-clock time; keep it as a "UTC" epoch so getUTC* reads it back.
    this.base = now - new Date(now).getTimezoneOffset() * 60000 - clock.timeMs;
    this.regs[0x0e] = 0x1c;
    this.regs[0x0f] = 0x00; // OSF clear: the coin cell kept the time
    this.regs[0x11] = 25;
    this.wroteTime = false;
  }

  epoch() {
    return this.base + this.clock.timeMs;
  }

  beginRead() {
    const d = new Date(this.epoch());
    const t = [d.getUTCSeconds(), d.getUTCMinutes(), d.getUTCHours(), (d.getUTCDay() + 6) % 7 + 1, d.getUTCDate(), d.getUTCMonth() + 1, d.getUTCFullYear() % 100];
    t.forEach((v, i) => (this.regs[i] = bcd(v)));
    if (d.getUTCFullYear() >= 2100) this.regs[5] |= 0x80;
  }

  connect(write) {
    if (!write) this.beginRead();
    else {
      this.first = true;
      this.beginRead(); // a write after the pointer starts from the current time
    }
  }

  writeReg(r, v) {
    if (r <= 6) {
      this.regs[r] = v;
      this.wroteTime = true;
      return;
    }
    if (r === 0x0f) this.regs[r] = (this.regs[r] & v & 0x80) | (v & 0x7f);
    else if (r < 0x11) this.regs[r] = v;
  }

  stop() {
    if (!this.wroteTime) return;
    this.wroteTime = false;
    const r = this.regs;
    const hour = r[2] & 0x40 ? (unbcd(r[2] & 0x1f) % 12) + (r[2] & 0x20 ? 12 : 0) : unbcd(r[2] & 0x3f);
    const set = Date.UTC(2000 + unbcd(r[6]) + (r[5] & 0x80 ? 100 : 0), unbcd(r[5] & 0x1f) - 1, unbcd(r[4] & 0x3f), hour, unbcd(r[1] & 0x7f), unbcd(r[0] & 0x7f));
    if (Number.isFinite(set)) this.base = set - this.clock.timeMs;
  }
}

export class Bh1750 {
  constructor({ lux = 300 } = {}) {
    this.lux = lux;
    this.mode = 0x10;
    this.mt = 69;
    this.on = false;
    this.byte = 0;
    this.raw = 0;
  }

  update({ lux }) {
    this.lux = Math.max(0, Number(lux) || 0);
  }

  connect(write) {
    if (!write) {
      const factor = (this.mt / 69) * ((this.mode & 0x03) === 0x01 ? 2 : 1);
      this.raw = Math.min(65535, Math.round(this.lux * 1.2 * factor));
      this.byte = 0;
    }
  }

  write(b) {
    if (b === 0x00) this.on = false;
    else if (b === 0x01) this.on = true;
    else if (b === 0x07) this.raw = 0;
    else if ((b & 0xf8) === 0x40) this.mt = (this.mt & 0x1f) | ((b & 0x07) << 5);
    else if ((b & 0xe0) === 0x60) this.mt = (this.mt & 0xe0) | (b & 0x1f);
    else if ([0x10, 0x11, 0x13, 0x20, 0x21, 0x23].includes(b)) {
      this.mode = b;
      this.on = true;
    }
    return true;
  }

  read() {
    const v = this.byte === 0 ? this.raw >> 8 : this.byte === 1 ? this.raw & 0xff : 0xff;
    this.byte += 1;
    return v;
  }
}

export class Mpu6050 extends RegChip {
  constructor(values = {}) {
    super(128);
    this.reset();
    this.update(values);
  }

  reset() {
    this.regs.fill(0);
    this.regs[0x75] = 0x68; // WHO_AM_I
    this.regs[0x6b] = 0x40; // sleeping after power-up / reset
  }

  update({ tiltX = 0, tiltY = 0, spin = 0, tempC = 25 }) {
    this.v = { tiltX: Number(tiltX) || 0, tiltY: Number(tiltY) || 0, spin: Number(spin) || 0, tempC: Number(tempC) || 0 };
  }

  writeReg(r, v) {
    if (r === 0x6b && v & 0x80) return this.reset();
    if (r === 0x75) return;
    this.regs[r] = v;
  }

  beginRead() {
    const put = (at, value) => {
      const n = Math.max(-32768, Math.min(32767, Math.round(value))) & 0xffff;
      this.regs[at] = n >> 8;
      this.regs[at + 1] = n & 0xff;
    };
    if (this.regs[0x6b] & 0x40) {
      this.regs.fill(0, 0x3b, 0x49);
      return;
    }
    const rad = Math.PI / 180;
    const { tiltX, tiltY, spin, tempC } = this.v;
    const lsbG = 16384 / 2 ** ((this.regs[0x1c] >> 3) & 3);
    const lsbDps = 131 / 2 ** ((this.regs[0x1b] >> 3) & 3);
    put(0x3b, Math.sin(tiltX * rad) * lsbG);
    put(0x3d, Math.sin(tiltY * rad) * Math.cos(tiltX * rad) * lsbG);
    put(0x3f, Math.cos(tiltX * rad) * Math.cos(tiltY * rad) * lsbG);
    put(0x41, (tempC - 36.53) * 340);
    put(0x43, 0);
    put(0x45, 0);
    put(0x47, spin * lsbDps);
  }
}

export class Vl53l0x extends RegChip {
  constructor({ distanceMm = 300 } = {}) {
    super(256);
    this.regs[0xc0] = 0xee; // model id
    this.regs[0xc1] = 0xaa;
    this.regs[0xc2] = 0x10; // revision
    this.regs[0x91] = 0x3c; // stop variable
    this.regs[0x92] = 0x85; // SPAD info: aperture, 5 SPADs
    this.regs[0x13] = 0x07; // interrupt status: a result is ready
    this.update({ distanceMm });
  }

  update({ distanceMm }) {
    const d = Number(distanceMm);
    this.range = d >= 30 && d <= 2000 ? Math.round(d) : 8190;
  }

  writeReg(r, v) {
    this.regs[r] = v;
    if (r === 0x0b) this.regs[0x13] = 0x07; // interrupt cleared → the next result is ready at once
  }

  readReg(r) {
    if (r === 0x00) return this.regs[0] & 0xfe; // SYSRANGE_START: a requested measurement is done
    if (r === 0x83) return this.regs[0x83] | 0x10; // SPAD info ready
    if (r === 0x13) return 0x07;
    if (r === 0x1e) return this.range >> 8;
    if (r === 0x1f) return this.range & 0xff;
    if (r === 0x14) return 0x0b << 3; // range status: valid
    return this.regs[r];
  }
}
