/** Upload to a real board: the STK500 programmer and the port guard. */
import assert from "node:assert/strict";
import test from "node:test";

import { fixture } from "./helpers.mjs";

/* ───────── Upload to a real board: STK500 programmer + robot guard ───────── */

/**
 * A fake board behind a serial port. `kind`:
 *   "optiboot" — answers STK500 like an Uno / Nano bootloader at `baud`, with chip `sig`;
 *   "esp32"    — an ESP32 board: prints its boot log on reset, never answers STK500;
 *   "echo"     — a sketch that echoes everything back;
 *   "yes-man"  — replies INSYNC OK to every write, whatever it was.
 * Records every write so a test can check nothing but the handshake was sent.
 */
function fakeBoard({ kind = "optiboot", baud = 115200, sig = [0x1e, 0x95, 0x0f] } = {}) {
  const dev = { writes: [], flash: new Uint8Array(0x8000).fill(0xff), pagesWritten: 0, opened: [], resets: 0 };
  let out = [];
  let inBoot = false;
  let rxBuf = [];
  let addr = 0;
  let dtr = false;
  const reply = (...bytes) => out.push(...bytes.flat());
  const handle = () => {
    for (;;) {
      const c = rxBuf[0];
      if (c === undefined) return;
      const need = c === 0x55 ? 4 : c === 0x64 || c === 0x74 ? 4 : 2;
      if (rxBuf.length < need) return;
      if (c === 0x64 || c === 0x74) {
        const n = (rxBuf[1] << 8) | rxBuf[2];
        const len = c === 0x64 ? 4 + n + 1 : 5;
        if (rxBuf.length < len) return;
        const cmd = rxBuf.splice(0, len);
        if (c === 0x64) {
          dev.flash.set(cmd.slice(4, 4 + n), addr);
          dev.pagesWritten += 1;
          reply(0x14, 0x10);
        } else reply(0x14, Array.from(dev.flash.subarray(addr, addr + n)), 0x10);
        continue;
      }
      const cmd = rxBuf.splice(0, need);
      if (c === 0x55) {
        addr = (cmd[1] | (cmd[2] << 8)) * 2;
        reply(0x14, 0x10);
      } else if (c === 0x75) reply(0x14, sig, 0x10);
      else if (c === 0x51) {
        reply(0x14, 0x10);
        inBoot = false;
      } else reply(0x14, 0x10); // 0x30 sync, 0x50 enter
    }
  };
  dev.openAt = async (b) => {
    dev.opened.push(b);
    out = [];
    rxBuf = [];
    return {
      async write(bytes) {
        const arr = Array.from(bytes);
        dev.writes.push(arr);
        if (kind === "echo") return reply(arr);
        if (kind === "yes-man") return reply(0x14, 0x10);
        if (kind !== "optiboot" || !inBoot) return;
        if (b !== baud) return reply(0xf8, 0x00, 0x7f); // wrong speed → garbage
        rxBuf.push(...arr);
        handle();
      },
      async read(ms) {
        if (out.length) {
          const chunk = Uint8Array.from(out.slice(0, 37)); // arrive in uneven chunks
          out = out.slice(37);
          return chunk;
        }
        await new Promise((r) => setTimeout(r, Math.min(ms, 15)));
        return null;
      },
      async setDTR(on) {
        if (on && !dtr) {
          dev.resets += 1;
          if (kind === "optiboot") inBoot = true;
          if (kind === "esp32") reply(Array.from(new TextEncoder().encode("ESP-ROM:esp32s3-20210327\r\nrst:0x1 (POWERON),boot:0x8 (SPI_FAST_FLASH_BOOT)\r\n")));
        }
        dtr = on;
      },
      async close() {}
    };
  };
  dev.onlyHandshake = () => dev.writes.every((w) => w.length === 2 && w[0] === 0x30 && w[1] === 0x20);
  return dev;
}

test("upload: Blink is written to a fake Uno bootloader page by page and read back", async () => {
  const { uploadStk500 } = await import("../lib/upload/stk500.js");
  const { parseIntelHexImage } = await import("../lib/avr/hex.js");
  const hex = await fixture("blink.hex");
  const dev = fakeBoard();
  const steps = [];
  const out = await uploadStk500({ openAt: dev.openAt, hex, board: "uno", onProgress: (p) => steps.push(p) });
  const image = parseIntelHexImage(hex, 0x8000, 0xff);
  assert.equal(out.chip, "ATmega328P");
  assert.equal(out.bytes, image.end);
  assert.deepEqual(dev.flash.subarray(0, image.end), image.flash.subarray(0, image.end));
  assert.equal(dev.pagesWritten, Math.ceil(image.end / 128));
  assert.equal(steps.at(-1).percent, 100);
  assert.ok(steps.some((s) => s.step === "verify"));
  // The handshake came first, and the signature was read before the first page.
  const first = dev.writes.findIndex((w) => w[0] === 0x64);
  const sig = dev.writes.findIndex((w) => w[0] === 0x75);
  assert.ok(sig >= 0 && sig < first);
  assert.deepEqual(dev.writes.at(-1), [0x51, 0x20]); // left the bootloader → the sketch starts
});

test("upload: an old-bootloader Nano is found at 57600 after 115200 gets no answer", async () => {
  const { uploadStk500 } = await import("../lib/upload/stk500.js");
  const dev = fakeBoard({ baud: 57600 });
  const out = await uploadStk500({ openAt: dev.openAt, hex: await fixture("blink.hex"), board: "nano" });
  assert.equal(out.baud, 57600);
  assert.deepEqual(dev.opened, [115200, 57600]);
  assert.ok(dev.pagesWritten > 0);
});

test("upload: an ESP32, an echoing sketch and a reply-to-anything port get nothing but the handshake", async () => {
  const { uploadStk500 } = await import("../lib/upload/stk500.js");
  const hex = await fixture("blink.hex");
  for (const kind of ["esp32", "echo"]) {
    const dev = fakeBoard({ kind });
    await assert.rejects(uploadStk500({ openAt: dev.openAt, hex, board: "uno" }), (e) => e.code === "NO_BOOTLOADER" && /Nothing was written/.test(e.message), kind);
    assert.ok(dev.writes.length > 0 && dev.onlyHandshake(), `${kind}: only GET_SYNC was sent`);
  }
  const yes = fakeBoard({ kind: "yes-man" });
  await assert.rejects(uploadStk500({ openAt: yes.openAt, hex, board: "uno" }), (e) => e.code === "NO_REPLY");
  assert.equal(yes.writes.filter((w) => w[0] === 0x64 || w[0] === 0x55).length, 0, "no address or page was sent");
});

test("upload: a bootloader on the wrong chip (a Mega) is refused before any write; oversized sketches never open the port", async () => {
  const { uploadStk500 } = await import("../lib/upload/stk500.js");
  const hex = await fixture("blink.hex");
  const mega = fakeBoard({ sig: [0x1e, 0x98, 0x01] });
  await assert.rejects(uploadStk500({ openAt: mega.openAt, hex, board: "uno" }), (e) => e.code === "WRONG_CHIP" && /1e9801/.test(e.message));
  assert.equal(mega.pagesWritten, 0);
  assert.equal(mega.writes.filter((w) => w[0] === 0x64 || w[0] === 0x55).length, 0);

  const big = fakeBoard();
  await assert.rejects(uploadStk500({ openAt: big.openAt, hex: ":01780000FF88\n:00000001FF\n", board: "nano" }), (e) => e.code === "TOO_BIG");
  assert.equal(big.opened.length, 0);
  await assert.rejects(uploadStk500({ openAt: big.openAt, hex, board: "esp32" }), (e) => e.code === "BOARD");

  const ctl = new AbortController();
  ctl.abort();
  const c = fakeBoard();
  await assert.rejects(uploadStk500({ openAt: c.openAt, hex, board: "uno", signal: ctl.signal }), (e) => e.code === "CANCELLED");
  assert.equal(c.pagesWritten, 0);
});

test("upload guard: Espressif ports are refused; ESP32 bridge chips and unknown ports need a yes", async () => {
  const { classifyPort } = await import("../lib/upload/guard.js");
  assert.equal(classifyPort({ usbVendorId: 0x303a, usbProductId: 0x1001 }).verdict, "refuse");
  assert.equal(classifyPort({ usbVendorId: 0x2341, usbProductId: 0x0043 }).verdict, "arduino");
  assert.equal(classifyPort({ usbVendorId: 0x1a86, usbProductId: 0x7523 }).verdict, "arduino");
  assert.equal(classifyPort({ usbVendorId: 0x0403, usbProductId: 0x6001 }).verdict, "arduino");
  const cp = classifyPort({ usbVendorId: 0x10c4, usbProductId: 0xea60 });
  assert.equal(cp.verdict, "ask");
  assert.match(cp.message, /ESP32 boards also use/);
  assert.equal(classifyPort({ usbVendorId: 0x1a86, usbProductId: 0x55d3 }).verdict, "ask");
  assert.equal(classifyPort({}).verdict, "ask");
  assert.equal(classifyPort(null).verdict, "ask");
});
