"use client";

import { memo, useMemo, useSyncExternalStore } from "react";
import { PITCH } from "../lib/constants";
import { glowColor } from "../lib/dc";
import { ledColor, screenDataUrl } from "../lib/screenRender";

/**
 * Flat SVG drawings of parts in local coordinates (1 pitch = PITCH units). The canvas positions
 * and rotates the group; pins are drawn here so they line up with the data exactly.
 */

const P = PITCH;
const BAND_COLORS = ["#111827", "#7c2d12", "#dc2626", "#ea580c", "#facc15", "#16a34a", "#2563eb", "#7c3aed", "#6b7280", "#f8fafc"];
const LED_COLORS = { red: "#ef4444", green: "#22c55e", yellow: "#eab308", blue: "#3b82f6", white: "#e2e8f0" };
const LEG = "#94a3b8";

function resistorBands(ohms) {
  const r = Number(ohms);
  if (!Number.isFinite(r) || r <= 0) return [];
  let exp = Math.floor(Math.log10(r)) - 1;
  let sig = Math.round(r / 10 ** exp);
  if (sig >= 100) {
    sig = Math.round(sig / 10);
    exp += 1;
  }
  return [BAND_COLORS[Math.floor(sig / 10)], BAND_COLORS[sig % 10], exp >= 0 ? BAND_COLORS[Math.min(exp, 9)] : "#ca8a04", "#ca8a04"];
}

function Leg({ x, y1, y2 }) {
  return <line x1={x * P} y1={y1 * P} x2={x * P} y2={y2 * P} stroke={LEG} strokeWidth={1.4} strokeLinecap="round" />;
}

function PinPad({ x, y, shape = "square" }) {
  return shape === "round" ? (
    <circle cx={x * P} cy={y * P} r={1.6} fill="#64748b" />
  ) : (
    <rect x={x * P - 2.2} y={y * P - 2.2} width={4.4} height={4.4} rx={0.6} fill="#d4a72c" stroke="#a16207" strokeWidth={0.5} />
  );
}

function PinLabel({ pin, side, def }) {
  const fs = 3.6;
  const name = pin.label.split(/\s[·(]/)[0].replace(/\s+$/, "");
  if (side === "left") return <text x={pin.x * P + 3.4} y={pin.y * P + 1.3} fontSize={fs} fill="#e2e8f0" fontFamily="ui-monospace, monospace">{name}</text>;
  if (side === "right") return <text x={pin.x * P - 3.4} y={pin.y * P + 1.3} fontSize={fs} fill="#e2e8f0" textAnchor="end" fontFamily="ui-monospace, monospace">{name}</text>;
  const below = side === "bottom";
  return (
    <text
      x={pin.x * P}
      y={pin.y * P + (below ? -3.4 : 6.2)}
      fontSize={fs}
      fill={def.art.dark ? "#334155" : "#e2e8f0"}
      textAnchor="middle"
      fontFamily="ui-monospace, monospace"
      transform={`rotate(-90 ${pin.x * P} ${pin.y * P + (below ? -3.4 : 6.2)})`}
      dominantBaseline="middle"
    >
      {name.length > 6 ? name.slice(0, 6) : name}
    </text>
  );
}

function Box({ def, fill, stroke = "rgba(15,23,42,0.35)", rx = 1.2 }) {
  const b = def.box;
  return <rect x={b.x * P} y={b.y * P} width={b.w * P} height={b.h * P} rx={rx * P / 4} fill={fill} stroke={stroke} strokeWidth={0.8} />;
}

function Breadboard({ def, properties }) {
  const g = def.geometry;
  const b = def.box;
  const railLine = (y, color) => <line x1={2.4 * P} x2={(b.w - 2.4) * P} y1={y * P} y2={y * P} stroke={color} strokeWidth={0.9} />;
  const split = properties?.splitRails && g.railHoles >= 50;
  return (
    <g>
      <rect x={0} y={0} width={b.w * P} height={b.h * P} rx={3} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={1} />
      <rect x={1 * P} y={10 * P} width={(b.w - 2) * P} height={1 * P} fill="#e2e8f0" />
      {railLine(0.35, "#ef4444")}
      {railLine(2.65, "#3b82f6")}
      {railLine(18.35, "#ef4444")}
      {railLine(20.65, "#3b82f6")}
      {split ? <line x1={(b.w / 2) * P} x2={(b.w / 2) * P} y1={0} y2={b.h * P} stroke="#f8fafc" strokeWidth={4} /> : null}
      {def.pins.map((pin) => (
        <rect key={pin.id} x={pin.x * P - 1.7} y={pin.y * P - 1.7} width={3.4} height={3.4} rx={0.5} fill="#475569" />
      ))}
      {Array.from({ length: g.columns }, (_, i) => i + 1)
        .filter((c) => c === 1 || c % 5 === 0)
        .map((c) => (
          <g key={c} fontSize={3.4} fill="#94a3b8" textAnchor="middle" fontFamily="ui-monospace, monospace">
            <text x={(c + 1) * P} y={3.95 * P}>{c}</text>
            <text x={(c + 1) * P} y={17.75 * P}>{c}</text>
          </g>
        ))}
      {Object.entries(g.rowY).map(([row, y]) => (
        <text key={row} x={0.7 * P} y={y * P + 1.2} fontSize={3.4} fill="#94a3b8" textAnchor="middle" fontFamily="ui-monospace, monospace">
          {row}
        </text>
      ))}
      <text x={0.7 * P} y={1 * P + 1.4} fontSize={4} fill="#ef4444" textAnchor="middle">+</text>
      <text x={0.7 * P} y={2 * P + 1.4} fontSize={4} fill="#3b82f6" textAnchor="middle">−</text>
      <text x={0.7 * P} y={19 * P + 1.4} fontSize={4} fill="#ef4444" textAnchor="middle">+</text>
      <text x={0.7 * P} y={20 * P + 1.4} fontSize={4} fill="#3b82f6" textAnchor="middle">−</text>
    </g>
  );
}

/** ESP32 DevKit V1 as it really looks: WROOM module with antenna trace, EN/BOOT, micro-USB. */
function Esp32Board({ def }) {
  const b = def.box;
  const meander = [];
  for (let i = 0, x = 2.4; x < 7.7; i += 1, x += 0.55) meander.push(`${i ? "L" : "M"}${x * P} ${(i % 2 ? -2.4 : -0.5) * P} L${(x + 0.55) * P} ${(i % 2 ? -2.4 : -0.5) * P}`);
  return (
    <g>
      <rect x={b.x * P} y={b.y * P} width={b.w * P} height={b.h * P} rx={1.6} fill="#15171c" stroke="#0b0c0f" strokeWidth={0.8} />
      <rect x={(b.x + 0.3) * P} y={(b.y + 0.3) * P} width={(b.w - 0.6) * P} height={(b.h - 0.6) * P} rx={1.2} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={0.5} />
      {/* WROOM module (18 × 25.5 mm): antenna area + metal shield, antenna end on the board edge */}
      <rect x={(5 - 9 / 2.54) * P} y={b.y * P} width={(18 / 2.54) * P} height={(25.5 / 2.54) * P} rx={0.6} fill="#1b1f2a" stroke="#0b0c0f" strokeWidth={0.5} />
      <path d={meander.join(" ")} fill="none" stroke="#b08d3c" strokeWidth={0.9} strokeLinejoin="round" />
      <rect x={1.65 * P} y={0.12 * P} width={6.7 * P} height={7.25 * P} rx={0.6} fill="#c3c8cf" stroke="#9aa1ab" strokeWidth={0.6} />
      <rect x={2 * P} y={0.45 * P} width={6 * P} height={6.6 * P} rx={0.4} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={0.4} />
      <text x={5 * P} y={2.4 * P} fontSize={3.8} fill="#4b5563" textAnchor="middle" fontWeight={700} fontFamily="ui-sans-serif, system-ui">ESPRESSIF</text>
      <text x={5 * P} y={3.8 * P} fontSize={2.9} fill="#4b5563" textAnchor="middle" fontWeight={600} fontFamily="ui-monospace, monospace">ESP32-WROOM-32</text>
      <text x={5 * P} y={5.2 * P} fontSize={2.2} fill="#6b7280" textAnchor="middle" fontFamily="ui-monospace, monospace">FCC ID 2AC7Z</text>
      {/* Regulator, USB-UART chip, small parts */}
      <rect x={1.7 * P} y={9.3 * P} width={2.6 * P} height={1.4 * P} rx={0.3} fill="#1f2023" stroke="#3f3f46" strokeWidth={0.4} />
      <rect x={5.8 * P} y={11.4 * P} width={2 * P} height={2 * P} rx={0.3} fill="#1f2023" stroke="#3f3f46" strokeWidth={0.4} />
      {[[4.3, 8.2], [5.3, 8.2], [1.9, 12], [7.3, 10]].map(([x, y]) => (
        <rect key={`${x}${y}`} x={x * P} y={y * P} width={0.6 * P} height={0.35 * P} fill="#a16207" />
      ))}
      <rect x={7.95 * P} y={13.75 * P} width={0.5 * P} height={0.3 * P} fill="#ef4444" />
      <rect x={7.95 * P} y={14.35 * P} width={0.5 * P} height={0.3 * P} fill="#3b82f6" />
      {/* EN / BOOT buttons and micro-USB */}
      {[
        [1.6, "EN"],
        [8.4, "BOOT"]
      ].map(([x, t]) => (
        <g key={t}>
          <rect x={(x - 0.8) * P} y={16 * P} width={1.6 * P} height={1.2 * P} rx={0.2} fill="#c3c8cf" stroke="#9aa1ab" strokeWidth={0.4} />
          <rect x={(x - 0.35) * P} y={16.35 * P} width={0.7 * P} height={0.5 * P} rx={0.1} fill="#1c1c1f" />
          <text x={x * P} y={15.5 * P} fontSize={2.2} fill="rgba(248,250,252,0.85)" textAnchor="middle" fontWeight={700} fontFamily="ui-monospace, monospace">{t}</text>
        </g>
      ))}
      <rect x={3.5 * P} y={(b.y + b.h - 1.8) * P} width={3 * P} height={2.2 * P} rx={0.4} fill="#c3c8cf" stroke="#9aa1ab" strokeWidth={0.6} />
      <rect x={3.9 * P} y={(b.y + b.h - 0.05) * P} width={2.2 * P} height={0.4 * P} rx={0.2} fill="#0b0b0c" />
      <text x={5 * P} y={15.4 * P} fontSize={3} fill="#f8fafc" textAnchor="middle" fontWeight={800} fontFamily="ui-sans-serif, system-ui">ESP32 DEVKIT V1</text>
      {def.pins.map((pin) => (
        <g key={pin.id}>
          <PinPad x={pin.x} y={pin.y} />
          <PinLabel pin={pin} def={def} side={pin.x === 0 ? "left" : "right"} />
        </g>
      ))}
    </g>
  );
}

const outlinePath = (pts) => `${pts.map(([x, y], i) => `${i ? "L" : "M"}${x * P} ${y * P}`).join(" ")} Z`;

function Holes({ def }) {
  return (def.holes || []).map((h) => <circle key={`${h.x},${h.y}`} cx={h.x * P} cy={h.y * P} r={(h.d / 2) * P} fill="#f8fafc" stroke="rgba(15,23,42,0.35)" strokeWidth={0.6} />);
}

/** Arduino Uno R3 from the A000066 drawing: notched outline, holes, header strips, jacks, DIP chip. */
function UnoBoard({ def }) {
  const top = def.pins.filter((p) => p.y === 0);
  const bottom = def.pins.filter((p) => p.y === 19);
  const strip = (pins) => {
    const xs = pins.map((p) => p.x);
    return { x: (Math.min(...xs) - 0.5) * P, w: (Math.max(...xs) - Math.min(...xs) + 1) * P };
  };
  const strips = [
    [top.filter((p) => p.x < 17), 0],
    [top.filter((p) => p.x > 17), 0],
    [bottom.filter((p) => p.x < 19), 19],
    [bottom.filter((p) => p.x > 19), 19]
  ];
  return (
    <g>
      <path d={outlinePath(def.outline)} fill="#0f6e7a" stroke="rgba(15,23,42,0.45)" strokeWidth={0.8} strokeLinejoin="round" />
      <Holes def={def} />
      {/* USB-B and barrel jack overhang the left edge */}
      <rect x={-2.58 * P} y={2.66 * P} width={6.56 * P} height={4.75 * P} rx={0.8} fill="#cbd5e1" stroke="#94a3b8" strokeWidth={0.6} />
      <rect x={-0.64 * P} y={15.32 * P} width={5.59 * P} height={3.57 * P} rx={0.8} fill="#111827" stroke="#020617" strokeWidth={0.6} />
      {/* DIP-28 ATmega328P */}
      <rect x={11.47 * P} y={12.16 * P} width={13.66 * P} height={2.76 * P} rx={0.8} fill="#1f2937" stroke="#0f172a" strokeWidth={0.6} />
      <circle cx={24.6 * P} cy={13.54 * P} r={0.25 * P} fill="#475569" />
      <text x={18.3 * P} y={13.54 * P} fontSize={3.4} fill="#cbd5e1" textAnchor="middle" dominantBaseline="middle" fontFamily="ui-monospace, monospace">
        ATmega328P
      </text>
      {/* Reset button, ICSP headers, crystal */}
      <rect x={0.91 * P} y={-0.83 * P} width={2.36 * P} height={2.36 * P} rx={0.6} fill="#cbd5e1" stroke="#94a3b8" strokeWidth={0.5} />
      <circle cx={2.09 * P} cy={0.35 * P} r={0.6 * P} fill="#b91c1c" />
      {[...[25.16, 26.16].flatMap((x) => [7.95, 8.95, 9.95].map((y) => [x, y])), ...[6.25, 7.25, 8.25].flatMap((x) => [1.29, 2.29].map((y) => [x, y]))].map(([x, y]) => (
        <rect key={`${x},${y}`} x={(x - 0.45) * P} y={(y - 0.45) * P} width={0.9 * P} height={0.9 * P} fill="#111827" />
      ))}
      <rect x={5.62 * P} y={8.8 * P} width={4.35 * P} height={1.83 * P} rx={0.9} fill="#cbd5e1" stroke="#94a3b8" strokeWidth={0.5} />
      {strips.map(([pins, y], i) => {
        const st = strip(pins);
        return <rect key={i} x={st.x} y={(y - 0.5) * P} width={st.w} height={P} fill="#111827" />;
      })}
      <text x={17 * P} y={2.7 * P} fontSize={3.6} fill="#f8fafc" textAnchor="middle" fontWeight={600} fontFamily="ui-sans-serif, system-ui">DIGITAL (PWM ~)</text>
      <text x={14.5 * P} y={17 * P} fontSize={3.6} fill="#f8fafc" textAnchor="middle" fontWeight={600} fontFamily="ui-sans-serif, system-ui">POWER</text>
      <text x={22.5 * P} y={17 * P} fontSize={3.6} fill="#f8fafc" textAnchor="middle" fontWeight={600} fontFamily="ui-sans-serif, system-ui">ANALOG IN</text>
      <text x={19.5 * P} y={8.6 * P} fontSize={6} fill="#f8fafc" textAnchor="middle" fontWeight={800} fontFamily="ui-sans-serif, system-ui">UNO</text>
      {def.pins.map((pin) => (
        <g key={pin.id}>
          <rect x={pin.x * P - 1.5} y={pin.y * P - 1.5} width={3} height={3} fill="#020617" />
          <PinLabel pin={pin} def={def} side={pin.y === 0 ? "top" : "bottom"} />
        </g>
      ))}
    </g>
  );
}

/** Arduino Nano from the A000005 drawing: 43.2 × 18 mm, corner holes in line with the pin rows. */
function NanoBoard({ def }) {
  const b = def.box;
  return (
    <g>
      <rect x={b.x * P} y={b.y * P} width={b.w * P} height={b.h * P} rx={0.6} fill="#1c5f9e" stroke="rgba(15,23,42,0.45)" strokeWidth={0.8} />
      <Holes def={def} />
      <rect x={(3 - 1.515) * P} y={(b.y - 0.5) * P} width={3.03 * P} height={3.62 * P} rx={0.5} fill="#cbd5e1" stroke="#94a3b8" strokeWidth={0.6} />
      <rect x={1.5 * P} y={3.4 * P} width={2.76 * P} height={2.76 * P} rx={0.3} fill="#1f2937" transform={`rotate(45 ${3 * P} ${4.8 * P})`} />
      <rect x={2.35 * P} y={7.41 * P} width={1.3 * P} height={1.3 * P} rx={0.3} fill="#cbd5e1" stroke="#94a3b8" strokeWidth={0.5} />
      <circle cx={3 * P} cy={8.06 * P} r={0.3 * P} fill="#f8fafc" />
      {[2, 3, 4].flatMap((x) => [13.94, 14.94].map((y) => [x, y])).map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x * P} cy={y * P} r={0.3 * P} fill="#d4a72c" />
      ))}
      <text x={3 * P} y={11.9 * P} fontSize={4.2} fill="#f8fafc" textAnchor="middle" fontWeight={700} fontFamily="ui-sans-serif, system-ui">NANO</text>
      {def.pins.map((pin) => (
        <g key={pin.id}>
          <PinPad x={pin.x} y={pin.y} />
          <PinLabel pin={pin} def={def} side={pin.x === 0 ? "left" : "right"} />
        </g>
      ))}
    </g>
  );
}

function Board({ def }) {
  if (def.type === "esp32-devkit") return <Esp32Board def={def} />;
  if (def.type === "arduino-uno") return <UnoBoard def={def} />;
  if (def.type === "arduino-nano") return <NanoBoard def={def} />;
  const a = def.art;
  const b = def.box;
  const usb = {
    bottom: { x: (b.x + b.w / 2 - 1.5) * P, y: (b.y + b.h - 1.6) * P, w: 3 * P, h: 2.2 * P },
    top: { x: (b.x + b.w / 2 - 1.5) * P, y: (b.y - 0.6) * P, w: 3 * P, h: 2.2 * P },
    left: { x: (b.x - 0.8) * P, y: (b.y + 3) * P, w: 3.4 * P, h: 4 * P }
  }[a.usb];
  const xs = def.pins.map((p) => p.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const ys = def.pins.map((p) => p.y);
  const vertical = new Set(xs).size === 2;
  const sideOf = (pin) => (vertical ? (pin.x === minX ? "left" : "right") : pin.y === Math.min(...ys) ? "top" : "bottom");
  return (
    <g>
      <Box def={def} fill={a.pcb} />
      {usb ? <rect {...usb} width={usb.w} height={usb.h} rx={1} fill="#cbd5e1" stroke="#94a3b8" strokeWidth={0.6} /> : null}
      {a.chip ? (
        <g>
          <rect x={a.chip.x * P} y={a.chip.y * P} width={a.chip.w * P} height={a.chip.h * P} rx={1} fill="#1f2937" stroke="#0f172a" strokeWidth={0.6} />
          <text x={(a.chip.x + a.chip.w / 2) * P} y={(a.chip.y + a.chip.h / 2) * P} fontSize={3.4} fill="#cbd5e1" textAnchor="middle" dominantBaseline="middle" fontFamily="ui-monospace, monospace">
            {a.chip.label}
          </text>
        </g>
      ) : null}
      <text
        x={(b.x + b.w / 2) * P}
        y={vertical ? (b.y + b.h - 3.3) * P : (b.y + b.h / 2 + 3) * P}
        fontSize={4.6}
        fill="#f8fafc"
        textAnchor="middle"
        fontWeight={600}
        fontFamily="ui-sans-serif, system-ui"
      >
        {a.label}
      </text>
      {def.pins.map((pin) => (
        <g key={pin.id}>
          <PinPad x={pin.x} y={pin.y} />
          <PinLabel pin={pin} def={def} side={sideOf(pin)} />
        </g>
      ))}
      {vertical && maxX - minX > 0 ? null : null}
    </g>
  );
}

const never = () => () => {};
/** False on the server and while its HTML is taken over by the browser, then true. */
const useInBrowser = () => useSyncExternalStore(never, () => true, () => false);

/** What the running sketch put on a module's screen, as an image over the screen glass (drawn on a canvas, so browser only). */
function LiveScreen({ rect, screen }) {
  const inBrowser = useInBrowser();
  const url = useMemo(() => (inBrowser ? screenDataUrl(screen) : null), [inBrowser, screen]);
  if (!url) return null;
  const crisp = screen.kind === "oled" || screen.kind === "lcd";
  return <image href={url} x={rect.x * P} y={rect.y * P} width={rect.w * P} height={rect.h * P} preserveAspectRatio="none" style={crisp ? { imageRendering: "pixelated" } : undefined} data-live-screen={screen.idle ? undefined : screen.kind} />;
}

const TRAFFIC = { red: 0, yellow: 1, green: 2 };

/** One drawn detail on a module board (positions in pitch units, top-left unless noted). */
function Feature({ f, glow, pose, screen, pcb }) {
  const X = f.x * P;
  const Y = f.y * P;
  switch (f.shape) {
    case "circle":
      return <circle cx={X} cy={Y} r={f.r * P} fill={f.fill} stroke="#64748b" strokeWidth={0.8} />;
    case "rect":
      return <rect x={X} y={Y} width={f.w * P} height={f.h * P} rx={1} fill={f.fill} stroke="#475569" strokeWidth={0.6} />;
    case "dome":
      return <circle cx={X} cy={Y} r={f.r * P} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={1} />;
    case "grille":
      return (
        <g>
          <rect x={X} y={Y} width={f.w * P} height={f.h * P} rx={1} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.6} />
          {Array.from({ length: 6 }, (_, k) => (
            <line key={k} x1={(f.x + 0.6) * P} x2={(f.x + f.w - 0.6) * P} y1={(f.y + 0.8 + k * 1.1) * P} y2={(f.y + 0.8 + k * 1.1) * P} stroke="#94a3b8" strokeWidth={0.8} />
          ))}
        </g>
      );
    case "chip":
      return <rect x={X} y={Y} width={f.w * P} height={f.h * P} rx={0.6} fill="#111827" stroke="#020617" strokeWidth={0.5} />;
    case "trimmer":
      // Blue multi-turn / single-turn trimmer with its brass adjusting screw.
      return (
        <g>
          <rect x={X} y={Y} width={1.8 * P} height={1.8 * P} rx={1.2} fill="#2563eb" stroke="#1e3a8a" strokeWidth={0.6} />
          <circle cx={X + 0.9 * P} cy={Y + 0.9 * P} r={0.5 * P} fill="#d4a72c" stroke="#a16207" strokeWidth={0.5} />
          <line x1={X + 0.55 * P} y1={Y + 0.9 * P} x2={X + 1.25 * P} y2={Y + 0.9 * P} stroke="#78350f" strokeWidth={0.8} />
        </g>
      );
    case "knob":
      // Encoder shaft seen from above: threaded bush and the D-shaped shaft.
      return (
        <g>
          <rect x={X - (f.r + 0.6) * P} y={Y - (f.r + 0.6) * P} width={(f.r + 0.6) * 2 * P} height={(f.r + 0.6) * 2 * P} rx={1} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.6} />
          <circle cx={X} cy={Y} r={f.r * P} fill="#94a3b8" stroke="#475569" strokeWidth={0.8} />
          <circle cx={X} cy={Y} r={f.r * 0.5 * P} fill="#e2e8f0" stroke="#64748b" strokeWidth={0.6} />
          <line x1={X - f.r * 0.5 * P} y1={Y - f.r * 0.15 * P} x2={X + f.r * 0.5 * P} y2={Y - f.r * 0.15 * P} stroke="#64748b" strokeWidth={0.8} />
        </g>
      );
    case "stick":
      return (
        <g>
          <circle cx={X} cy={Y} r={f.r * P} fill="#1f2937" stroke="#475569" strokeWidth={0.8} />
          <circle cx={X} cy={Y} r={f.r * 0.62 * P} fill="#111827" stroke="#334155" strokeWidth={1.2} />
          {[0, 45, 90, 135].map((a) => (
            <line key={a} x1={X - f.r * 0.45 * P} x2={X + f.r * 0.45 * P} y1={Y} y2={Y} stroke="#334155" strokeWidth={0.6} transform={`rotate(${a} ${X} ${Y})`} />
          ))}
        </g>
      );
    case "pad":
      return (
        <g>
          <circle cx={X} cy={Y} r={f.r * P} fill="#fca5a5" stroke="#991b1b" strokeWidth={0.8} />
          <circle cx={X} cy={Y} r={f.r * 0.55 * P} fill="none" stroke="#991b1b" strokeWidth={0.6} />
        </g>
      );
    case "fork": {
      // Two probe prongs, pointing away from the header (gold-plated pads with a trace).
      const pw = f.w * 0.36;
      return (
        <g>
          {[0, f.w - pw].map((dx) => (
            <path
              key={dx}
              d={`M ${(f.x + dx) * P} ${(f.y + f.h) * P} V ${(f.y + 1.2) * P} L ${(f.x + dx + pw / 2) * P} ${Y} L ${(f.x + dx + pw) * P} ${(f.y + 1.2) * P} V ${(f.y + f.h) * P} Z`}
              fill={pcb}
              stroke="rgba(15,23,42,0.35)"
              strokeWidth={0.6}
            />
          ))}
          {[0, f.w - pw].map((dx) => (
            <rect key={`g${dx}`} x={(f.x + dx + pw * 0.22) * P} y={(f.y + 1.6) * P} width={pw * 0.56 * P} height={(f.h - 2.4) * P} rx={1} fill="#d4a72c" opacity={0.9} />
          ))}
        </g>
      );
    }
    case "traces": {
      // Interleaved bare traces (water level: vertical; rain board: horizontal).
      const vertical = f.h > f.w * 1.5;
      const n = Math.max(4, Math.round((vertical ? f.w : f.h) / 0.7));
      const step = (vertical ? f.w : f.h) / n;
      return (
        <g>
          {Array.from({ length: n }, (_, k) =>
            vertical ? (
              <line key={k} x1={(f.x + (k + 0.5) * step) * P} x2={(f.x + (k + 0.5) * step) * P} y1={(f.y + (k % 2 ? 0.6 : 0)) * P} y2={(f.y + f.h - (k % 2 ? 0 : 0.6)) * P} stroke="#e5e7eb" strokeWidth={1} />
            ) : (
              <line key={k} y1={(f.y + (k + 0.5) * step) * P} y2={(f.y + (k + 0.5) * step) * P} x1={(f.x + (k % 2 ? 0.6 : 0)) * P} x2={(f.x + f.w - (k % 2 ? 0 : 0.6)) * P} stroke="#e5e7eb" strokeWidth={1} />
            )
          )}
        </g>
      );
    }
    case "coin":
      return (
        <g>
          <circle cx={X} cy={Y} r={f.r * P} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.8} />
          <circle cx={X} cy={Y} r={f.r * 0.7 * P} fill="none" stroke="#94a3b8" strokeWidth={0.6} />
        </g>
      );
    case "coil":
      return (
        <g>
          <circle cx={X} cy={Y} r={f.r * P} fill="#1f2937" stroke="#020617" strokeWidth={0.6} />
          <circle cx={X} cy={Y} r={f.r * 0.55 * P} fill="#b45309" />
          <circle cx={X} cy={Y} r={f.r * 0.25 * P} fill="#1f2937" />
        </g>
      );
    case "heatsink":
      return (
        <g>
          <rect x={X} y={Y} width={f.w * P} height={f.h * P} rx={0.8} fill="#111827" stroke="#020617" strokeWidth={0.6} />
          {Array.from({ length: 7 }, (_, k) => (
            <line key={k} x1={X + ((k + 0.5) * f.w * P) / 7} x2={X + ((k + 0.5) * f.w * P) / 7} y1={Y + 0.4 * P} y2={Y + (f.h - 0.4) * P} stroke="#374151" strokeWidth={1.2} />
          ))}
        </g>
      );
    case "terminal": {
      // Blue screw terminal block, one screw per 5 mm position.
      const along = f.w >= f.h;
      const n = Math.max(2, Math.round((along ? f.w : f.h) / 2));
      const step = (along ? f.w : f.h) / n;
      return (
        <g>
          <rect x={X} y={Y} width={f.w * P} height={f.h * P} rx={0.8} fill="#1d4ed8" stroke="#1e3a8a" strokeWidth={0.6} />
          {Array.from({ length: n }, (_, k) => {
            const cx = along ? X + (k + 0.5) * step * P : X + (f.w / 2) * P;
            const cy = along ? Y + (f.h / 2) * P : Y + (k + 0.5) * step * P;
            return (
              <g key={k}>
                <circle cx={cx} cy={cy} r={0.6 * P} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.5} />
                <line x1={cx - 0.4 * P} x2={cx + 0.4 * P} y1={cy} y2={cy} stroke="#475569" strokeWidth={0.8} />
              </g>
            );
          })}
        </g>
      );
    }
    case "laser": {
      // Brass laser head lying along the board, beam end (at y) towards the top.
      const lit = typeof glow === "number" && glow > 0;
      return (
        <g data-glow={lit ? 1 : undefined}>
          {lit ? <circle cx={X} cy={Y} r={1.6 * P} fill="#ef4444" fillOpacity={0.3} /> : null}
          <rect x={X - 0.7 * P} y={Y} width={1.4 * P} height={3.4 * P} rx={1} fill="#d4a72c" stroke="#a16207" strokeWidth={0.6} />
          <circle cx={X} cy={Y + 0.3 * P} r={0.35 * P} fill={lit ? "#fecaca" : "#7f1d1d"} />
        </g>
      );
    }
    case "lamp": {
      const c = LED_COLORS[f.color] || LED_COLORS.red;
      const levels = typeof glow === "string" ? glow.split(",").map(Number) : [];
      const level = levels[TRAFFIC[f.color]] || 0;
      return (
        <g data-lamp={f.color} data-glow={level || undefined}>
          {level ? <Glow cx={X} cy={Y} light={{ color: c, level }} /> : null}
          <circle cx={X} cy={Y} r={f.r * P} fill={c} fillOpacity={level ? 0.55 + 0.45 * level : 0.35} stroke="rgba(15,23,42,0.5)" strokeWidth={0.6} />
          {level ? <circle cx={X - f.r * 0.3 * P} cy={Y - f.r * 0.3 * P} r={f.r * 0.3 * P} fill="#ffffff" fillOpacity={0.3 + 0.4 * level} /> : null}
        </g>
      );
    }
    case "coils": {
      // ULN2003 board's four LEDs (A–D): lit while the sketch drives that coil.
      const on = screen?.kind === "stepper" ? screen.coils : [];
      return (
        <g>
          {["A", "B", "C", "D"].map((l, k) => (
            <g key={l}>
              <circle cx={X + k * 1.6 * P} cy={Y} r={0.45 * P} fill={on[k] ? "#ef4444" : "#7f1d1d"} stroke="#020617" strokeWidth={0.4} data-coil-led={on[k] ? "on" : undefined} />
              <text x={X + k * 1.6 * P} y={Y + 1.25 * P} fontSize={2.8} fill="#e2e8f0" textAnchor="middle" fontFamily="ui-monospace, monospace">
                {l}
              </text>
            </g>
          ))}
        </g>
      );
    }
    case "stepper": {
      // 28BYJ-48 from above: round can with mounting ears; the off-centre shaft turns with the sketch.
      const r = f.r * P;
      const sx = X;
      const sy = Y - r * 0.32;
      return (
        <g>
          <rect x={X - r * 1.3} y={Y - r * 0.2} width={r * 2.6} height={r * 0.4} rx={r * 0.2} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.6} />
          <circle cx={X - r * 1.15} cy={Y} r={r * 0.1} fill="#475569" />
          <circle cx={X + r * 1.15} cy={Y} r={r * 0.1} fill="#475569" />
          <circle cx={X} cy={Y} r={r} fill="#d1d5db" stroke="#6b7280" strokeWidth={0.8} />
          <rect x={X - r * 0.55} y={Y + r * 0.72} width={r * 1.1} height={r * 0.42} rx={1} fill="#1d4ed8" />
          <circle cx={sx} cy={sy} r={r * 0.3} fill="#e5e7eb" stroke="#9ca3af" strokeWidth={0.6} />
          <g transform={typeof pose === "number" ? `rotate(${pose} ${sx} ${sy})` : undefined} data-stepper-angle={typeof pose === "number" ? pose : undefined}>
            <circle cx={sx} cy={sy} r={r * 0.16} fill="#d4a72c" stroke="#a16207" strokeWidth={0.5} />
            <rect x={sx - r * 0.16} y={sy - r * 0.05} width={r * 0.32} height={r * 0.1} fill="#78350f" />
            <line x1={sx} y1={sy} x2={sx} y2={sy - r * 0.62} stroke="#334155" strokeWidth={1.2} strokeLinecap="round" />
          </g>
        </g>
      );
    }
    default:
      return null;
  }
}

/** The screen a module shows before any sketch writes to it (unlit digits / matrix / LCD glass). */
const IDLE_SCREENS = {
  digits: { kind: "digits", segs: [0, 0, 0, 0], on: false, idle: true },
  matrix: { kind: "matrix", rows: [0, 0, 0, 0, 0, 0, 0, 0], on: false, idle: true }
};

function Module({ def, screen = null, glow = null, pose = null }) {
  const a = def.art;
  const b = def.box;
  const ys = def.pins.map((p) => p.y);
  const maxY = Math.max(...ys);
  const shown = a.screen ? screen || IDLE_SCREENS[a.screen.kind] || null : null;
  // Header pins along the bottom edge are labelled upwards; pins on a side edge (screw terminals)
  // are labelled inwards.
  const sideOf = (pin) => {
    if (pin.y === maxY && pin.y > b.y + b.h / 2) return "bottom";
    if (pin.x - b.x < 1.5) return "left";
    if (b.x + b.w - pin.x < 1.5) return "right";
    return "top";
  };
  const labelX = a.labelX ?? b.x + (a.pcbW ?? b.w) / 2;
  const labelY = a.labelY ?? (a.screen ? b.y + b.h - 0.6 : b.y + b.h / 2 + (a.features?.some((f) => f.shape === "grille") ? 3.4 : 0));
  return (
    <g>
      {a.pcbW ? (
        <rect x={b.x * P} y={b.y * P} width={a.pcbW * P} height={b.h * P} rx={(1.2 * P) / 4} fill={a.pcb} stroke={a.stroke || "rgba(15,23,42,0.35)"} strokeWidth={0.8} />
      ) : (
        <Box def={def} fill={a.pcb} stroke={a.stroke || "rgba(15,23,42,0.35)"} />
      )}
      {a.screen ? <rect x={a.screen.x * P} y={a.screen.y * P} width={a.screen.w * P} height={a.screen.h * P} rx={1} fill={a.screen.fill || "#020617"} stroke="#334155" strokeWidth={0.6} /> : null}
      {shown ? <LiveScreen rect={a.screen} screen={shown} /> : null}
      {(a.features || []).map((f, i) => (
        <Feature key={i} f={f} glow={glow} pose={pose} screen={screen} pcb={a.pcb} />
      ))}
      {a.label ? (
        <text x={labelX * P} y={labelY * P} fontSize={4.2} fill={a.dark ? "#334155" : "#f8fafc"} textAnchor="middle" dominantBaseline="middle" fontWeight={600} fontFamily="ui-sans-serif, system-ui">
          {a.label}
        </text>
      ) : null}
      {def.pins.map((pin) => (
        <g key={pin.id}>
          <PinPad x={pin.x} y={pin.y} />
          <PinLabel pin={pin} def={def} side={sideOf(pin)} />
        </g>
      ))}
    </g>
  );
}

/** Light from a lit LED: a soft disc of its colour behind the lens. */
function Glow({ cx, cy, light }) {
  if (!light) return null;
  return (
    <g data-glow={light.level}>
      <circle cx={cx} cy={cy} r={(1.2 + 1.3 * light.level) * P} fill={light.color} fillOpacity={0.12 + 0.2 * light.level} />
      <circle cx={cx} cy={cy} r={(0.75 + 0.4 * light.level) * P} fill={light.color} fillOpacity={0.18 + 0.3 * light.level} />
    </g>
  );
}

function Simple({ def, properties, glow, pose, screen }) {
  const kind = def.art.kind;
  switch (kind) {
    case "led": {
      const c = LED_COLORS[properties?.color] || LED_COLORS.red;
      const light = glowColor(glow, c);
      return (
        <g>
          <Glow cx={0.5 * P} cy={0.9 * P} light={light} />
          <Leg x={0} y1={1.7} y2={3} />
          <Leg x={1} y1={1.7} y2={3} />
          <path d={`M ${-0.1 * P} ${1.8 * P} V ${0.4 * P} A ${0.6 * P} ${0.6 * P} 0 0 1 ${1.1 * P} ${0.4 * P} V ${1.8 * P} Z`} fill={c} fillOpacity={0.9} stroke="rgba(15,23,42,0.4)" strokeWidth={0.6} />
          {light ? <ellipse cx={0.5 * P} cy={0.75 * P} rx={0.32 * P} ry={0.42 * P} fill="#ffffff" fillOpacity={0.35 + 0.5 * light.level} /> : null}
          <rect x={-0.25 * P} y={1.75 * P} width={1.5 * P} height={0.35 * P} rx={0.6} fill={c} stroke="rgba(15,23,42,0.4)" strokeWidth={0.6} />
          <PinPad x={0} y={3} shape="round" />
          <PinPad x={1} y={3} shape="round" />
          <text x={1.55 * P} y={2.95 * P} fontSize={3.4} fill="#64748b">+</text>
        </g>
      );
    }
    case "rgb-led": {
      const light = glowColor(glow, "#ffffff");
      return (
        <g>
          <Glow cx={1.5 * P} cy={1.1 * P} light={light} />
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={2} y2={3} />)}
          <path d={`M ${-0.3 * P} ${2.1 * P} V ${0.6 * P} A ${1.8 * P} ${1.4 * P} 0 0 1 ${3.3 * P} ${0.6 * P} V ${2.1 * P} Z`} fill={light ? light.color : "#f1f5f9"} fillOpacity={light ? 0.35 + 0.5 * light.level : 1} stroke="#94a3b8" strokeWidth={0.6} />
          <circle cx={0.8 * P} cy={1.1 * P} r={2.2} fill="#ef4444" />
          <circle cx={1.5 * P} cy={0.7 * P} r={2.2} fill="#22c55e" />
          <circle cx={2.2 * P} cy={1.1 * P} r={2.2} fill="#3b82f6" />
          {def.pins.map((p) => <PinPad key={p.id} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    }
    case "resistor": {
      const bands = resistorBands(properties?.resistance);
      return (
        <g>
          <line x1={0} y1={0} x2={4 * P} y2={0} stroke={LEG} strokeWidth={1.4} />
          <rect x={0.85 * P} y={-0.45 * P} width={2.3 * P} height={0.9 * P} rx={3} fill="#e7c9a0" stroke="#b08a5a" strokeWidth={0.6} />
          {bands.map((c, i) => (
            <rect key={i} x={(1.15 + i * 0.45 + (i === 3 ? 0.25 : 0)) * P} y={-0.45 * P} width={0.22 * P} height={0.9 * P} fill={c} />
          ))}
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={4} y={0} shape="round" />
        </g>
      );
    }
    case "capacitor":
      return (
        <g>
          <Leg x={0} y1={0.9} y2={2} />
          <Leg x={1} y1={0.9} y2={2} />
          <ellipse cx={0.5 * P} cy={0.45 * P} rx={0.75 * P} ry={0.6 * P} fill="#f59e0b" stroke="#b45309" strokeWidth={0.6} />
          <PinPad x={0} y={2} shape="round" />
          <PinPad x={1} y={2} shape="round" />
        </g>
      );
    case "capacitor-e":
      return (
        <g>
          <Leg x={0} y1={1.2} y2={2} />
          <Leg x={1} y1={1.2} y2={2} />
          <rect x={-0.5 * P} y={-1.3 * P} width={2 * P} height={2.5 * P} rx={3} fill="#1e3a8a" stroke="#172554" strokeWidth={0.6} />
          <rect x={-0.5 * P} y={-1.3 * P} width={0.55 * P} height={2.5 * P} rx={2} fill="#cbd5e1" />
          <text x={-0.22 * P} y={0} fontSize={4} fill="#1e3a8a" textAnchor="middle" dominantBaseline="middle">−</text>
          <PinPad x={0} y={2} shape="round" />
          <PinPad x={1} y={2} shape="round" />
        </g>
      );
    case "diode":
      return (
        <g>
          <line x1={0} y1={0} x2={4 * P} y2={0} stroke={LEG} strokeWidth={1.4} />
          <rect x={1.1 * P} y={-0.4 * P} width={1.8 * P} height={0.8 * P} rx={2} fill={def.art.body || "#111827"} fillOpacity={def.art.body ? 0.85 : 1} />
          <rect x={2.45 * P} y={-0.4 * P} width={0.25 * P} height={0.8 * P} fill={def.art.band || "#cbd5e1"} />
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={4} y={0} shape="round" />
        </g>
      );
    case "transistor":
    case "lm35":
    case "to92":
      return (
        <g>
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={0.9} y2={2} />)}
          <path d={`M ${-0.4 * P} ${1 * P} V ${-0.3 * P} A ${1.4 * P} ${1.2 * P} 0 0 1 ${2.4 * P} ${-0.3 * P} V ${1 * P} Z`} fill="#1f2937" stroke="#0f172a" strokeWidth={0.6} />
          <text x={1 * P} y={0.25 * P} fontSize={3} fill="#cbd5e1" textAnchor="middle" fontFamily="ui-monospace, monospace">
            {def.art.label || (kind === "lm35" ? "LM35" : "2222")}
          </text>
          {def.pins.map((p) => (
            <text key={`t${p.id}`} x={p.x * P} y={2.95 * P} fontSize={2.8} fill="#64748b" textAnchor="middle" fontFamily="ui-monospace, monospace">
              {p.id.toUpperCase().slice(0, 3)}
            </text>
          ))}
          {def.pins.map((p) => <PinPad key={`p${p.id}`} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    case "button":
      return (
        <g>
          <rect x={-0.35 * P} y={-0.35 * P} width={2.7 * P} height={3.7 * P} rx={2} fill="#334155" stroke="#0f172a" strokeWidth={0.6} />
          <circle cx={1 * P} cy={1.5 * P} r={0.85 * P} fill="#111827" stroke="#475569" strokeWidth={0.8} />
          {def.pins.map((p) => <PinPad key={p.id} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    case "switch":
      return (
        <g>
          <rect x={-0.6 * P} y={-1.4 * P} width={3.2 * P} height={1.1 * P} rx={1.5} fill="#1f2937" />
          <rect x={0.1 * P} y={-1.25 * P} width={0.9 * P} height={0.8 * P} rx={1} fill="#e2e8f0" />
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={-0.3} y2={0} />)}
          {def.pins.map((p) => <PinPad key={`p${p.id}`} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    case "pot":
      return (
        <g>
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={-0.4} y2={0} />)}
          <rect x={-0.7 * P} y={-2.4 * P} width={3.4 * P} height={2.1 * P} rx={2} fill="#1d4ed8" />
          <circle cx={1 * P} cy={-1.35 * P} r={0.85 * P} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.6} />
          <line x1={1 * P} y1={-1.35 * P} x2={1 * P} y2={-2 * P} stroke="#475569" strokeWidth={1.2} />
          {def.pins.map((p) => <PinPad key={`p${p.id}`} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    case "buzzer":
      return (
        <g>
          <circle cx={1.5 * P} cy={-1.6 * P} r={1.9 * P} fill="#111827" stroke="#0f172a" strokeWidth={0.6} />
          <circle cx={1.5 * P} cy={-1.6 * P} r={0.35 * P} fill="#334155" />
          <text x={0.2 * P} y={-2.9 * P} fontSize={4} fill="#f8fafc" textAnchor="middle">+</text>
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={3} y={0} shape="round" />
        </g>
      );
    case "ldr":
      return (
        <g>
          <Leg x={0} y1={-0.4} y2={0} />
          <Leg x={2} y1={-0.4} y2={0} />
          <circle cx={1 * P} cy={-1 * P} r={0.95 * P} fill="#fde68a" stroke="#b45309" strokeWidth={0.6} />
          <path d={`M ${0.4 * P} ${-1.3 * P} h ${1.2 * P} M ${0.4 * P} ${-1 * P} h ${1.2 * P} M ${0.4 * P} ${-0.7 * P} h ${1.2 * P}`} stroke="#9a3412" strokeWidth={0.8} />
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={2} y={0} shape="round" />
        </g>
      );
    case "servo":
      if (def.art.model === "MG996R") return <Mg996r def={def} pose={pose} />;
      return (
        <g>
          <rect x={-0.8 * P} y={-8.8 * P} width={8.6 * P} height={4.6 * P} rx={2} fill="#1d4ed8" stroke="#1e3a8a" strokeWidth={0.6} />
          {/* Horn turns with the running sketch (90° = as drawn). */}
          <g transform={typeof pose === "number" ? `rotate(${pose - 90} ${1.4 * P} ${-6.5 * P})` : undefined} data-servo-angle={typeof pose === "number" ? pose : undefined}>
            <circle cx={1.4 * P} cy={-6.5 * P} r={1.3 * P} fill="#f8fafc" />
            <rect x={0.2 * P} y={-6.9 * P} width={5 * P} height={0.8 * P} rx={3} fill="#f8fafc" />
          </g>
          <text x={5.3 * P} y={-5.6 * P} fontSize={3.6} fill="#e2e8f0" textAnchor="middle" fontFamily="ui-sans-serif, system-ui">SG90</text>
          {[["#78350f", 2], ["#dc2626", 3], ["#f97316", 4]].map(([c, x]) => (
            <path key={x} d={`M ${(3 + (x - 3) * 0.35) * P} ${-4.2 * P} C ${(3 + (x - 3) * 0.35) * P} ${-2 * P}, ${x * P} ${-2 * P}, ${x * P} ${-0.5 * P}`} stroke={c} strokeWidth={1.6} fill="none" />
          ))}
          <rect x={1.5 * P} y={-0.9 * P} width={3 * P} height={1 * P} rx={1} fill="#111827" />
          {def.pins.map((p) => <PinPad key={p.id} x={p.x} y={p.y} />)}
        </g>
      );
    case "motor":
      return (
        <g>
          <rect x={-1.8 * P} y={-5.6 * P} width={4.6 * P} height={4.2 * P} rx={3} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.8} />
          <rect x={0.2 * P} y={-6.3 * P} width={0.6 * P} height={0.8 * P} fill="#64748b" />
          <Leg x={0} y1={-1.4} y2={0} />
          <Leg x={1} y1={-1.4} y2={0} />
          <text x={0.5 * P} y={-3.3 * P} fontSize={4} fill="#334155" textAnchor="middle" fontWeight={600}>M</text>
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={1} y={0} shape="round" />
        </g>
      );
    case "battery":
      return (
        <g>
          <rect x={-0.8 * P} y={-8.8 * P} width={4.6 * P} height={7.6 * P} rx={2} fill="#1f2937" stroke="#0f172a" strokeWidth={0.6} />
          <text x={1.5 * P} y={-5 * P} fontSize={4.2} fill="#f8fafc" textAnchor="middle" fontWeight={600}>{properties?.voltage || "?"} V</text>
          <path d={`M 0 ${-1.2 * P} V 0 M ${3 * P} ${-1.2 * P} V 0`} stroke="#dc2626" strokeWidth={1.4} />
          <line x1={3 * P} y1={-1.2 * P} x2={3 * P} y2={0} stroke="#111827" strokeWidth={1.6} />
          <text x={0} y={-7.6 * P} fontSize={4} fill="#f87171" textAnchor="middle">+</text>
          <text x={3 * P} y={-7.6 * P} fontSize={4} fill="#cbd5e1" textAnchor="middle">−</text>
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={3} y={0} shape="round" />
        </g>
      );
    case "strip": {
      const n = Math.min(8, Number(properties?.ledCount) || 8);
      const colors = screen?.kind === "strip" ? screen.colors : null;
      return (
        <g>
          <rect x={-0.5 * P} y={-1 * P} width={16 * P} height={2 * P} rx={1} fill="#111827" />
          {Array.from({ length: n }, (_, i) => (
            <rect key={i} x={(3.4 + i * 1.5) * P} y={-0.6 * P} width={1 * P} height={1 * P} rx={0.8} fill={ledColor(colors?.[i]) || "#f8fafc"} stroke="#475569" strokeWidth={0.5} data-strip-led={colors ? ledColor(colors[i]) || "off" : undefined} />
          ))}
          {def.pins.map((p) => (
            <g key={p.id}>
              <Leg x={p.x} y1={0.5} y2={2} />
              <PinPad x={p.x} y={p.y} />
            </g>
          ))}
        </g>
      );
    }
    case "keypad":
      return <Keypad def={def} />;
    case "tilt":
      // SW-520D: a metal can with a ball inside, legs out of the bottom.
      return (
        <g>
          <Leg x={0} y1={-1.2} y2={0} />
          <Leg x={1} y1={-1.2} y2={0} />
          <rect x={-0.6 * P} y={-5.3 * P} width={2.2 * P} height={4.2 * P} rx={0.9 * P} fill="#9ca3af" stroke="#4b5563" strokeWidth={0.6} />
          <rect x={-0.6 * P} y={-1.9 * P} width={2.2 * P} height={0.7 * P} fill="#111827" />
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={1} y={0} shape="round" />
        </g>
      );
    case "reed":
      // Glass tube with two overlapping reeds.
      return (
        <g>
          <line x1={0} y1={0} x2={4 * P} y2={0} stroke={LEG} strokeWidth={1.4} />
          <rect x={0.7 * P} y={-0.45 * P} width={2.6 * P} height={0.9 * P} rx={0.45 * P} fill="#bae6fd" fillOpacity={0.55} stroke="#7dd3fc" strokeWidth={0.6} />
          <line x1={0.9 * P} y1={0} x2={2.25 * P} y2={-0.12 * P} stroke="#64748b" strokeWidth={1.4} />
          <line x1={1.75 * P} y1={0.12 * P} x2={3.1 * P} y2={0} stroke="#64748b" strokeWidth={1.4} />
          <PinPad x={0} y={0} shape="round" />
          <PinPad x={4} y={0} shape="round" />
        </g>
      );
    case "slide-pot": {
      const b = def.box;
      const L = b.x + b.w - 0.4;
      return (
        <g>
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={-0.6} y2={0} />)}
          <rect x={(b.x + 0.1) * P} y={-3.9 * P} width={(b.w - 0.2) * P} height={3.3 * P} rx={1} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.6} />
          <rect x={(b.x + 1.2) * P} y={-2.4 * P} width={(L - b.x - 2.2) * P} height={0.35 * P} rx={1} fill="#334155" />
          <rect x={((b.x + L) / 2 - 1) * P} y={-4.1 * P} width={2 * P} height={3.6 * P} rx={1.2} fill="#111827" />
          <line x1={((b.x + L) / 2) * P} x2={((b.x + L) / 2) * P} y1={-3.8 * P} y2={-0.8 * P} stroke="#f8fafc" strokeWidth={0.8} />
          {def.pins.map((p) => <PinPad key={`p${p.id}`} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    }
    case "ir-receiver":
      // VS1838B: black body with the round receiving lens; legs OUT, GND, VCC.
      return (
        <g>
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={-1} y2={0} />)}
          <rect x={-0.55 * P} y={-3.5 * P} width={3.1 * P} height={2.6 * P} rx={1.2} fill="#1f2937" stroke="#020617" strokeWidth={0.6} />
          <circle cx={1 * P} cy={-2.2 * P} r={0.95 * P} fill="#111827" stroke="#475569" strokeWidth={0.6} />
          {def.pins.map((p) => (
            <text key={`t${p.id}`} x={p.x * P} y={0.95 * P} fontSize={2.6} fill="#64748b" textAnchor="middle" fontFamily="ui-monospace, monospace">
              {p.id === "OUT" ? "S" : p.id === "GND" ? "−" : "+"}
            </text>
          ))}
          {def.pins.map((p) => <PinPad key={`p${p.id}`} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    case "seg7":
      return <Seg7 def={def} glow={glow} />;
    case "to220":
      return (
        <g>
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={-1.4} y2={0} />)}
          <rect x={-1.1 * P} y={-6.5 * P} width={4.2 * P} height={2.4 * P} rx={1} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.6} />
          <circle cx={1 * P} cy={-5.5 * P} r={0.6 * P} fill="#f8fafc" stroke="#64748b" strokeWidth={0.6} />
          <rect x={-1 * P} y={-4.4 * P} width={4 * P} height={3.1 * P} rx={1} fill="#111827" stroke="#020617" strokeWidth={0.6} />
          <text x={1 * P} y={-2.7 * P} fontSize={3} fill="#cbd5e1" textAnchor="middle" dominantBaseline="middle" fontFamily="ui-monospace, monospace">
            {def.art.label}
          </text>
          {def.pins.map((p) => (
            <text key={`t${p.id}`} x={p.x * P + 3.2} y={-0.55 * P} fontSize={2.4} fill="#64748b" fontFamily="ui-monospace, monospace">
              {p.id.length > 4 ? p.id.slice(0, 4) : p.id}
            </text>
          ))}
          {def.pins.map((p) => <PinPad key={`p${p.id}`} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    case "dip": {
      const xs = def.pins.map((p) => p.x);
      const x0 = Math.min(...xs) - 0.6;
      const x1 = Math.max(...xs) + 0.6;
      return (
        <g>
          {def.pins.map((p) => <Leg key={p.id} x={p.x} y1={p.y === 0 ? 0 : 2.4} y2={p.y === 0 ? 0.6 : 3} />)}
          <rect x={x0 * P} y={0.55 * P} width={(x1 - x0) * P} height={1.9 * P} rx={1} fill="#111827" stroke="#020617" strokeWidth={0.6} />
          <path d={`M ${x0 * P} ${1.15 * P} A ${0.35 * P} ${0.35 * P} 0 0 1 ${x0 * P} ${1.85 * P}`} fill="#374151" />
          <circle cx={(x0 + 0.45) * P} cy={2.1 * P} r={0.15 * P} fill="#4b5563" />
          <text x={((x0 + x1) / 2) * P} y={1.55 * P} fontSize={def.pins.length > 8 ? 3.4 : 2.6} fill="#cbd5e1" textAnchor="middle" dominantBaseline="middle" fontFamily="ui-monospace, monospace">
            {def.art.label}
          </text>
          {def.pins.map((p) => <PinPad key={`p${p.id}`} x={p.x} y={p.y} shape="round" />)}
        </g>
      );
    }
    case "battery-pack":
      return <BatteryPack def={def} />;
    default:
      return <Module def={def} />;
  }
}

/** Membrane keypad: 4 × 4 keys, ribbon down to the 8-pin header. */
function Keypad({ def }) {
  const b = def.box;
  const top = b.y;
  const bottom = -4;
  const kw = (b.w - 2.4) / 4;
  const kh = (bottom - top - 2.4) / 4;
  const keys = [["1", "2", "3", "A"], ["4", "5", "6", "B"], ["7", "8", "9", "C"], ["*", "0", "#", "D"]];
  return (
    <g>
      <rect x={b.x * P} y={top * P} width={b.w * P} height={(bottom - top) * P} rx={2} fill="#111827" stroke="#020617" strokeWidth={0.6} />
      {keys.map((row, r) =>
        row.map((k, c) => (
          <g key={k}>
            <rect x={(b.x + 1.2 + c * kw + 0.35) * P} y={(top + 1.2 + r * kh + 0.35) * P} width={(kw - 0.7) * P} height={(kh - 0.7) * P} rx={2} fill={c === 3 ? "#dc2626" : r === 3 && c !== 1 ? "#2563eb" : "#f8fafc"} />
            <text x={(b.x + 1.2 + (c + 0.5) * kw) * P} y={(top + 1.2 + (r + 0.5) * kh) * P} fontSize={9} fill={c === 3 || (r === 3 && c !== 1) ? "#f8fafc" : "#111827"} textAnchor="middle" dominantBaseline="middle" fontWeight={600} fontFamily="ui-sans-serif, system-ui">
              {k}
            </text>
          </g>
        ))
      )}
      <rect x={-0.45 * P} y={bottom * P} width={7.9 * P} height={3.4 * P} fill="#d6d3d1" fillOpacity={0.8} stroke="#a8a29e" strokeWidth={0.5} />
      {def.pins.map((p) => <line key={`r${p.id}`} x1={p.x * P} x2={p.x * P} y1={bottom * P} y2={-0.6 * P} stroke="#a16207" strokeWidth={0.8} />)}
      <rect x={-0.55 * P} y={-0.6 * P} width={8.1 * P} height={1.2 * P} rx={1} fill="#111827" />
      {def.pins.map((p) => (
        <g key={p.id}>
          <PinPad x={p.x} y={p.y} />
          <text x={p.x * P} y={(bottom + 1.4) * P} fontSize={2.6} fill="#44403c" textAnchor="middle" fontFamily="ui-monospace, monospace">
            {p.id}
          </text>
        </g>
      ))}
    </g>
  );
}

/** One-digit 7-segment display; `glow` is "a,b,c,d,e,f,g,dp" brightness levels (glowOf). */
function Seg7({ def, glow }) {
  const levels = typeof glow === "string" ? glow.split(",").map(Number) : [];
  const b = def.box;
  const x0 = b.x + 1.3;
  const y0 = b.y + 1.85;
  const w = b.w - 2.9;
  const h = b.h - 3.7;
  const t = 0.38;
  const segs = {
    a: [x0 + t, y0, w - 2 * t, t],
    b: [x0 + w - t, y0 + t, t, h / 2 - t * 1.5],
    c: [x0 + w - t, y0 + h / 2 + t / 2, t, h / 2 - t * 1.5],
    d: [x0 + t, y0 + h - t, w - 2 * t, t],
    e: [x0, y0 + h / 2 + t / 2, t, h / 2 - t * 1.5],
    f: [x0, y0 + t, t, h / 2 - t * 1.5],
    g: [x0 + t, y0 + h / 2 - t / 2, w - 2 * t, t]
  };
  const lit = (k) => levels["abcdefg".indexOf(k)] || 0;
  return (
    <g data-glow={glow || undefined}>
      <rect x={b.x * P} y={b.y * P} width={b.w * P} height={b.h * P} rx={1.5} fill="#1f2937" stroke="#020617" strokeWidth={0.6} />
      {Object.entries(segs).map(([k, [x, y, sw, sh]]) => (
        <rect key={k} x={x * P} y={y * P} width={sw * P} height={sh * P} rx={1.2} fill={lit(k) ? "#ef4444" : "#4b5563"} fillOpacity={lit(k) ? 0.45 + 0.55 * lit(k) : 0.55} data-seg={lit(k) ? k : undefined} />
      ))}
      <circle cx={(x0 + w + 0.45) * P} cy={(y0 + h - t / 2) * P} r={0.26 * P} fill={levels[7] ? "#ef4444" : "#4b5563"} fillOpacity={levels[7] ? 0.45 + 0.55 * levels[7] : 0.55} />
      {def.pins.map((p) => (
        <g key={p.id}>
          <PinPad x={p.x} y={p.y} shape="round" />
          <text x={p.x * P} y={p.y === 0 ? p.y * P + 4.6 : p.y * P - 2.8} fontSize={2.4} fill="#cbd5e1" textAnchor="middle" fontFamily="ui-monospace, monospace">
            {p.id.startsWith("COM") ? "−" : p.id}
          </text>
        </g>
      ))}
    </g>
  );
}

/** MG996R from above: black case with mounting ears, white horn on the output shaft. */
function Mg996r({ def, pose }) {
  const b = def.box;
  const bodyX = b.x + (b.w - 40.7 / 2.54) / 2;
  const bodyW = 40.7 / 2.54;
  const bodyH = 19.7 / 2.54;
  const bodyY = b.y;
  const sx = bodyX + 10 / 2.54;
  const sy = bodyY + bodyH / 2;
  return (
    <g>
      <rect x={b.x * P} y={(sy - 1.4) * P} width={b.w * P} height={2.8 * P} rx={1.5} fill="#111827" stroke="#020617" strokeWidth={0.6} />
      {[b.x + 0.9, b.x + b.w - 0.9].map((hx) => [sy - 0.75, sy + 0.75].map((hy) => <circle key={`${hx}${hy}`} cx={hx * P} cy={hy * P} r={0.3 * P} fill="#f8fafc" />))}
      <rect x={bodyX * P} y={bodyY * P} width={bodyW * P} height={bodyH * P} rx={2} fill="#1f2937" stroke="#020617" strokeWidth={0.6} />
      <text x={(bodyX + bodyW * 0.68) * P} y={sy * P} fontSize={4.6} fill="#e2e8f0" textAnchor="middle" dominantBaseline="middle" fontWeight={600} fontFamily="ui-sans-serif, system-ui">
        MG996R
      </text>
      <g transform={typeof pose === "number" ? `rotate(${pose - 90} ${sx * P} ${sy * P})` : undefined} data-servo-angle={typeof pose === "number" ? pose : undefined}>
        <circle cx={sx * P} cy={sy * P} r={2 * P} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={0.6} />
        <rect x={(sx - 0.7) * P} y={(sy - 0.5) * P} width={7.6 * P} height={1 * P} rx={4} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={0.6} />
        <circle cx={sx * P} cy={sy * P} r={0.45 * P} fill="#94a3b8" />
      </g>
      {[["#78350f", 2], ["#dc2626", 3], ["#f97316", 4]].map(([c, x]) => (
        <path key={x} d={`M ${(bodyX + bodyW * 0.55 + (x - 3) * 0.35) * P} ${(bodyY + bodyH) * P} C ${(bodyX + bodyW * 0.55 + (x - 3) * 0.35) * P} ${-2.4 * P}, ${x * P} ${-2.6 * P}, ${x * P} ${-0.5 * P}`} stroke={c} strokeWidth={1.6} fill="none" />
      ))}
      <rect x={1.5 * P} y={-0.9 * P} width={3 * P} height={1 * P} rx={1} fill="#111827" />
      {def.pins.map((p) => <PinPad key={p.id} x={p.x} y={p.y} />)}
    </g>
  );
}

/** Battery / battery holder seen from above, with its red (+) and black (−) leads. */
function BatteryPack({ def }) {
  const a = def.art;
  const b = def.box;
  const bodyH = b.h - 1.3;
  const cells = a.label.startsWith("4") ? 4 : a.label === "18650" ? 1 : 0;
  const cw = cells ? (b.w - 1.2) / cells : 0;
  const midY = b.y + bodyH / 2;
  return (
    <g>
      <rect x={b.x * P} y={b.y * P} width={b.w * P} height={bodyH * P} rx={2} fill={a.color} stroke="#020617" strokeWidth={0.6} />
      {Array.from({ length: cells }, (_, k) => (
        <g key={k}>
          <rect x={(b.x + 0.6 + k * cw + 0.15) * P} y={(b.y + 0.9) * P} width={(cw - 0.3) * P} height={(bodyH - 1.8) * P} rx={2} fill={cells === 1 ? "#16a34a" : "#9ca3af"} stroke="#4b5563" strokeWidth={0.5} />
          <rect x={(b.x + 0.6 + k * cw + cw * 0.3) * P} y={(k % 2 ? b.y + bodyH - 1.2 : b.y + 0.6) * P} width={cw * 0.4 * P} height={0.6 * P} rx={1} fill="#e5e7eb" />
        </g>
      ))}
      {cells === 0 ? (
        <g>
          <circle cx={(b.x + b.w * 0.3) * P} cy={(b.y + 1.4) * P} r={0.9 * P} fill="#d1d5db" stroke="#6b7280" strokeWidth={0.6} />
          <rect x={(b.x + b.w * 0.7 - 0.9) * P} y={(b.y + 0.5) * P} width={1.8 * P} height={1.8 * P} rx={1} fill="#d1d5db" stroke="#6b7280" strokeWidth={0.6} />
        </g>
      ) : null}
      <text
        x={(b.x + b.w / 2) * P}
        y={midY * P}
        fontSize={5.2}
        fill="#f8fafc"
        textAnchor="middle"
        dominantBaseline="middle"
        fontWeight={600}
        fontFamily="ui-sans-serif, system-ui"
        transform={cells === 1 ? `rotate(-90 ${(b.x + b.w / 2) * P} ${midY * P})` : undefined}
        stroke={cells ? "#111827" : "none"}
        strokeWidth={cells ? 1.6 : 0}
        paintOrder="stroke"
      >
        {a.label}
      </text>
      <path d={`M 0 ${(b.y + bodyH) * P} V 0`} stroke="#dc2626" strokeWidth={1.6} />
      <path d={`M ${2 * P} ${(b.y + bodyH) * P} V 0`} stroke="#111827" strokeWidth={1.6} />
      <text x={-0.55 * P} y={(b.y + bodyH + 0.9) * P} fontSize={3.4} fill="#dc2626" textAnchor="middle">+</text>
      <text x={2.55 * P} y={(b.y + bodyH + 0.9) * P} fontSize={3.4} fill="#334155" textAnchor="middle">−</text>
      <PinPad x={0} y={0} shape="round" />
      <PinPad x={2} y={0} shape="round" />
    </g>
  );
}

/** One part, drawn in local coordinates. */
/**
 * `glow` (from Simulate, see glowOf in lib/dc.js) lights an LED; `pose` turns a servo horn;
 * `screen` is what the running sketch shows on a module (OLED, LCD, LED strip).
 */
function PartArt({ def, properties, glow = null, pose = null, screen = null }) {
  const kind = def.art?.kind;
  if (kind === "breadboard") return <Breadboard def={def} properties={properties} />;
  if (kind === "board") return <Board def={def} />;
  if (kind === "module") return <Module def={def} screen={screen} glow={glow} pose={pose} />;
  return <Simple def={def} properties={properties} glow={glow} pose={pose} screen={screen} />;
}

export default memo(PartArt);

/** Small preview for the library list (fits a square). */
export function PartThumb({ def, size = 36 }) {
  const b = def.box;
  const pad = 0.6;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${(b.x - pad) * P} ${(b.y - pad) * P} ${(b.w + pad * 2) * P} ${(b.h + pad * 2) * P}`}
      aria-hidden
      className="shrink-0"
    >
      <PartArt def={def} properties={Object.fromEntries((def.properties || []).map((p) => [p.key, p.default]))} />
    </svg>
  );
}
