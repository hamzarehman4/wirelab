/**
 * Serial Plotter parsing (Arduino IDE 2 format): a line is split on spaces, tabs and commas; a token
 * "label:value" names its series, plain numbers become "value 1", "value 2"… by position.
 */

/** One line → [[label, value], …] (null when the line has no numbers). */
export function parsePlotLine(line) {
  const out = [];
  let n = 0;
  let pending = null; // "temp:" followed by its number as the next token ("temp: 23.5")
  for (const tok of String(line).trim().split(/[\s,]+/)) {
    if (!tok) continue;
    const c = tok.lastIndexOf(":");
    const label = c > 0 ? tok.slice(0, c) : pending;
    const raw = c > 0 ? tok.slice(c + 1) : tok;
    pending = c > 0 && c === tok.length - 1 ? tok.slice(0, c) : null;
    if (raw === "" || !/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(raw)) continue;
    n += 1;
    out.push([label || `value ${n}`, Number(raw)]);
  }
  return out.length ? out : null;
}

