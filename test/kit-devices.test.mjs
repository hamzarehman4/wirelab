/** The common kit running with sketches built from the real libraries. */
import assert from "node:assert/strict";
import test from "node:test";

import { near, runWith } from "./helpers.mjs";

test("wave 1 devices: keypad, encoder, IR remote and DS18B20 answer sketches built with the real libraries", async () => {
  const kp = { id: "k", kind: "keypad", pins: { rows: ["D9", "D8", "D7", "D6"], cols: ["D5", "D4", "D3", "D2"] } };
  let { r, host } = await runWith("keypad", [{ ...kp, values: { key: "" } }], 50);
  for (const key of ["5", "", "#"]) {
    host.configure([{ ...kp, values: { key } }]);
    r.runMs(100);
  }
  assert.match(r.takeSerial(), /key=5\r?\nkey=#/);

  ({ r, host } = await runWith("encoder", [], 0));
  r.setDigital("D2", true);
  r.setDigital("D3", true);
  const enc = (position) => host.configure([{ id: "e", kind: "encoder", pins: { clk: "D2", dt: "D3" }, values: { position } }]);
  enc(0);
  r.runMs(20);
  enc(3);
  r.runMs(60);
  enc(1);
  r.runMs(60);
  assert.deepEqual([...r.takeSerial().matchAll(/count=(-?\d+)/g)].map((m) => Number(m[1])), [1, 2, 3, 2, 1]);

  ({ r, host } = await runWith("irrecv", [], 0));
  r.setDigital("D11", true);
  const ir = (code, seq) => host.configure([{ id: "i", kind: "irnec", pins: { out: "D11" }, values: { code, seq } }]);
  ir(null, 0);
  r.runMs(250); // past IRremote's repeat window after begin()
  ir(0x18, 1);
  r.runMs(150);
  ir(0x1c, 2);
  r.runMs(150);
  const got = r.takeSerial();
  assert.match(got, /cmd=0x18 addr=0 proto=NEC\r?\n/);
  assert.match(got, /cmd=0x1C addr=0 proto=NEC/);

  ({ r, host } = await runWith("ds18b20", [], 0));
  r.setDigital("D2", true); // the 4.7 kΩ pull-up
  host.configure([{ id: "t1", kind: "onewire", pins: { dq: "D2" }, chain: ["t1", "t2"], values: { temps: [23.5, -10.25] } }]);
  r.runMs(2200);
  const ds = r.takeSerial();
  assert.match(ds, /count=2/);
  assert.match(ds, /T0=23\.50 T1=-10\.25/);
});

test("wave 1 devices: TM1637, MAX7219, 74HC595 chain, parallel LCD and stepper show what the sketch sent", async () => {
  let { host } = await runWith("tm1637", [{ id: "d", kind: "tm1637", pins: { clk: "D2", dio: "D3" } }], 200);
  assert.deepEqual(host.get("d").state(), { kind: "digits", segs: [6, 219, 79, 102], on: true, brightness: 7 }); // "12:34"
  ({ host } = await runWith("matrix", [{ id: "m", kind: "max7219", pins: { din: "D12", clk: "D11", cs: "D10" } }], 100));
  const m = host.get("m").state();
  assert.equal(m.rows[0], 0x80);
  assert.equal(m.rows[7], 0b10100101);
  assert.equal(m.intensity, 8);
  assert.equal(m.on, true);
  ({ host } = await runWith("sr595", [{ id: "a", kind: "hc595", pins: { ser: "D11", srclk: "D12", rclk: "D8" }, chain: ["a", "b"] }], 50));
  const ch = host.changes();
  assert.equal(ch.a.q, 0x3c, "first chip holds the last byte shifted");
  assert.equal(ch.b.q, 0xa5, "second chip gets the first byte through QH'");
  let s;
  ({ host, serial: s } = await runWith("lcdpar", [{ id: "l", kind: "lcdpar", pins: { rs: "D12", e: "D11", d4: "D5", d5: "D4", d6: "D3", d7: "D2" }, values: { backlight: true } }], 300));
  const lcd = host.get("l").state();
  assert.match(s, /lcdp ok/);
  assert.equal(String.fromCharCode(...lcd.rows[0]).trimEnd(), "Parallel LCD");
  assert.equal(String.fromCharCode(...lcd.rows[1]).trimEnd(), "42");
  ({ host } = await runWith("stepper", [{ id: "s", kind: "stepper", pins: { ins: ["D8", "D9", "D10", "D11"] } }], 1700));
  const st = host.get("s").state();
  near(st.halfSteps, 512, 3, "512 steps forward, 256 back = 256 full steps = 512 half-steps");
  near(st.angle, 45, 1);
});

test("wave 1 devices: DS3231, BH1750, MPU6050 and VL53L0X on the I²C bus", async () => {
  let { serial } = await runWith("rtc", [{ id: "c", kind: "ds3231", addr: 0x68 }], 2400);
  assert.match(serial, /lost=0/);
  assert.match(serial, /2026-03-04 05:06:0[89]/, "time set by the sketch, then kept by the chip's clock");
  assert.match(serial, /dow=3/);
  ({ serial } = await runWith("bh1750", [{ id: "b", kind: "bh1750", addr: 0x23, values: { lux: 1234 } }], 700));
  const lux = Number(serial.match(/lux=([\d.]+)/)?.[1]);
  near(lux, 1234, 1, "lux");
  ({ serial } = await runWith("mpu", [{ id: "m", kind: "mpu6050", addr: 0x68, values: { tiltX: 30, tiltY: 0, spin: 90, tempC: 21 } }], 400));
  const [, ax, , az, gz, t] = serial.match(/ax=(-?[\d.]+) ay=(-?[\d.]+) az=(-?[\d.]+) gz=(-?[\d.]+) t=(-?[\d.]+)/).map(Number);
  near(ax, 9.81 * Math.sin(Math.PI / 6), 0.05, "ax at 30°");
  near(az, 9.81 * Math.cos(Math.PI / 6), 0.05, "az at 30°");
  near(gz, Math.PI / 2, 0.01, "90 °/s in rad/s");
  near(t, 21, 0.2);
  ({ serial } = await runWith("tof", [{ id: "v", kind: "vl53l0x", addr: 0x29, values: { distanceMm: 412 } }], 400));
  assert.match(serial, /tof ok/);
  assert.match(serial, /mm=412/);
});
