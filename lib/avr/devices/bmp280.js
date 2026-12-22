/**
 * BMP280 pressure / temperature sensor over I²C. Registers as in the Bosch datasheet: chip id 0x58,
 * calibration at 0x88–0x9F, ctrl/config, raw readings at 0xF7–0xFC. The raw readings are worked
 * backwards from the temperature and pressure set in the Lab through Bosch's own integer
 * compensation, so the library reads back exactly what was set.
 */

// Calibration from the datasheet's worked example (a real part's numbers).
export const BMP280_CAL = { T1: 27504, T2: 26435, T3: -1000, P1: 36477, P2: -10685, P3: 3024, P4: 2855, P5: 140, P6: -7, P7: 15500, P8: -14600, P9: 6000 };

const floorDiv = (x, n) => Math.floor(x / 2 ** n);

/** Bosch compensate_T (int32): raw → { t_fine, centi-degrees }. */
export function compensateT(adcT, c = BMP280_CAL) {
  const var1 = floorDiv((floorDiv(adcT, 3) - c.T1 * 2) * c.T2, 11);
  const d = floorDiv(adcT, 4) - c.T1;
  const var2 = floorDiv(floorDiv(d * d, 12) * c.T3, 14);
  const tFine = var1 + var2;
  return { tFine, centi: floorDiv(tFine * 5 + 128, 8) };
}

/** Bosch compensate_P (int64): raw + t_fine → pressure in Pa × 256. */
export function compensateP(adcP, tFine, c = BMP280_CAL) {
  const B = BigInt;
  let var1 = B(tFine) - 128000n;
  let var2 = var1 * var1 * B(c.P6);
  var2 += (var1 * B(c.P5)) << 17n;
  var2 += B(c.P4) << 35n;
  var1 = ((var1 * var1 * B(c.P3)) >> 8n) + ((var1 * B(c.P2)) << 12n);
  var1 = (((1n << 47n) + var1) * B(c.P1)) >> 33n;
  if (var1 === 0n) return 0;
  let p = 1048576n - B(adcP);
  p = (((p << 31n) - var2) * 3125n) / var1;
  var1 = (B(c.P9) * (p >> 13n) * (p >> 13n)) >> 25n;
  var2 = (B(c.P8) * p) >> 19n;
  p = ((p + var1 + var2) >> 8n) + (B(c.P7) << 4n);
  return Number(p);
}

/** Raw 20-bit readings that compensate to the wanted °C and hPa. */
export function rawFor(tempC, pressureHpa) {
  const wantT = Math.round(tempC * 100);
  let lo = 0;
  let hi = (1 << 20) - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (compensateT(mid).centi < wantT) lo = mid + 1;
    else hi = mid;
  }
  const adcT = lo;
  const { tFine } = compensateT(adcT);
  const wantP = pressureHpa * 100 * 256;
  lo = 0;
  hi = (1 << 20) - 1;
  while (lo < hi) {
    // pressure falls as the raw value rises
    const mid = (lo + hi) >> 1;
    if (compensateP(mid, tFine) > wantP) lo = mid + 1;
    else hi = mid;
  }
  return { adcT, adcP: lo };
}

export class Bmp280 {
  constructor({ tempC = 25, pressureHpa = 1013.25 } = {}) {
    this.regs = new Uint8Array(256);
    this.ptr = 0;
    this.first = true;
    this.reset();
    this.update({ tempC, pressureHpa });
  }

  reset() {
    this.regs.fill(0);
    this.regs[0xd0] = 0x58;
    const c = BMP280_CAL;
    const put16 = (at, v) => {
      const u = v & 0xffff;
      this.regs[at] = u & 0xff;
      this.regs[at + 1] = u >> 8;
    };
    [c.T1, c.T2, c.T3, c.P1, c.P2, c.P3, c.P4, c.P5, c.P6, c.P7, c.P8, c.P9].forEach((v, i) => put16(0x88 + i * 2, v));
    this.regs[0xf7] = 0x80; // power-on raw values until the first measurement
    this.regs[0xfa] = 0x80;
  }

  update({ tempC, pressureHpa }) {
    const key = `${tempC}|${pressureHpa}`;
    if (key === this.key) return;
    this.key = key;
    this.raw = rawFor(Number(tempC), Number(pressureHpa));
    if (this.regs[0xf4] & 3) this.measure();
  }

  measure() {
    const { adcT, adcP } = this.raw;
    const put20 = (at, v) => {
      this.regs[at] = (v >> 12) & 0xff;
      this.regs[at + 1] = (v >> 4) & 0xff;
      this.regs[at + 2] = (v & 0x0f) << 4;
    };
    put20(0xf7, adcP);
    put20(0xfa, adcT);
  }

  connect(write) {
    if (write) this.first = true;
  }

  write(b) {
    if (this.first) {
      this.ptr = b;
      this.first = false;
      return true;
    }
    const reg = this.ptr;
    if (reg === 0xe0 && b === 0xb6) this.reset();
    else if (reg === 0xf4 || reg === 0xf5) {
      this.regs[reg] = b;
      if (reg === 0xf4 && b & 3) {
        this.measure(); // normal or forced mode: a reading is ready straight away
        if ((b & 3) !== 3) this.regs[0xf4] = b & 0xfc; // forced → back to sleep
      }
    }
    this.ptr = (this.ptr + 1) & 0xff;
    return true;
  }

  read() {
    const v = this.regs[this.ptr];
    this.ptr = (this.ptr + 1) & 0xff;
    return v;
  }
}
