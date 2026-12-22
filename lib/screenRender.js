/**
 * Draws what an emulated module shows (from the running sketch) onto a canvas, for the 2D and 3D
 * benches. Browser only.
 *   oled — 128×64 / 128×32 pixels, white on black, dimmed by the sketch's contrast setting;
 *   lcd  — 16×2 characters on the green backlight; 0–7 are the sketch's custom characters;
 *   digits — TM1637 4-digit 7-segment display (bit 0 = a … bit 6 = g, bit 7 of digit 2 = colon);
 *   matrix — MAX7219 8×8 red LED matrix (row byte, bit 7 = left column).
 */

export const LCD_COLORS = { on: "#9bc53d", off: "#3f5a14", ink: "#1a2e05", inkOff: "#24380a", cell: "rgba(26,46,5,0.07)" };

function drawOled(g, s, W, H) {
  g.fillStyle = "#020408";
  g.fillRect(0, 0, W, H);
  if (!s.on) return;
  const sx = W / s.w;
  const sy = H / (s.h === 32 ? 32 : 64);
  const a = 0.55 + 0.45 * Math.min(1, (s.contrast ?? 127) / 160);
  g.fillStyle = `rgba(226,240,255,${a.toFixed(2)})`;
  for (let y = 0; y < s.h; y++) {
    let run = -1;
    for (let x = 0; x <= s.w; x++) {
      const on = x < s.w && s.px[y * s.w + x];
      if (on && run < 0) run = x;
      if (!on && run >= 0) {
        g.fillRect(run * sx, y * sy, (x - run) * sx, sy);
        run = -1;
      }
    }
  }
}

function drawLcd(g, s, W, H) {
  const lit = s.backlight;
  g.fillStyle = lit ? LCD_COLORS.on : LCD_COLORS.off;
  g.fillRect(0, 0, W, H);
  const padX = W * 0.035;
  const padY = H * 0.12;
  const cw = (W - padX * 2) / 16;
  const ch = (H - padY * 2) / 2;
  const dotW = (cw * 0.86) / 5;
  const dotH = (ch * 0.86) / 8;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 16; c++) {
      const x0 = padX + c * cw;
      const y0 = padY + r * ch;
      g.fillStyle = LCD_COLORS.cell;
      g.fillRect(x0, y0, cw * 0.86, ch * 0.86);
      if (!s.on) continue;
      const code = s.rows[r][c];
      g.fillStyle = lit ? LCD_COLORS.ink : LCD_COLORS.inkOff;
      if (code < 16) {
        const base = (code & 7) * 8;
        for (let yy = 0; yy < 8; yy++) {
          const bits = s.cgram[base + yy] || 0;
          for (let xx = 0; xx < 5; xx++) if (bits & (1 << (4 - xx))) g.fillRect(x0 + xx * dotW, y0 + yy * dotH, dotW * 0.9, dotH * 0.9);
        }
      } else if (code !== 0x20) {
        g.font = `600 ${Math.round(ch * 0.78)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        g.textAlign = "center";
        g.textBaseline = "middle";
        const chr = code === 0xdf ? "°" : code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : "▯";
        g.fillText(chr, x0 + cw * 0.43, y0 + ch * 0.47);
      }
      if (s.cursor && s.cursor.row === r && s.cursor.col === c) g.fillRect(x0, y0 + ch * 0.78, cw * 0.86, ch * 0.08);
    }
  }
}

export const SEG_COLORS = { on: "#ff3b30", off: "#3a1414", body: "#0b0d10" };

/** Segment rectangles (fractions of a w × h digit cell): a b c d e f g. */
const SEGS = [
  [0.2, 0.04, 0.6, 0.09],
  [0.76, 0.1, 0.1, 0.36],
  [0.76, 0.54, 0.1, 0.36],
  [0.2, 0.87, 0.6, 0.09],
  [0.14, 0.54, 0.1, 0.36],
  [0.14, 0.1, 0.1, 0.36],
  [0.2, 0.455, 0.6, 0.09]
];

function drawDigits(g, s, W, H) {
  g.fillStyle = SEG_COLORS.body;
  g.fillRect(0, 0, W, H);
  const lit = s.on !== false;
  const alpha = 0.45 + 0.55 * Math.min(1, (s.brightness ?? 7) / 7);
  const padX = W * 0.04;
  const cw = (W - padX * 2) / 4;
  const top = H * 0.1;
  const ch = H * 0.8;
  const seg = (on, x, y, w, h) => {
    g.globalAlpha = on ? alpha : 1;
    g.fillStyle = on ? SEG_COLORS.on : SEG_COLORS.off;
    const r = Math.min(w, h) / 2;
    g.beginPath();
    g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h);
    g.fill();
  };
  for (let d = 0; d < 4; d++) {
    const bits = lit ? s.segs?.[d] || 0 : 0;
    const x0 = padX + d * cw + (d >= 2 ? cw * 0.06 : 0);
    SEGS.forEach(([fx, fy, fw, fh], k) => seg(Boolean(bits & (1 << k)), x0 + fx * cw * 0.88, top + fy * ch, fw * cw * 0.88, fh * ch));
  }
  // Colon between digits 2 and 3 (digit 2's dot bit on the common TM1637 boards).
  const colon = lit && Boolean((s.segs?.[1] || 0) & 0x80);
  const cx = padX + 2 * cw - cw * 0.02;
  const dot = cw * 0.09;
  seg(colon, cx - dot / 2, top + ch * 0.28, dot, dot);
  seg(colon, cx - dot / 2, top + ch * 0.64, dot, dot);
  g.globalAlpha = 1;
}

function drawMatrix(g, s, W, H) {
  g.fillStyle = SEG_COLORS.body;
  g.fillRect(0, 0, W, H);
  const lit = s.on !== false;
  const alpha = 0.4 + 0.6 * Math.min(1, ((s.intensity ?? 15) + 1) / 16);
  const cell = Math.min(W, H) / 8;
  for (let r = 0; r < 8; r++) {
    const bits = lit ? (s.test ? 0xff : s.rows?.[r] || 0) : 0;
    for (let c = 0; c < 8; c++) {
      const on = Boolean(bits & (0x80 >> c));
      g.globalAlpha = on ? alpha : 1;
      g.fillStyle = on ? SEG_COLORS.on : SEG_COLORS.off;
      g.beginPath();
      g.arc((c + 0.5) * cell, (r + 0.5) * cell, cell * 0.36, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;
}

/** Draw `state` filling a canvas of W × H device pixels. Returns false for states it can't draw. */
export function drawScreen(g, state, W, H) {
  if (!state) return false;
  if (state.kind === "oled") drawOled(g, state, W, H);
  else if (state.kind === "lcd") drawLcd(g, state, W, H);
  else if (state.kind === "digits") drawDigits(g, state, W, H);
  else if (state.kind === "matrix") drawMatrix(g, state, W, H);
  else return false;
  return true;
}

/** Canvas size that keeps pixels crisp: OLED 4 px per dot, LCD 640 × 160, digits 576 × 224, matrix 256². */
export function screenCanvasSize(state) {
  if (state?.kind === "oled") return [512, state.h === 32 ? 128 : 256];
  if (state?.kind === "digits") return [576, 224];
  if (state?.kind === "matrix") return [256, 256];
  return [640, 160];
}

/** The screen as an image URL (for SVG), or null. */
export function screenDataUrl(state) {
  if (typeof document === "undefined" || !state) return null;
  const [W, H] = screenCanvasSize(state);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  if (!drawScreen(c.getContext("2d"), state, W, H)) return null;
  return c.toDataURL();
}

/** "#rrggbb" for a strip LED, or null when it's off. */
export function ledColor(rgb) {
  if (!rgb || (rgb[0] | rgb[1] | rgb[2]) === 0) return null;
  // Scale up so dim values stay visible on screen (a real LED at 10/255 still glows).
  const m = Math.max(rgb[0], rgb[1], rgb[2]);
  const k = m < 255 ? Math.min(255 / m, 1 + (255 - m) / 128) : 1;
  return `#${rgb.map((v) => Math.min(255, Math.round(v * k)).toString(16).padStart(2, "0")).join("")}`;
}
