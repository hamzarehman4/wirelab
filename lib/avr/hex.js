/**
 * Intel HEX → flash image for the virtual board. Handles data (00), end (01), extended segment (02)
 * and extended linear (04) records; checks every record's checksum.
 */

/**
 * @param {string} text
 * @param {number} [flashBytes] size of the program memory (ATmega328P: 32 KB)
 * @returns {Uint8Array}
 */
export function parseIntelHex(text, flashBytes = 0x8000) {
  return parseIntelHexImage(text, flashBytes).flash;
}

/**
 * Like parseIntelHex, and also says where the program ends (for uploading only the pages it uses).
 * @param {string} text
 * @param {number} [flashBytes]
 * @param {number} [fill] value for bytes the HEX doesn't set (erased flash reads 0xFF)
 * @returns {{ flash: Uint8Array, end: number }}
 */
export function parseIntelHexImage(text, flashBytes = 0x8000, fill = 0) {
  const flash = new Uint8Array(flashBytes);
  if (fill) flash.fill(fill);
  let end = 0;
  let base = 0;
  let sawEnd = false;
  let sawData = false;
  const lines = String(text || "").split(/\r?\n/);
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln].trim();
    if (!line) continue;
    if (line[0] !== ":" || line.length < 11 || (line.length - 1) % 2) throw new Error(`HEX line ${ln + 1} is malformed.`);
    const bytes = new Uint8Array((line.length - 1) / 2);
    for (let i = 0; i < bytes.length; i++) {
      const b = parseInt(line.substr(1 + i * 2, 2), 16);
      if (Number.isNaN(b)) throw new Error(`HEX line ${ln + 1} is malformed.`);
      bytes[i] = b;
    }
    const count = bytes[0];
    if (bytes.length !== count + 5) throw new Error(`HEX line ${ln + 1} has the wrong length.`);
    let sum = 0;
    for (const b of bytes) sum = (sum + b) & 0xff;
    if (sum !== 0) throw new Error(`HEX line ${ln + 1} fails its checksum.`);
    const addr = (bytes[1] << 8) | bytes[2];
    const type = bytes[3];
    if (type === 0) {
      const at = base + addr;
      if (at + count > flash.length) throw new Error("The program is larger than the board's memory.");
      flash.set(bytes.subarray(4, 4 + count), at);
      end = Math.max(end, at + count);
      sawData = true;
    } else if (type === 1) {
      sawEnd = true;
      break;
    } else if (type === 2) {
      base = ((bytes[4] << 8) | bytes[5]) << 4;
    } else if (type === 4) {
      base = ((bytes[4] << 8) | bytes[5]) << 16;
    }
    // 03 / 05 (start address) don't matter for AVR.
  }
  if (!sawEnd || !sawData) throw new Error("The HEX file is incomplete.");
  return { flash, end };
}
