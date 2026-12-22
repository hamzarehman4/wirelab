/**
 * Circuit → the devices the running sketch can talk to (page side; the devices run in the worker).
 *
 * A module only answers when it would on a real bench: it is powered (from the DC estimate) and its
 * data pins reach the right board pins (I²C on A4/A5; DHT22, HC-SR04 and LED-strip data on a
 * digital pin, directly or through a series resistor). Otherwise it is listed in `notes` with the
 * reason, so the Run panel can say why the sketch can't see it.
 */
import { attachedTo } from "../../codeLink.js";
import { sensorValues } from "../../sensorControls.js";
import { partControlValue } from "../../parts/controls.js";
import { AVR_PIN_MAP } from "../pins.js";

const LCD_ADDRS = { "0x27": 0x27, "0x3F": 0x3f };
const OLED_ADDRS = { "0x3C": 0x3c, "0x3D": 0x3d };

/** Board pin(s) a part pin is wired to: AVR pin ids ("D2", "A4"). */
function boardPins(circuit, netlist, boardInst, profile, ref) {
  const out = new Set();
  for (const a of attachedTo(circuit, netlist, ref)) {
    if (a.inst !== boardInst) continue;
    const id = profile?.pins?.[a.pin]?.alias || a.pin;
    if (AVR_PIN_MAP[id]) out.add(id);
  }
  return [...out];
}

function tiedTo(circuit, netlist, ref) {
  const att = attachedTo(circuit, netlist, ref).filter((a) => !a.via);
  if (att.some((a) => a.role === "ground")) return "gnd";
  if (att.some((a) => a.role === "power-out" || a.role === "power-in")) return "vcc";
  return null;
}

/**
 * @param {{ circuit: any, netlist: any, boardInst: string | null, profile: any, dc: any, controls: Record<string, any> }} p
 * @returns {{ devices: any[], notes: Array<{ id: string, text: string }> }}
 */
export function runDevices({ circuit, netlist, boardInst, profile, dc, controls = {} }) {
  const devices = [];
  const notes = [];
  if (!boardInst || profile?.family !== "avr") return { devices, notes };
  const pinOf = (ref) => boardPins(circuit, netlist, boardInst, profile, ref);
  const one = (id, pin, label) => {
    const pins = pinOf(`${id}.${pin}`);
    if (pins.length === 1 && AVR_PIN_MAP[pins[0]].port) return pins[0];
    notes.push({ id, text: pins.length > 1 ? `${label} is joined to more than one board pin.` : `${label} isn't wired to a digital pin, so the sketch can't reach it.` });
    return null;
  };

  for (const c of circuit.components) {
    const kind = { oled: "ssd1306", lcd: "lcd1602", bmp280: "bmp280", dht22: "dht22", "hc-sr04": "hcsr04", "led-strip": "ws2812" }[c.type];
    if (!kind) continue;
    if (!dc?.parts?.[c.id]?.powered) {
      notes.push({ id: c.id, text: "Not powered, so it doesn't answer the sketch." });
      continue;
    }
    if (kind === "ssd1306" || kind === "lcd1602" || kind === "bmp280") {
      const sda = pinOf(`${c.id}.SDA`);
      const scl = pinOf(`${c.id}.SCL`);
      if (!sda.includes("A4") || !scl.includes("A5")) {
        notes.push({ id: c.id, text: "SDA must go to A4 and SCL to A5 for the sketch to reach it over I²C." });
        continue;
      }
      let addr;
      if (kind === "ssd1306") addr = OLED_ADDRS[c.properties?.address] ?? 0x3c;
      else if (kind === "lcd1602") addr = LCD_ADDRS[c.properties?.address] ?? 0x27;
      else addr = tiedTo(circuit, netlist, `${c.id}.SDO`) === "vcc" ? 0x77 : 0x76;
      devices.push({ id: c.id, kind, addr, values: kind === "bmp280" ? sensorValues("bmp280", controls[c.id]) : undefined });
    } else if (kind === "dht22") {
      const data = one(c.id, "DATA", "DATA");
      if (data) devices.push({ id: c.id, kind, pins: { data }, values: sensorValues("dht22", controls[c.id]) });
    } else if (kind === "hcsr04") {
      const trig = one(c.id, "TRIG", "TRIG");
      const echo = one(c.id, "ECHO", "ECHO");
      if (trig && echo) devices.push({ id: c.id, kind, pins: { trig, echo }, values: sensorValues("hc-sr04", controls[c.id]) });
    } else if (kind === "ws2812") {
      const din = one(c.id, "DIN", "DIN");
      if (din) devices.push({ id: c.id, kind, pins: { din }, count: Number(c.properties?.ledCount) || 8 });
    }
  }
  wave1Devices({ circuit, netlist, dc, controls, pinOf, one, devices, notes });

  // Two modules on one I²C address: on a real bus they'd garble each other.
  const byAddr = new Map();
  for (const d of devices) if (d.addr !== undefined) byAddr.set(d.addr, [...(byAddr.get(d.addr) || []), d.id]);
  for (const [addr, ids] of byAddr) {
    if (ids.length < 2) continue;
    for (const id of ids) notes.push({ id, text: `Shares I²C address 0x${addr.toString(16).toUpperCase()} with ${ids.filter((x) => x !== id).join(", ")} — only the first answers here; on a real bus they'd clash.` });
  }
  return { devices, notes };
}

const W1_I2C = { ds3231: "ds3231", bh1750: "bh1750", mpu6050: "mpu6050", vl53l0x: "vl53l0x" };

/** Wave 1 parts (lib/parts/wave1.js) that answer the sketch. Same rules: powered and wired right. */
function wave1Devices({ circuit, netlist, dc, controls, pinOf, one, devices, notes }) {
  const powered = (c) => {
    if (dc?.parts?.[c.id]?.powered) return true;
    notes.push({ id: c.id, text: "Not powered, so it doesn't answer the sketch." });
    return false;
  };
  /** The board pin a part pin reaches, or null (no note). */
  const opt = (id, pin) => {
    const pins = pinOf(`${id}.${pin}`);
    return pins.length === 1 && AVR_PIN_MAP[pins[0]].port ? pins[0] : null;
  };
  const oneWire = new Map(); // board pin → DS18B20 ids
  const chips595 = [];

  for (const c of circuit.components) {
    const t = c.type;
    if (W1_I2C[t]) {
      if (!powered(c)) continue;
      const sda = pinOf(`${c.id}.SDA`);
      const scl = pinOf(`${c.id}.SCL`);
      if (!sda.includes("A4") || !scl.includes("A5")) {
        notes.push({ id: c.id, text: "SDA must go to A4 and SCL to A5 for the sketch to reach it over I²C." });
        continue;
      }
      let addr = { ds3231: 0x68, bh1750: 0x23, mpu6050: 0x68, vl53l0x: 0x29 }[t];
      if (t === "bh1750" && tiedTo(circuit, netlist, `${c.id}.ADDR`) === "vcc") addr = 0x5c;
      if (t === "mpu6050" && tiedTo(circuit, netlist, `${c.id}.AD0`) === "vcc") addr = 0x69;
      devices.push({ id: c.id, kind: W1_I2C[t], addr, values: sensorValues(t, controls[c.id]) });
    } else if (t === "keypad-4x4") {
      const rows = ["R1", "R2", "R3", "R4"].map((p) => opt(c.id, p));
      const cols = ["C1", "C2", "C3", "C4"].map((p) => opt(c.id, p));
      if (!rows.some(Boolean) || !cols.some(Boolean)) {
        notes.push({ id: c.id, text: "Wire its row pins (R1–R4) and column pins (C1–C4) to digital pins so the sketch can scan it." });
        continue;
      }
      if (rows.concat(cols).some((x) => !x)) notes.push({ id: c.id, text: "Some keypad pins aren't wired to the board, so their keys can't be read." });
      devices.push({ id: c.id, kind: "keypad", pins: { rows, cols }, values: { key: partControlValue(t, controls[c.id]) } });
    } else if (t === "rotary-encoder") {
      if (!powered(c)) continue;
      const clk = one(c.id, "CLK", "CLK");
      const dt = one(c.id, "DT", "DT");
      if (clk && dt) devices.push({ id: c.id, kind: "encoder", pins: { clk, dt }, values: { position: partControlValue(t, controls[c.id]).position } });
    } else if (t === "ir-receiver") {
      if (!powered(c)) continue;
      const out = one(c.id, "OUT", "OUT");
      if (out) devices.push({ id: c.id, kind: "irnec", pins: { out }, values: partControlValue(t, controls[c.id]) });
    } else if (t === "ds18b20") {
      if (!powered(c)) continue;
      const dq = one(c.id, "DQ", "DQ");
      if (!dq) continue;
      if (!dc?.parts?.[c.id]?.pullUp) {
        notes.push({ id: c.id, text: "DQ needs a 4.7 kΩ pull-up resistor to VDD; without it nothing answers on the 1-Wire bus." });
        continue;
      }
      oneWire.set(dq, [...(oneWire.get(dq) || []), c.id]);
    } else if (t === "tm1637") {
      if (!powered(c)) continue;
      const clk = one(c.id, "CLK", "CLK");
      const dio = one(c.id, "DIO", "DIO");
      if (clk && dio) devices.push({ id: c.id, kind: "tm1637", pins: { clk, dio } });
    } else if (t === "max7219-matrix") {
      if (!powered(c)) continue;
      const din = one(c.id, "DIN", "DIN");
      const clk = one(c.id, "CLK", "CLK");
      const cs = one(c.id, "CS", "CS");
      if (din && clk && cs) devices.push({ id: c.id, kind: "max7219", pins: { din, clk, cs } });
    } else if (t === "lcd-parallel") {
      if (!powered(c)) continue;
      if (tiedTo(circuit, netlist, `${c.id}.RW`) !== "gnd") {
        notes.push({ id: c.id, text: "RW must be wired to GND (the LiquidCrystal library only writes)." });
        continue;
      }
      const pins = { rs: one(c.id, "RS", "RS"), e: one(c.id, "E", "E"), d4: one(c.id, "D4", "D4"), d5: one(c.id, "D5", "D5"), d6: one(c.id, "D6", "D6"), d7: one(c.id, "D7", "D7") };
      if (Object.values(pins).every(Boolean)) devices.push({ id: c.id, kind: "lcdpar", pins, values: { backlight: (dc?.parts?.[c.id]?.backlight || 0) > 0 } });
    } else if (t === "stepper-28byj48") {
      if (!powered(c)) continue;
      const ins = ["IN1", "IN2", "IN3", "IN4"].map((p) => opt(c.id, p));
      if (ins.filter(Boolean).length < 2) {
        notes.push({ id: c.id, text: "Wire IN1–IN4 to four digital pins so the sketch can step it." });
        continue;
      }
      devices.push({ id: c.id, kind: "stepper", pins: { ins } });
    } else if (t === "shift-register-595") {
      if (!powered(c)) continue;
      chips595.push(c.id);
    }
  }

  for (const [dq, ids] of oneWire) {
    devices.push({ id: ids[0], kind: "onewire", pins: { dq }, chain: ids, values: { temps: ids.map((id) => sensorValues("ds18b20", controls[id]).tempC) } });
  }

  // 74HC595 chains: a chip whose SER comes from a board pin starts one; QH′ → SER links the next.
  const serNet = new Map(chips595.map((id) => [netlist.netOf(`${id}.SER`), id]));
  const used = new Set();
  for (const head of chips595) {
    const ser = opt(head, "SER");
    if (!ser) continue;
    const srclk = one(head, "SRCLK", "SRCLK (pin 11)");
    const rclk = one(head, "RCLK", "RCLK (pin 12)");
    if (!srclk || !rclk) continue;
    const chain = [head];
    used.add(head);
    for (let id = head; ; ) {
      const next = serNet.get(netlist.netOf(`${id}.QH2`));
      if (!next || used.has(next)) break;
      if (opt(next, "SRCLK") !== srclk || opt(next, "RCLK") !== rclk) {
        notes.push({ id: next, text: "Its SRCLK and RCLK must share the first chip's clock and latch pins." });
        break;
      }
      chain.push(next);
      used.add(next);
      id = next;
    }
    devices.push({ id: head, kind: "hc595", pins: { ser, srclk, rclk }, chain });
  }
  for (const id of chips595) if (!used.has(id)) notes.push({ id, text: "Wire SER (pin 14) to a digital pin, or to QH′ (pin 9) of another 74HC595." });
}
