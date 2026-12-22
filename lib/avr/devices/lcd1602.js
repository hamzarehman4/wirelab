/**
 * 16×2 character LCD (HD44780) behind a PCF8574 I²C backpack, as LiquidCrystal_I2C drives it:
 * P0 = RS, P1 = RW, P2 = EN, P3 = backlight, P4–P7 = D4–D7; 4-bit mode after the usual init.
 */
export class Lcd1602 {
  constructor() {
    this.port = 0;
    this.eightBit = true; // HD44780 powers up in 8-bit mode
    this.high = null; // first nibble of a 4-bit transfer
    this.ddram = new Uint8Array(128).fill(0x20);
    this.cgram = new Uint8Array(64);
    this.ac = 0;
    this.inCgram = false;
    this.increment = true;
    this.autoShift = false;
    this.shift = 0;
    this.displayOn = false;
    this.cursor = false;
    this.blink = false;
    this.twoLines = false;
    this.dirty = true;
  }

  write(b) {
    const prev = this.port;
    this.port = b;
    if (Boolean(prev & 0x08) !== Boolean(b & 0x08)) this.dirty = true; // backlight
    if (prev & 0x04 && !(b & 0x04)) this.latch(prev); // EN falling edge latches the data lines
    return true;
  }

  read() {
    return this.port | 0xf0; // busy flag never set
  }

  latch(v) {
    if (v & 0x02) return; // RW = read; LiquidCrystal_I2C never reads
    const rs = Boolean(v & 0x01);
    const nibble = v >> 4;
    if (this.eightBit) return this.exec(rs, nibble << 4);
    if (this.high === null) {
      this.high = nibble;
      return;
    }
    const value = (this.high << 4) | nibble;
    this.high = null;
    this.exec(rs, value);
  }

  step(addr, dir = this.increment ? 1 : -1) {
    if (this.twoLines) {
      // 0x00–0x27 line 1, 0x40–0x67 line 2
      let a = addr + dir;
      if (a === 0x28) a = 0x40;
      else if (a === 0x68) a = 0x00;
      else if (a === -1) a = 0x67;
      else if (a === 0x3f) a = 0x27;
      return a & 0x7f;
    }
    return (addr + dir + 80) % 80;
  }

  exec(rs, v) {
    this.dirty = true;
    if (rs) {
      if (this.inCgram) {
        this.cgram[this.ac & 63] = v & 0x1f;
        this.ac = (this.ac + (this.increment ? 1 : -1)) & 63;
      } else {
        this.ddram[this.ac & 0x7f] = v;
        this.ac = this.step(this.ac);
        if (this.autoShift) this.shift += this.increment ? 1 : -1;
      }
      return;
    }
    if (v & 0x80) {
      this.inCgram = false;
      this.ac = v & 0x7f;
    } else if (v & 0x40) {
      this.inCgram = true;
      this.ac = v & 0x3f;
    } else if (v & 0x20) {
      this.eightBit = Boolean(v & 0x10);
      this.twoLines = Boolean(v & 0x08);
      this.high = null;
    } else if (v & 0x10) {
      const right = Boolean(v & 0x04);
      if (v & 0x08) this.shift += right ? -1 : 1;
      else this.ac = this.step(this.ac, right ? 1 : -1);
    } else if (v & 0x08) {
      this.displayOn = Boolean(v & 0x04);
      this.cursor = Boolean(v & 0x02);
      this.blink = Boolean(v & 0x01);
    } else if (v & 0x04) {
      this.increment = Boolean(v & 0x02);
      this.autoShift = Boolean(v & 0x01);
    } else if (v & 0x02) {
      this.ac = 0;
      this.shift = 0;
      this.inCgram = false;
    } else if (v & 0x01) {
      this.ddram.fill(0x20);
      this.ac = 0;
      this.shift = 0;
      this.increment = true;
      this.inCgram = false;
    }
  }

  /** What the screen shows: character codes per row (0–7 are custom characters from cgram). */
  state() {
    const rows = [];
    const len = this.twoLines ? 40 : 80;
    for (let r = 0; r < 2; r++) {
      const base = r === 0 ? 0 : 0x40;
      const row = [];
      for (let c = 0; c < 16; c++) {
        if (!this.twoLines && r === 1) row.push(0x20);
        else row.push(this.ddram[base + ((((c + this.shift) % len) + len) % len)]);
      }
      rows.push(row);
    }
    const cr = this.ac >= 0x40 ? 1 : 0;
    const cc = (this.ac & 0x3f) - this.shift;
    return {
      kind: "lcd",
      on: this.displayOn,
      backlight: Boolean(this.port & 0x08),
      rows,
      cgram: Array.from(this.cgram),
      cursor: this.cursor || this.blink ? { row: cr, col: cc, blink: this.blink } : null
    };
  }
}
