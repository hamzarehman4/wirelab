/**
 * Upload a compiled sketch to an Arduino Uno / Nano through its bootloader (STK500v1, the protocol
 * Optiboot and the older ATmegaBOOT speak — the same thing avrdude's "arduino" programmer does).
 *
 * Safety, in order:
 *   1. the sketch must fit below the bootloader (checked before the port is opened);
 *   2. the board must answer the bootloader handshake (GET_SYNC → INSYNC OK) twice in a row;
 *   3. it must report an ATmega328P / ATmega328 signature.
 * Flash is only written after all three. Anything else — an ESP32, a Mega, a
 * board running a sketch with no bootloader reply — ends the upload with nothing written.
 *
 * The transport is passed in, so the same code runs on Web Serial in the page and on fakes in tests:
 *   openAt(baud) → { write(Uint8Array), read(timeoutMs) → Uint8Array | null, setDTR(on), close() }
 */
import { parseIntelHexImage } from "../avr/hex.js";

const STK = {
  OK: 0x10,
  INSYNC: 0x14,
  CRC_EOP: 0x20,
  GET_SYNC: 0x30,
  ENTER_PROGMODE: 0x50,
  LEAVE_PROGMODE: 0x51,
  LOAD_ADDRESS: 0x55,
  PROG_PAGE: 0x64,
  READ_PAGE: 0x74,
  READ_SIGN: 0x75
};
export { STK as STK500 };

const PAGE = 128; // ATmega328P flash page, bytes

/** ATmega328P and ATmega328 — the chips the Uno / Nano sketch is compiled for. */
export const ACCEPTED_SIGNATURES = Object.freeze({ "1e950f": "ATmega328P", "1e9514": "ATmega328" });

/** Compile-service board → how to upload to it. flashMax keeps the sketch below the bootloader. */
export const UPLOAD_BOARDS = Object.freeze({
  uno: { name: "Arduino Uno", bauds: [115200], flashMax: 32256 },
  nano: { name: "Arduino Nano", bauds: [115200, 57600], flashMax: 30720 } // 57600 = "old bootloader" Nanos
});

export class UploadError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sigHex = (s) => Array.from(s, (b) => b.toString(16).padStart(2, "0")).join("");

/** Buffered reads on top of a chunked transport. */
class Rx {
  constructor(t) {
    this.t = t;
    this.buf = [];
  }

  /** Exactly n bytes, or null when they don't all arrive in time. */
  async take(n, timeoutMs) {
    const end = Date.now() + timeoutMs;
    while (this.buf.length < n) {
      const left = end - Date.now();
      if (left <= 0) return null;
      const chunk = await this.t.read(left);
      if (chunk) for (const b of chunk) this.buf.push(b);
    }
    return Uint8Array.from(this.buf.splice(0, n));
  }

  /** Throw away whatever arrives until the line is quiet for `quietMs` (at most `maxMs`). */
  async drain(quietMs = 30, maxMs = 300) {
    this.buf = [];
    const end = Date.now() + maxMs;
    while (Date.now() < end) {
      const chunk = await this.t.read(quietMs);
      if (!chunk) return;
    }
  }
}

/**
 * @param {{
 *   openAt: (baud: number) => Promise<{ write: (b: Uint8Array) => Promise<void>, read: (ms: number) => Promise<Uint8Array | null>, setDTR: (on: boolean) => Promise<void>, close: () => Promise<void> }>,
 *   hex: string,
 *   board: "uno" | "nano",
 *   onProgress?: (p: { step: "connect" | "write" | "verify" | "done", percent: number, detail?: string }) => void,
 *   signal?: AbortSignal
 * }} opts
 * @returns {Promise<{ chip: string, signature: string, bytes: number, baud: number }>}
 */
export async function uploadStk500({ openAt, hex, board, onProgress, signal }) {
  const spec = UPLOAD_BOARDS[board];
  if (!spec) throw new UploadError("BOARD", "Upload works with the Arduino Uno and Nano for now.");
  let image;
  try {
    image = parseIntelHexImage(hex, 0x8000, 0xff);
  } catch (e) {
    throw new UploadError("HEX", `The compiled sketch couldn't be read: ${e.message}`);
  }
  if (image.end > spec.flashMax) {
    throw new UploadError("TOO_BIG", `The sketch is ${image.end} bytes; the ${spec.name} has room for ${spec.flashMax}.`);
  }
  const progress = (step, percent, detail) => onProgress?.({ step, percent: Math.round(percent), detail });
  const checkAbort = () => {
    if (signal?.aborted) throw new UploadError("CANCELLED", "Upload cancelled.");
  };

  let lastErr = null;
  for (const baud of spec.bauds) {
    checkAbort();
    progress("connect", 2, `Resetting the board (${baud} baud)…`);
    const t = await openAt(baud);
    try {
      const rx = new Rx(t);
      const synced = await resetAndSync(t, rx, checkAbort);
      if (!synced) {
        lastErr = new UploadError(
          "NO_BOOTLOADER",
          `No Arduino bootloader answered on this port. Check that it's an ${spec.name} (not an ESP32 or other board), close the Arduino IDE or other tabs using it, and try again. Nothing was written.`
        );
        continue;
      }
      return await program(t, rx, { image, spec, baud, progress, checkAbort });
    } finally {
      try {
        await t.setDTR(false);
      } catch {
        /* port already gone */
      }
      await t.close();
    }
  }
  throw lastErr;
}

/** Pulse DTR (resets an Uno / Nano into its bootloader), then the handshake — twice in a row. */
async function resetAndSync(t, rx, checkAbort) {
  await t.setDTR(false);
  await sleep(250);
  await t.setDTR(true);
  await sleep(50);
  await rx.drain(20, 100);
  let streak = 0;
  for (let attempt = 0; attempt < 10 && streak < 2; attempt++) {
    checkAbort();
    await t.write(Uint8Array.of(STK.GET_SYNC, STK.CRC_EOP));
    const r = await rx.take(2, 200);
    if (r && r[0] === STK.INSYNC && r[1] === STK.OK) streak += 1;
    else {
      streak = 0;
      await rx.drain(20, 100);
    }
  }
  if (streak < 2) return false;
  await rx.drain(20, 100); // replies to extra syncs some bootloaders send
  return true;
}

/** One command: INSYNC, `n` bytes of reply, OK. */
async function command(t, rx, bytes, n = 0, timeoutMs = 500) {
  await t.write(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
  const r = await rx.take(n + 2, timeoutMs);
  if (!r) throw new UploadError("NO_REPLY", "The board stopped answering. Unplug it, plug it back in and try again.");
  if (r[0] !== STK.INSYNC || r[n + 1] !== STK.OK) throw new UploadError("PROTOCOL", "The board gave an unexpected answer. Try the upload again.");
  return r.subarray(1, n + 1);
}

async function program(t, rx, { image, spec, baud, progress, checkAbort }) {
  await command(t, rx, [STK.ENTER_PROGMODE, STK.CRC_EOP]);
  const signature = sigHex(await command(t, rx, [STK.READ_SIGN, STK.CRC_EOP], 3));
  const chip = ACCEPTED_SIGNATURES[signature];
  if (!chip) {
    try {
      await command(t, rx, [STK.LEAVE_PROGMODE, STK.CRC_EOP]);
    } catch {
      /* we're refusing anyway */
    }
    throw new UploadError("WRONG_CHIP", `This board's chip (signature ${signature}) isn't the ATmega328P an ${spec.name} has. Nothing was written.`);
  }

  // Only past this point is flash written.
  const pages = Math.ceil(image.end / PAGE);
  const total = pages * 2;
  const loadAddress = (addr) => command(t, rx, [STK.LOAD_ADDRESS, (addr >> 1) & 0xff, (addr >> 9) & 0xff, STK.CRC_EOP]);

  for (let i = 0; i < pages; i++) {
    checkAbort();
    const addr = i * PAGE;
    await loadAddress(addr);
    const cmd = new Uint8Array(PAGE + 5);
    cmd.set([STK.PROG_PAGE, 0x00, PAGE, 0x46]);
    cmd.set(image.flash.subarray(addr, addr + PAGE), 4);
    cmd[PAGE + 4] = STK.CRC_EOP;
    await command(t, rx, cmd, 0, 1000);
    progress("write", 5 + (90 * (i + 1)) / total, `Writing ${Math.min(image.end, addr + PAGE)} / ${image.end} bytes`);
  }

  for (let i = 0; i < pages; i++) {
    checkAbort();
    const addr = i * PAGE;
    await loadAddress(addr);
    const got = await command(t, rx, [STK.READ_PAGE, 0x00, PAGE, 0x46, STK.CRC_EOP], PAGE, 1000);
    const want = image.flash.subarray(addr, addr + PAGE);
    for (let j = 0; j < PAGE; j++) {
      if (addr + j >= image.end) break;
      if (got[j] !== want[j]) {
        throw new UploadError("VERIFY_FAILED", `Checking the upload failed at byte ${addr + j}. Try again; if it keeps failing the board's USB cable or chip may be faulty.`);
      }
    }
    progress("verify", 5 + (90 * (pages + i + 1)) / total, "Checking what was written");
  }

  await command(t, rx, [STK.LEAVE_PROGMODE, STK.CRC_EOP]); // the bootloader then starts the sketch
  progress("done", 100);
  return { chip, signature, bytes: image.end, baud };
}
