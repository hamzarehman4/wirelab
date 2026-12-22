/**
 * SSD1306 128×64 / 128×32 OLED over I²C, as the Adafruit SSD1306 and U8g2 libraries drive it:
 * control byte (Co, D/C) then commands or display data; horizontal, vertical and page addressing.
 */

// Commands that take argument bytes.
const ARGS = { 0x20: 1, 0x21: 2, 0x22: 2, 0x26: 6, 0x27: 6, 0x29: 5, 0x2a: 5, 0x81: 1, 0x8d: 1, 0xa3: 2, 0xa8: 1, 0xd3: 1, 0xd5: 1, 0xd8: 1, 0xd9: 1, 0xda: 1, 0xdb: 1 };

export class Ssd1306 {
  constructor() {
    this.ram = new Uint8Array(128 * 8); // 8 pages × 128 columns, one byte = 8 vertical pixels
    this.mode = 2; // page addressing after reset
    this.col = 0;
    this.page = 0;
    this.colStart = 0;
    this.colEnd = 127;
    this.pageStart = 0;
    this.pageEnd = 7;
    this.on = false;
    this.invert = false;
    this.contrast = 0x7f;
    this.segRemap = false;
    this.comReverse = false;
    this.mux = 64;
    this.startLine = 0;
    this.pending = null; // [cmd, ...args] while arguments are still arriving
    this.expectControl = true;
    this.data = false;
    this.continuation = false;
    this.dirty = true;
  }

  connect() {
    this.expectControl = true;
  }

  write(b) {
    if (this.expectControl) {
      this.continuation = Boolean(b & 0x80);
      this.data = Boolean(b & 0x40);
      this.expectControl = false;
      return true;
    }
    if (this.data) this.writeData(b);
    else this.command(b);
    if (this.continuation) this.expectControl = true;
    return true;
  }

  read() {
    return this.on ? 0x03 : 0x43; // status: display off flag
  }

  command(b) {
    if (this.pending) {
      this.pending.push(b);
      if (this.pending.length > ARGS[this.pending[0]]) {
        this.exec(this.pending);
        this.pending = null;
      }
      return;
    }
    if (ARGS[b]) this.pending = [b];
    else this.exec([b]);
  }

  exec([c, a = 0, b = 0]) {
    this.dirty = true;
    if (c === 0x20) this.mode = a & 3;
    else if (c === 0x21) {
      this.colStart = a & 127;
      this.colEnd = b & 127;
      this.col = this.colStart;
    } else if (c === 0x22) {
      this.pageStart = a & 7;
      this.pageEnd = b & 7;
      this.page = this.pageStart;
    } else if (c === 0xae) this.on = false;
    else if (c === 0xaf) this.on = true;
    else if (c === 0xa6) this.invert = false;
    else if (c === 0xa7) this.invert = true;
    else if (c === 0x81) this.contrast = a;
    else if (c === 0xa0) this.segRemap = false;
    else if (c === 0xa1) this.segRemap = true;
    else if (c === 0xc0) this.comReverse = false;
    else if (c === 0xc8) this.comReverse = true;
    else if (c === 0xa8) this.mux = Math.min(64, (a & 63) + 1);
    else if (c >= 0x40 && c <= 0x7f) this.startLine = c & 63;
    else if (c >= 0xb0 && c <= 0xb7) this.page = c & 7;
    else if (c <= 0x0f) this.col = (this.col & 0xf0) | (c & 0x0f);
    else if (c >= 0x10 && c <= 0x1f) this.col = ((c & 0x0f) << 4) | (this.col & 0x0f);
  }

  writeData(b) {
    this.ram[this.page * 128 + this.col] = b;
    this.dirty = true;
    if (this.mode === 0) {
      if (++this.col > this.colEnd) {
        this.col = this.colStart;
        if (++this.page > this.pageEnd) this.page = this.pageStart;
      }
    } else if (this.mode === 1) {
      if (++this.page > this.pageEnd) {
        this.page = this.pageStart;
        if (++this.col > this.colEnd) this.col = this.colStart;
      }
    } else if (++this.col > 127) this.col = 0;
  }

  /** What the screen shows. Pixels: 1 = lit, row-major width × height. */
  state() {
    const w = 128;
    const h = this.mux <= 32 ? 32 : 64;
    const px = new Uint8Array(w * h);
    if (this.on) {
      for (let y = 0; y < h; y++) {
        const row = (y + this.startLine) & 63;
        const dy = this.comReverse ? y : h - 1 - y; // C8 + A1 is the usual "right way up"
        for (let x = 0; x < w; x++) {
          const dx = this.segRemap ? x : w - 1 - x;
          const bit = (this.ram[(row >> 3) * 128 + x] >> (row & 7)) & 1;
          px[dy * w + dx] = bit ^ (this.invert ? 1 : 0);
        }
      }
    }
    return { kind: "oled", w, h, on: this.on, contrast: this.contrast, px };
  }
}
