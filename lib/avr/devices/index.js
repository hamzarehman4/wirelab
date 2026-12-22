/**
 * Modules that talk to the running sketch: created inside the worker next to the chip.
 *
 * The page sends a list of device configs (built by wiring.js from the circuit, its wiring and its
 * power); the host keeps devices whose wiring didn't change (an OLED keeps its picture when a sensor
 * slider moves), updates their values, and reports what output devices show.
 *
 * Config: { id, kind, addr?, pins: {...}, values: {...}, count? }
 *   kind: "ssd1306" | "lcd1602" | "bmp280" (I²C, addr) · "dht22" { data } · "hcsr04" { trig, echo } · "ws2812" { din }
 *   Wave 1: "ds3231" | "bh1750" | "mpu6050" | "vl53l0x" (I²C, addr) · "keypad" { rows, cols } · "encoder" { clk, dt }
 *           · "irnec" { out } · "onewire" { dq } + sensors · "tm1637" { clk, dio } · "max7219" { din, clk, cs }
 *           · "hc595" { ser, srclk, rclk } + chain · "lcdpar" { rs, e, d4–d7 } · "stepper" { ins }
 * A device with `states()` reports several parts at once (a 74HC595 chain).
 */
import { I2CBus } from "./i2c.js";
import { Ssd1306 } from "./ssd1306.js";
import { Lcd1602 } from "./lcd1602.js";
import { Bmp280 } from "./bmp280.js";
import { Dht22, HcSr04, Ws2812 } from "./timed.js";
import { Bh1750, Ds3231, Mpu6050, Vl53l0x } from "./i2cChips.js";
import { Encoder, Hc595Chain, IrNec, Keypad, Max7219, OneWireBus, ParallelLcd, Stepper, Tm1637 } from "./pins.js";

export const DEVICE_KINDS = ["ssd1306", "lcd1602", "bmp280", "dht22", "hcsr04", "ws2812", "ds3231", "bh1750", "mpu6050", "vl53l0x", "keypad", "encoder", "irnec", "onewire", "tm1637", "max7219", "hc595", "lcdpar", "stepper"];

function create(cfg, runner, bus) {
  const v = cfg.values || {};
  switch (cfg.kind) {
    case "ssd1306":
    case "lcd1602":
    case "bmp280":
    case "ds3231":
    case "bh1750":
    case "mpu6050":
    case "vl53l0x": {
      const dev = {
        ssd1306: () => new Ssd1306(),
        lcd1602: () => new Lcd1602(),
        bmp280: () => new Bmp280(v),
        ds3231: () => new Ds3231(runner),
        bh1750: () => new Bh1750(v),
        mpu6050: () => new Mpu6050(v),
        vl53l0x: () => new Vl53l0x(v)
      }[cfg.kind]();
      bus.attach(cfg.addr, dev);
      dev.detach = () => bus.detach(cfg.addr, dev);
      return dev;
    }
    case "dht22":
      return new Dht22(runner, { pin: cfg.pins.data, ...v });
    case "hcsr04":
      return new HcSr04(runner, { trig: cfg.pins.trig, echo: cfg.pins.echo, ...v });
    case "ws2812":
      return new Ws2812(runner, { pin: cfg.pins.din, count: cfg.count });
    case "keypad":
      return new Keypad(runner, { rows: cfg.pins.rows, cols: cfg.pins.cols, ...v });
    case "encoder":
      return new Encoder(runner, { clk: cfg.pins.clk, dt: cfg.pins.dt, ...v });
    case "irnec":
      return new IrNec(runner, { out: cfg.pins.out, ...v });
    case "onewire": {
      const dev = new OneWireBus(runner, { pin: cfg.pins.dq, sensors: (cfg.chain || []).map((id, i) => ({ id, tempC: v.temps?.[i] })) });
      return dev;
    }
    case "tm1637":
      return new Tm1637(runner, cfg.pins);
    case "max7219":
      return new Max7219(runner, cfg.pins);
    case "hc595":
      return new Hc595Chain(runner, { ...cfg.pins, ids: cfg.chain || [cfg.id] });
    case "lcdpar":
      return new ParallelLcd(runner, { ...cfg.pins, ...v });
    case "stepper":
      return new Stepper(runner, { ins: cfg.pins.ins });
    default:
      return null;
  }
}

export class DeviceHost {
  /** @param {import("../runner.js").AvrRunner} runner */
  constructor(runner) {
    this.runner = runner;
    this.bus = new I2CBus(runner.twi);
    runner.twi.eventHandler = this.bus;
    this.items = new Map(); // id → { key, dev }
  }

  configure(list) {
    const keep = new Set();
    for (const cfg of list || []) {
      if (!DEVICE_KINDS.includes(cfg.kind)) continue;
      const key = JSON.stringify([cfg.kind, cfg.addr, cfg.pins, cfg.count, cfg.chain]);
      let item = this.items.get(cfg.id);
      if (item && item.key !== key) {
        item.dev.detach?.();
        this.items.delete(cfg.id);
        item = null;
      }
      if (!item) {
        const dev = create(cfg, this.runner, this.bus);
        if (!dev) continue;
        item = { key, dev };
        this.items.set(cfg.id, item);
      } else if (cfg.values) item.dev.update?.(cfg.values);
      keep.add(cfg.id);
    }
    for (const [id, item] of this.items) {
      if (keep.has(id)) continue;
      item.dev.detach?.();
      this.items.delete(id);
    }
  }

  /** What output devices show, for those that changed since the last call (null when nothing did). */
  changes() {
    const now = this.runner.cpu.cycles;
    let out = null;
    for (const [id, { dev }] of this.items) {
      dev.poll?.(now);
      if (!dev.dirty || !(dev.state || dev.states)) continue;
      dev.dirty = false;
      if (dev.states) Object.assign((out ||= {}), dev.states());
      else (out ||= {})[id] = dev.state();
    }
    return out;
  }

  get(id) {
    return this.items.get(id)?.dev || null;
  }
}
