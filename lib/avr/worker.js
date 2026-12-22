/**
 * Runs the virtual board off the page's main thread, so the bench stays smooth while the sketch runs.
 *
 * page → worker: { type: "start", hex, devices?, waitDevices? } | { type: "inputs", digital: { D2: true | false | null }, analog: { A0: 2.5 } }
 *                | { type: "devices", list } (modules the sketch can talk to — devices/wiring.js)
 *                | { type: "serial", text } | { type: "stop" }
 * worker → page: { type: "pins", pins, timeMs, speed } (when a pin changes, and a few times a second)
 *                | { type: "devices", state: { [partId]: what its screen / LEDs show } } (when it changes)
 *                | { type: "serial", text } | { type: "error", message }
 *
 * With `waitDevices`, the chip starts only once the first device list arrives (or after 2 s), so
 * a sketch's setup() finds its OLED / sensors the way it would on a powered bench.
 */
import { DeviceHost } from "./devices/index.js";
import { AvrRunner, startRealtime } from "./runner.js";
import { pinsSignature } from "./wave.js";

let runner = null;
let host = null;
let stop = null;
let pendingBegin = null;
let beginTimer = null;
let serial = "";
let lastSig = "";
let lastPost = 0;
let lastDevices = 0;

function halt() {
  stop?.();
  stop = null;
  clearTimeout(beginTimer);
  pendingBegin = null;
  runner = null;
  host = null;
}

function begin() {
  pendingBegin = null;
  clearTimeout(beginTimer);
  if (!runner || stop) return;
  const r = runner;
  stop = startRealtime(r, {
    budgetMs: 20,
    onFrame: ({ speed, timeMs }) => {
      if (serial) {
        self.postMessage({ type: "serial", text: serial });
        serial = "";
      }
      const now = Date.now();
      if (now - lastDevices >= 50) {
        lastDevices = now;
        const state = host?.changes();
        if (state) self.postMessage({ type: "devices", state });
      }
      const pins = r.pinStates();
      const sig = pinsSignature(pins);
      if (sig !== lastSig || now - lastPost > 250) {
        lastSig = sig;
        lastPost = now;
        self.postMessage({ type: "pins", pins, timeMs, speed, baud: r.baud });
      }
    }
  });
}

self.onmessage = (e) => {
  const msg = e.data || {};
  try {
    if (msg.type === "start") {
      halt();
      serial = "";
      lastSig = "";
      runner = new AvrRunner(msg.hex, { onSerial: (ch) => (serial.length < 50_000 ? (serial += ch) : null) });
      host = new DeviceHost(runner);
      host.configure(msg.devices || []);
      if (msg.waitDevices) {
        pendingBegin = begin;
        beginTimer = setTimeout(begin, 2000);
      } else begin();
    } else if (msg.type === "devices" && host) {
      host.configure(msg.list || []);
      if (pendingBegin) begin();
    } else if (msg.type === "inputs" && runner) {
      for (const [pin, v] of Object.entries(msg.digital || {})) runner.setDigital(pin, v);
      for (const [pin, v] of Object.entries(msg.analog || {})) runner.setAnalog(pin, v);
    } else if (msg.type === "serial" && runner) {
      runner.sendSerial(String(msg.text || ""));
    } else if (msg.type === "stop") {
      halt();
    }
  } catch (err) {
    self.postMessage({ type: "error", message: err?.message || String(err) });
  }
};
