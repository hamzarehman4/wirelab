/**
 * Which USB serial ports Upload may talk to.
 *
 * An ESP32 board's native USB port reports Espressif's vendor id (0x303A) and is refused outright.
 * Many ESP32 boards also have a second ("UART") port that uses a CP2102N or CH343 bridge;
 * those chips are also found on some Arduino clones, so for them (and anything we don't recognise)
 * the user confirms first.
 *
 * The guard here is only the first line. The programmer (stk500.js) never writes a byte of flash
 * until the board has answered the Arduino bootloader handshake twice AND reported an ATmega328P
 * signature — which an ESP32 cannot do.
 */

export const ESPRESSIF_VID = 0x303a;

const hex4 = (n) => `0x${Number(n).toString(16).padStart(4, "0")}`;

/** Bridges used on Uno / Nano boards and rarely on ESP32 boards. */
const ARDUINO_BRIDGES = [
  { vid: 0x2341, label: "Arduino" }, // genuine Arduino (16U2 / 8U2)
  { vid: 0x2a03, label: "Arduino" }, // arduino.org boards
  { vid: 0x1a86, pid: 0x7523, label: "CH340" }, // most Nano / Uno clones
  { vid: 0x1a86, pid: 0x5523, label: "CH341" },
  { vid: 0x0403, label: "FTDI" } // older Nano
];

/** Bridges found on ESP32 boards such as the DevKitC-1. */
const ESP_BRIDGES = [
  { vid: 0x10c4, label: "Silicon Labs CP210x" },
  { vid: 0x1a86, pid: 0x55d3, label: "WCH CH343" },
  { vid: 0x1a86, pid: 0x55d4, label: "WCH CH9102" }
];

const match = (list, vid, pid) => list.find((b) => b.vid === vid && (b.pid === undefined || b.pid === pid));

/**
 * @param {{ usbVendorId?: number, usbProductId?: number } | null | undefined} info SerialPort.getInfo()
 * @returns {{ verdict: "refuse" | "arduino" | "ask", chip: string, id: string | null, message: string }}
 */
export function classifyPort(info) {
  const vid = info?.usbVendorId;
  const pid = info?.usbProductId;
  const id = vid != null ? `${hex4(vid)}:${pid != null ? hex4(pid) : "?"}` : null;
  if (vid === ESPRESSIF_VID) {
    return {
      verdict: "refuse",
      chip: "Espressif ESP32",
      id,
      message: "This is an ESP32 board's own USB port (Espressif), so Upload won't touch it. Plug in an Arduino Uno or Nano instead."
    };
  }
  const ok = vid != null ? match(ARDUINO_BRIDGES, vid, pid) : null;
  if (ok) return { verdict: "arduino", chip: ok.label, id, message: "" };
  const esp = vid != null ? match(ESP_BRIDGES, vid, pid) : null;
  return {
    verdict: "ask",
    chip: esp ? esp.label : vid != null ? "an unrecognised USB chip" : "an unknown USB port",
    id,
    message: esp
      ? `This port uses a ${esp.label} USB chip, which ESP32 boards also use. Only continue if the board on it is an Arduino Uno or Nano.`
      : "We don't recognise this port's USB chip. Only continue if the board on it is an Arduino Uno or Nano."
  };
}
