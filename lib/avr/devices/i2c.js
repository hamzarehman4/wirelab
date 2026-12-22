/**
 * The I²C bus between the emulated ATmega328P (its TWI peripheral) and the modules wired to A4/A5.
 * Each device: connect(write) at the start of a transfer, write(byte) → ack, read() → byte, stop().
 */
export class I2CBus {
  /** @param {import("avr8js").AVRTWI} twi */
  constructor(twi) {
    this.twi = twi;
    this.devices = new Map(); // 7-bit address → device
    this.active = null;
  }

  attach(addr, dev) {
    if (!this.devices.has(addr)) this.devices.set(addr, dev);
  }

  detach(addr, dev) {
    if (this.devices.get(addr) === dev) this.devices.delete(addr);
    if (this.active === dev) this.active = null;
  }

  start() {
    this.twi.completeStart();
  }

  stop() {
    this.active?.stop?.();
    this.active = null;
    this.twi.completeStop();
  }

  connectToSlave(addr, write) {
    const dev = this.devices.get(addr) || null;
    if (this.active && this.active !== dev) this.active.stop?.();
    this.active = dev;
    dev?.connect?.(write);
    this.twi.completeConnect(Boolean(dev));
  }

  writeByte(value) {
    const ack = this.active ? this.active.write(value) !== false : false;
    this.twi.completeWrite(ack);
  }

  readByte() {
    this.twi.completeRead(this.active ? this.active.read() & 0xff : 0xff);
  }
}
