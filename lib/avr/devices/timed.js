/**
 * Modules that talk with pulse timing on a single pin, timed in the chip's own clock cycles:
 *   DHT22   — host pulls DATA low ≥ 1 ms, lets go; sensor answers 80 µs low / 80 µs high, then 40 bits
 *             (50 µs low + 26 µs high = 0, 70 µs high = 1).
 *   HC-SR04 — a ≥ 10 µs pulse on TRIG; ECHO goes high for 58 µs per cm (38 ms when nothing is in range).
 *   WS2812  — 800 kHz data on DIN: a long high is a 1, a short high a 0; a 50 µs low latches the colours.
 */

const US = 16; // cycles per µs at 16 MHz

export class Dht22 {
  constructor(runner, { pin, tempC = 25, humidity = 50 }) {
    this.runner = runner;
    this.pin = pin;
    this.update({ tempC, humidity });
    this.lowSince = null;
    this.busy = false;
    this.reads = 0;
    this.cancel = null;
    this.unwatch = runner.watch(pin, (out, level, cycles) => {
      if (out && !level) {
        if (this.lowSince === null) this.lowSince = cycles;
        return;
      }
      if (this.lowSince === null) return;
      const lowUs = (cycles - this.lowSince) / US;
      this.lowSince = null;
      if (!out && lowUs >= 800 && !this.busy) this.respond();
    });
  }

  update({ tempC, humidity }) {
    this.tempC = Math.max(-40, Math.min(80, Number(tempC)));
    this.humidity = Math.max(0, Math.min(100, Number(humidity)));
  }

  frame() {
    const h = Math.round(this.humidity * 10);
    const t10 = Math.round(this.tempC * 10);
    const t = t10 < 0 ? 0x8000 | -t10 : t10;
    const bytes = [h >> 8, h & 0xff, t >> 8, t & 0xff];
    bytes.push(bytes.reduce((a, b) => a + b, 0) & 0xff);
    return bytes;
  }

  respond() {
    this.busy = true;
    this.reads += 1;
    const steps = [[false, 80], [true, 80]];
    for (const byte of this.frame()) for (let i = 7; i >= 0; i--) steps.push([false, 50], [true, (byte >> i) & 1 ? 70 : 26]);
    steps.push([false, 50]);
    let i = 0;
    const next = () => {
      if (i >= steps.length) {
        this.runner.drive(this.pin, null); // released: the pull-up brings DATA high
        this.busy = false;
        this.cancel = null;
        return;
      }
      const [level, us] = steps[i++];
      this.runner.drive(this.pin, level);
      this.cancel = this.runner.after(us, next);
    };
    this.cancel = this.runner.after(30, next);
  }

  detach() {
    this.unwatch();
    this.cancel?.();
    this.runner.drive(this.pin, null);
  }
}

export class HcSr04 {
  constructor(runner, { trig, echo, distanceCm = 50 }) {
    this.runner = runner;
    this.echo = echo;
    this.update({ distanceCm });
    this.high = false;
    this.rise = 0;
    this.busy = false;
    this.pings = 0;
    this.cancels = [];
    runner.drive(echo, false);
    this.unwatch = runner.watch(trig, (out, level, cycles) => {
      const high = out && level;
      if (high === this.high) return;
      this.high = high;
      if (high) this.rise = cycles;
      else if ((cycles - this.rise) / US >= 8 && !this.busy) this.ping();
    });
  }

  update({ distanceCm }) {
    this.distanceCm = Number(distanceCm);
  }

  ping() {
    this.busy = true;
    this.pings += 1;
    const d = this.distanceCm;
    const echoUs = d >= 2 && d <= 400 ? d * 58.3 : 38000; // out of range: the module times out at ~38 ms
    this.cancels = [
      this.runner.after(250, () => {
        this.runner.drive(this.echo, true);
        this.cancels.push(
          this.runner.after(echoUs, () => {
            this.runner.drive(this.echo, false);
            this.busy = false;
          })
        );
      })
    ];
  }

  detach() {
    this.unwatch();
    for (const c of this.cancels) c();
    this.runner.drive(this.echo, null);
  }
}

export class Ws2812 {
  constructor(runner, { pin, count = 8 }) {
    this.runner = runner;
    this.count = Math.max(1, Math.min(300, count | 0));
    this.colors = Array.from({ length: this.count }, () => [0, 0, 0]);
    this.bits = [];
    this.high = false;
    this.rise = 0;
    this.lastFall = null;
    this.dirty = true;
    this.unwatch = runner.watch(pin, (out, level, cycles) => {
      const high = out && level;
      if (high === this.high) return;
      this.high = high;
      if (high) {
        if (this.lastFall !== null && cycles - this.lastFall > 50 * US) this.latch();
        this.rise = cycles;
      } else {
        if (this.bits.length < this.count * 24 + 48) this.bits.push(cycles - this.rise >= 10 ? 1 : 0); // ≥ 0.6 µs high = 1
        this.lastFall = cycles;
      }
    });
  }

  latch() {
    const n = Math.min(this.count, Math.floor(this.bits.length / 24));
    for (let i = 0; i < n; i++) {
      const byte = (k) => {
        let v = 0;
        for (let b = 0; b < 8; b++) v = (v << 1) | this.bits[i * 24 + k * 8 + b];
        return v;
      };
      this.colors[i] = [byte(1), byte(0), byte(2)]; // sent as G, R, B
    }
    this.bits = [];
    if (n) this.dirty = true;
  }

  /** Called a few times a second: a quiet line means the last frame has latched. */
  poll(cycles) {
    if (this.bits.length && !this.high && this.lastFall !== null && cycles - this.lastFall > 50 * US) this.latch();
  }

  state() {
    return { kind: "strip", colors: this.colors.map((c) => c.slice()) };
  }

  detach() {
    this.unwatch();
  }
}
