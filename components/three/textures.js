/**
 * Canvas-drawn textures for the 3D bench: breadboard tops, PCB silkscreen, chip markings and the
 * table mat. Drawn once per kind and cached; nothing is downloaded.
 */

import * as THREE from "three";

const cache = new Map();
const PX = 40; // texture pixels per pitch (0.1")

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  return c;
}

function finish(c, { repeat = null, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.needsUpdate = true;
  return t;
}

function cached(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

const font = (px, weight = 600, mono = false) =>
  `${weight} ${px}px ${mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : "ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"}`;

/** Self-healing cutting mat: one tile = 1" (10 pitch) with a faint half-inch line. */
export function matTexture() {
  return cached("mat", () => {
    const n = 256;
    const c = canvas(n, n);
    const g = c.getContext("2d");
    g.fillStyle = "#3c6b5b";
    g.fillRect(0, 0, n, n);
    // Slight speckle so it doesn't read as flat plastic.
    for (let i = 0; i < 900; i += 1) {
      g.fillStyle = Math.random() < 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.05)";
      g.fillRect(Math.random() * n, Math.random() * n, 2, 2);
    }
    g.strokeStyle = "rgba(226,240,233,0.16)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(n / 2 + 0.5, 0);
    g.lineTo(n / 2 + 0.5, n);
    g.moveTo(0, n / 2 + 0.5);
    g.lineTo(n, n / 2 + 0.5);
    g.stroke();
    g.strokeStyle = "rgba(236,246,240,0.42)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(1, 0);
    g.lineTo(1, n);
    g.moveTo(0, 1);
    g.lineTo(n, 1);
    g.stroke();
    return finish(c, { repeat: [1, 1] });
  });
}

/** Top face of a breadboard (holes, rail stripes, letters and numbers). */
export function breadboardTexture(def) {
  return cached(`bb:${def.type}`, () => {
    const b = def.box;
    const c = canvas(b.w * PX, b.h * PX);
    const g = c.getContext("2d");
    g.fillStyle = "#f4f1ea";
    g.fillRect(0, 0, c.width, c.height);
    // Centre channel and rail separators.
    g.fillStyle = "#e4dfd3";
    g.fillRect(PX * 1, PX * 10.15, c.width - PX * 2, PX * 0.7);
    g.fillStyle = "#ebe6da";
    g.fillRect(0, PX * 3.2, c.width, PX * 0.12);
    g.fillRect(0, PX * 17.7, c.width, PX * 0.12);
    // Rail stripes.
    const stripe = (y, color) => {
      g.fillStyle = color;
      g.fillRect(PX * 2.2, PX * y - 2, c.width - PX * 4.4, 4);
    };
    stripe(0.35, "#dc2626");
    stripe(2.65, "#2563eb");
    stripe(18.35, "#dc2626");
    stripe(20.65, "#2563eb");
    if (def.geometry.railHoles >= 50) {
      // A faint mark where split rails break (only drawn as a hint).
      g.fillStyle = "rgba(148,163,184,0.25)";
      g.fillRect(c.width / 2 - 2, PX * 0.2, 4, PX * 2.6);
      g.fillRect(c.width / 2 - 2, PX * 18.2, 4, PX * 2.6);
    }
    // Holes.
    for (const pin of def.pins) {
      const x = pin.x * PX;
      const y = pin.y * PX;
      const r = PX * 0.2;
      g.fillStyle = "#3f3f46";
      g.beginPath();
      g.roundRect(x - r, y - r, r * 2, r * 2, 3);
      g.fill();
      g.fillStyle = "#18181b";
      g.fillRect(x - r * 0.55, y - r * 0.55, r * 1.1, r * 1.1);
    }
    // Labels.
    g.fillStyle = "#8a8578";
    g.font = font(PX * 0.42, 600, true);
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const [row, y] of Object.entries(def.geometry.rowY)) {
      g.fillText(row, PX * 0.75, y * PX);
      g.fillText(row, c.width - PX * 0.75, y * PX);
    }
    for (let col = 1; col <= def.geometry.columns; col += 1) {
      if (col !== 1 && col % 5) continue;
      g.fillText(String(col), (col + 1) * PX, PX * 3.95);
      g.fillText(String(col), (col + 1) * PX, PX * 17.05);
    }
    g.fillStyle = "#dc2626";
    g.font = font(PX * 0.6, 700);
    g.fillText("+", PX * 0.75, PX * 1);
    g.fillText("+", PX * 0.75, PX * 19);
    g.fillStyle = "#2563eb";
    g.fillText("−", PX * 0.75, PX * 2);
    g.fillText("−", PX * 0.75, PX * 20);
    return finish(c);
  });
}

function pinLabelSide(def, pin) {
  const b = def.box;
  const dl = pin.x - b.x;
  const dr = b.x + b.w - pin.x;
  const dt = pin.y - b.y;
  const db = b.y + b.h - pin.y;
  const m = Math.min(dl, dr, dt, db);
  if (m === dl) return "left";
  if (m === dr) return "right";
  if (m === dt) return "top";
  return "bottom";
}

// "D11 ~" prints as "D11~" so labels next to tall parts (the Nano's USB socket) stay clear of them.
const shortLabel = (pin) => pin.label.split(/\s[·(]/)[0].replace(/\s+$/, "").replace(/ \(.*$/, "").replace(/ ~$/, "~");

/**
 * Silkscreen for a board or module PCB: pads, pin labels and the part name. `extra(g, PX)` draws
 * part-specific markings in the same coordinates (pitch units, origin at the box corner).
 */
export function pcbTexture(def, { color, ink = "#f8fafc", pad = "#d4a84f", title, subtitle, extra, labels = true } = {}) {
  return cached(`pcb:${def.type}`, () => {
    const b = def.box;
    const c = canvas(b.w * PX, b.h * PX);
    const g = c.getContext("2d");
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    // Subtle copper pour texture.
    g.globalAlpha = 0.07;
    g.fillStyle = "#ffffff";
    for (let y = 0; y < c.height; y += 6) g.fillRect(0, y, c.width, 1);
    g.globalAlpha = 1;
    // Edge line.
    g.strokeStyle = "rgba(255,255,255,0.22)";
    g.lineWidth = 3;
    g.strokeRect(PX * 0.25, PX * 0.25, c.width - PX * 0.5, c.height - PX * 0.5);
    const lx = (x) => (x - b.x) * PX;
    const ly = (y) => (y - b.y) * PX;
    if (extra) {
      g.save();
      extra(g, PX, lx, ly);
      g.restore();
    }
    for (const pin of def.pins) {
      const x = lx(pin.x);
      const y = ly(pin.y);
      g.fillStyle = pad;
      g.beginPath();
      g.arc(x, y, PX * 0.33, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#3b3b3b";
      g.beginPath();
      g.arc(x, y, PX * 0.15, 0, Math.PI * 2);
      g.fill();
      if (!labels) continue;
      const side = pinLabelSide(def, pin);
      g.fillStyle = ink;
      g.font = font(PX * 0.36, 700, true);
      g.textBaseline = "middle";
      const text = shortLabel(pin);
      if (side === "left") {
        g.textAlign = "left";
        g.fillText(text, x + PX * 0.55, y);
      } else if (side === "right") {
        g.textAlign = "right";
        g.fillText(text, x - PX * 0.55, y);
      } else {
        g.save();
        g.translate(x, y + (side === "top" ? PX * 0.55 : -PX * 0.55));
        g.rotate(-Math.PI / 2);
        g.textAlign = side === "top" ? "right" : "left";
        g.fillText(text, 0, 0);
        g.restore();
      }
    }
    if (title) {
      g.fillStyle = ink;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = font(PX * (title.size || 0.62), 800);
      g.fillText(title.text, lx(title.x), ly(title.y));
      if (subtitle) {
        g.font = font(PX * 0.38, 600);
        g.fillText(subtitle.text, lx(subtitle.x), ly(subtitle.y));
      }
    }
    return finish(c);
  });
}

/** Top marking of a chip / metal can. */
export function markingTexture(key, { w, h, color, ink = "#e5e7eb", lines = [], dot = false, metal = false }) {
  return cached(`mark:${key}`, () => {
    const c = canvas(w * PX, h * PX);
    const g = c.getContext("2d");
    if (metal) {
      const grad = g.createLinearGradient(0, 0, c.width, c.height);
      grad.addColorStop(0, "#d9dde3");
      grad.addColorStop(0.5, "#b9bfc8");
      grad.addColorStop(1, "#cfd4db");
      g.fillStyle = grad;
    } else g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = ink;
    g.textAlign = "center";
    g.textBaseline = "middle";
    lines.forEach((ln, i) => {
      g.font = font(PX * (ln.size || 0.45), ln.weight || 700, ln.mono);
      g.fillText(ln.text, c.width / 2, c.height * (ln.at ?? (i + 1) / (lines.length + 1)));
    });
    if (dot) {
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.beginPath();
      g.arc(PX * 0.5, PX * 0.5, PX * 0.18, 0, Math.PI * 2);
      g.fill();
    }
    return finish(c);
  });
}

/** ESP32 module antenna area: meandering copper trace on the module PCB. */
export function antennaTexture() {
  return cached("antenna", () => {
    const w = 7.2 * PX;
    const h = 2.8 * PX;
    const c = canvas(w, h);
    const g = c.getContext("2d");
    g.fillStyle = "#1b1f2a";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#b08d3c";
    g.lineWidth = PX * 0.16;
    g.beginPath();
    const top = PX * 0.5;
    const bottom = h - PX * 0.6;
    let x = PX * 0.6;
    g.moveTo(x, bottom);
    const step = PX * 0.55;
    let up = true;
    while (x < w - PX * 0.8) {
      g.lineTo(x, up ? top : bottom);
      x += step;
      g.lineTo(x, up ? top : bottom);
      up = !up;
    }
    g.stroke();
    return finish(c);
  });
}

/** Character LCD / OLED glass. */
export function screenTexture(key, { w, h, bg, fg, grid = null, text = [] }) {
  return cached(`screen:${key}`, () => {
    const c = canvas(w * PX, h * PX);
    const g = c.getContext("2d");
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    if (grid) {
      const cw = (c.width - PX) / grid.cols;
      const ch = (c.height - PX * 1.2) / grid.rows;
      g.fillStyle = fg;
      for (let r = 0; r < grid.rows; r += 1) {
        for (let k = 0; k < grid.cols; k += 1) g.fillRect(PX * 0.5 + k * cw + 2, PX * 0.6 + r * ch + 2, cw - 4, ch - 4);
      }
    }
    g.fillStyle = "rgba(255,255,255,0.08)";
    g.fillRect(0, 0, c.width, c.height * 0.4);
    text.forEach((t) => {
      g.fillStyle = t.color;
      g.font = font(PX * t.size, 600, true);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(t.text, c.width / 2, c.height * t.at);
    });
    return finish(c);
  });
}

/** Grille / mesh pattern (DHT22 front, ultrasonic transducers). */
export function meshTexture(key, { bg, fg, holes = 7, round = false }) {
  return cached(`mesh:${key}`, () => {
    const s = 256;
    const c = canvas(s, s);
    const g = c.getContext("2d");
    g.fillStyle = bg;
    g.fillRect(0, 0, s, s);
    g.fillStyle = fg;
    const step = s / holes;
    for (let y = 0; y < holes; y += 1) {
      for (let x = 0; x < holes; x += 1) {
        const cx = x * step + step / 2 + (round && y % 2 ? step / 2 : 0);
        const cy = y * step + step / 2;
        g.beginPath();
        if (round) g.arc(cx, cy, step * 0.28, 0, Math.PI * 2);
        else g.roundRect(cx - step * 0.3, cy - step * 0.18, step * 0.6, step * 0.36, 4);
        g.fill();
      }
    }
    return finish(c);
  });
}

/** Resistor body with colour bands (value-specific). */
export function resistorTexture(ohms) {
  const COLORS = ["#111827", "#7c2d12", "#dc2626", "#ea580c", "#facc15", "#16a34a", "#2563eb", "#7c3aed", "#6b7280", "#f8fafc"];
  return cached(`res:${ohms}`, () => {
    // Cylinders map the texture's height along their length, so bands run across the canvas.
    const c = canvas(64, 512);
    const g = c.getContext("2d");
    g.fillStyle = "#d9b98c";
    g.fillRect(0, 0, 64, 512);
    const r = Number(ohms);
    const bands = [];
    if (Number.isFinite(r) && r > 0) {
      let exp = Math.floor(Math.log10(r)) - 1;
      let sig = Math.round(r / 10 ** exp);
      if (sig >= 100) {
        sig = Math.round(sig / 10);
        exp += 1;
      }
      bands.push(COLORS[Math.floor(sig / 10)], COLORS[sig % 10], exp >= 0 ? COLORS[Math.min(exp, 9)] : "#c9a227");
    }
    bands.forEach((col, i) => {
      g.fillStyle = col;
      g.fillRect(0, 98 + i * 72, 64, 36);
    });
    g.fillStyle = "#c9a227";
    g.fillRect(0, 378, 64, 36);
    return finish(c);
  });
}

/** 4 × 4 membrane keypad face (w × h pitches): white digit keys, red letter keys, blue * and #. */
export function keypadTexture(w, h) {
  return cached("keypad", () => {
    const c = canvas(w * PX, h * PX);
    const g = c.getContext("2d");
    g.fillStyle = "#111827";
    g.fillRect(0, 0, c.width, c.height);
    const keys = [["1", "2", "3", "A"], ["4", "5", "6", "B"], ["7", "8", "9", "C"], ["*", "0", "#", "D"]];
    const m = 1.2 * PX;
    const kw = (c.width - 2 * m) / 4;
    const kh = (c.height - 2 * m) / 4;
    keys.forEach((row, r) =>
      row.forEach((k, col) => {
        const blue = r === 3 && col !== 1;
        const red = col === 3;
        g.fillStyle = red ? "#dc2626" : blue ? "#2563eb" : "#f8fafc";
        const x = m + col * kw + 0.35 * PX;
        const y = m + r * kh + 0.35 * PX;
        g.beginPath();
        g.roundRect ? g.roundRect(x, y, kw - 0.7 * PX, kh - 0.7 * PX, 0.4 * PX) : g.rect(x, y, kw - 0.7 * PX, kh - 0.7 * PX);
        g.fill();
        g.fillStyle = red || blue ? "#f8fafc" : "#111827";
        g.font = font(PX * 1.6, 700);
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(k, m + (col + 0.5) * kw, m + (r + 0.5) * kh);
      })
    );
    return finish(c);
  });
}
