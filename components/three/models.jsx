"use client";

/**
 * Procedural 3D models for every part in lib/components.js.
 *
 * Units: 1 = one pitch (0.1" / 2.54 mm). Local axes: X = the part's x, Z = the part's y (as drawn
 * in 2D), Y = up from the surface the part stands on. Pins are at the registry's exact (x, y), so
 * a leg drawn here lands in the hole the checks think it's in.
 */

import { useThree } from "@react-three/fiber";
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { glowColor } from "../../lib/dc";
import { drawScreen, ledColor, screenCanvasSize } from "../../lib/screenRender";
import {
  antennaTexture,
  breadboardTexture,
  keypadTexture,
  markingTexture,
  meshTexture,
  pcbTexture,
  resistorTexture,
  screenTexture
} from "./textures";

export const BB_H = 3.3; // breadboard height (8.4 mm)
const PCB_T = 0.63; // 1.6 mm board
const STANDOFF_ON_BB = 1.0; // header spacer when a board is plugged in
const STANDOFF_ON_TABLE = 2.6; // pins hold the board up on a table
const UNO_FEET = 0.4;
const UNO_HEADER = 3.4;

/* ───────────── materials (shared) ───────────── */

const mats = new Map();
function mat(key, make) {
  if (!mats.has(key)) mats.set(key, make());
  return mats.get(key);
}
export const M = {
  std: (color, roughness = 0.6, metalness = 0) => mat(`s:${color}:${roughness}:${metalness}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness })),
  lead: () => mat("lead", () => new THREE.MeshStandardMaterial({ color: "#c9ced6", roughness: 0.3, metalness: 0.95 })),
  gold: () => mat("gold", () => new THREE.MeshStandardMaterial({ color: "#d8b45a", roughness: 0.3, metalness: 1 })),
  metal: () => mat("metal", () => new THREE.MeshStandardMaterial({ color: "#c4cad3", roughness: 0.28, metalness: 0.9 })),
  plastic: (color = "#18181b") => mat(`p:${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.02 })),
  map: (key, texture, opts = {}) => mat(`m:${key}`, () => new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55, metalness: 0, ...opts })),
  glass: (color, opacity = 0.82) =>
    mat(`g:${color}:${opacity}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.12, metalness: 0, transparent: true, opacity, clearcoat: 1, clearcoatRoughness: 0.08 }))
};

/* ───────────── building blocks ───────────── */

/** Box with its bottom at y. (x, z) is the centre. */
function Box({ x, z, y = 0, w, d, h, material, rotY = 0 }) {
  return (
    <mesh position={[x, y + h / 2, z]} rotation={[0, rotY, 0]} material={material} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}

/** Box whose top face shows a texture (other faces plain). */
function TopBox({ x, z, y = 0, w, d, h, top, side }) {
  const materials = useMemo(() => [side, side, top, side, side, side], [top, side]);
  return (
    <mesh position={[x, y + h / 2, z]} material={materials} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </mesh>
  );
}

/** Upright cylinder, bottom at y. */
function Cyl({ x, z, y = 0, r, rTop, h, material, seg = 28 }) {
  return (
    <mesh position={[x, y + h / 2, z]} material={material} castShadow receiveShadow>
      <cylinderGeometry args={[rTop ?? r, r, h, seg]} />
    </mesh>
  );
}

/** Horizontal cylinder along X (or Z), centred at (x, y, z). */
function HCyl({ x, z, y, r, len, material, axis = "x", seg = 28 }) {
  return (
    <mesh position={[x, y, z]} rotation={axis === "x" ? [0, 0, Math.PI / 2] : [Math.PI / 2, 0, 0]} material={material} castShadow receiveShadow>
      <cylinderGeometry args={[r, r, len, seg]} />
    </mesh>
  );
}

/** A wire lead through points [[x, y, z], …]. */
function Lead({ pts, r = 0.085, material }) {
  const geometry = useMemo(() => {
    const path = new THREE.CurvePath();
    for (let i = 0; i < pts.length - 1; i += 1) path.add(new THREE.LineCurve3(new THREE.Vector3(...pts[i]), new THREE.Vector3(...pts[i + 1])));
    return new THREE.TubeGeometry(path, Math.max(2, (pts.length - 1) * 4), r, 8, false);
  }, [JSON.stringify(pts), r]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} material={material || M.lead()} castShadow />;
}

/** Many identical boxes (header pins, spacers) as one draw call. */
function BoxInstances({ items, w, h, d, material }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    items.forEach((it, i) => {
      m.makeTranslation(it[0], it[1] + h / 2, it[2]);
      ref.current.setMatrixAt(i, m);
    });
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.computeBoundingSphere();
    ref.current.computeBoundingBox();
  }, [items, h]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} material={material} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
    </instancedMesh>
  );
}

/** Male header pins under a PCB: black spacer + gold pins going down. */
function MaleHeaders({ pins, pcbBottom }) {
  const spacers = useMemo(() => pins.map((p) => [p.x, pcbBottom - 1, p.y]), [pins, pcbBottom]);
  const metal = useMemo(() => pins.map((p) => [p.x, -0.4, p.y]), [pins]);
  return (
    <group>
      <BoxInstances items={spacers} w={0.98} h={1} d={0.98} material={M.plastic("#111113")} />
      <BoxInstances items={metal} w={0.25} h={pcbBottom + 0.4 + PCB_T + 0.25} d={0.25} material={M.gold()} />
    </group>
  );
}

/** Flat PCB with a printed top. Boards with a real outline or mounting holes are cut to shape. */
function Pcb({ def, texture, y, color }) {
  const b = def.box;
  if (def.outline || def.holes) return <ShapedPcb def={def} texture={texture} y={y} color={color} />;
  return <TopBox x={b.x + b.w / 2} z={b.y + b.h / 2} y={y} w={b.w} d={b.h} h={PCB_T} top={M.map(`pcb:${def.type}`, texture, { roughness: 0.45 })} side={M.std(color, 0.6)} />;
}

/**
 * PCB extruded from its outline polygon with the mounting holes cut out. The printed top is mapped
 * over the outline's bounding box, the same way the flat PCB is, so pads land on the pins.
 */
function ShapedPcb({ def, texture, y, color }) {
  const b = def.box;
  const geometry = useMemo(() => {
    const pts = def.outline || [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x + b.w, b.y + b.h],
      [b.x, b.y + b.h]
    ];
    // Shape in the XY plane with y = the part's local y; rotated afterwards so y becomes Z.
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    for (const h of def.holes || []) {
      const hole = new THREE.Path();
      hole.absarc(h.x, h.y, h.d / 2, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
    const uv = (x, z) => new THREE.Vector2((x - b.x) / b.w, 1 - (z - b.y) / b.h);
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: PCB_T,
      bevelEnabled: false,
      curveSegments: 20,
      UVGenerator: {
        generateTopUV: (_g, v, a, bb, c) => [uv(v[a * 3], v[a * 3 + 1]), uv(v[bb * 3], v[bb * 3 + 1]), uv(v[c * 3], v[c * 3 + 1])],
        generateSideWallUV: () => [new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(1, 1), new THREE.Vector2(0, 1)]
      }
    });
    // Extruded along +Z from z = 0: turn it so the z = 0 cap faces up and sits at the top.
    g.rotateX(Math.PI / 2);
    g.translate(0, PCB_T, 0);
    return g;
  }, [def, b]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  const materials = useMemo(() => [M.map(`pcb:${def.type}`, texture, { roughness: 0.45 }), M.std(color, 0.6)], [def.type, texture, color]);
  return <mesh geometry={geometry} material={materials} position={[0, y, 0]} castShadow receiveShadow />;
}

/* ───────────── stance: how high a part sits and where wires attach ───────────── */

function family(def) {
  const k = def.art?.kind;
  if (k === "breadboard") return "breadboard";
  if (def.type === "arduino-uno") return "uno";
  if (k === "board" || k === "module") return "pcb";
  return "leads";
}

export function standoff(def, mounted) {
  const f = family(def);
  if (f === "uno") return UNO_FEET;
  if (f === "pcb") return mounted ? STANDOFF_ON_BB : STANDOFF_ON_TABLE;
  return 0;
}

/** Height above the part's base where a wire meets this pin. */
export function attachY(def, pin, mounted) {
  const f = family(def);
  if (f === "breadboard") return BB_H;
  if (f === "uno") return UNO_FEET + PCB_T + UNO_HEADER;
  if (f === "pcb") return standoff(def, mounted) + PCB_T + 0.05;
  return 0.12;
}

/* ───────────── breadboard ───────────── */

function Breadboard3D({ def }) {
  const b = def.box;
  return (
    <group>
      <TopBox x={b.w / 2} z={b.h / 2} y={0} w={b.w} d={b.h} h={BB_H} top={M.map(`bb:${def.type}`, breadboardTexture(def), { roughness: 0.75 })} side={M.std("#e9e4d8", 0.8)} />
      {/* Slight base lip */}
      <Box x={b.w / 2} z={b.h / 2} y={0} w={b.w + 0.3} d={b.h + 0.3} h={0.4} material={M.std("#ddd7ca", 0.85)} />
    </group>
  );
}

/* ───────────── boards ───────────── */

function Esp32({ def, mounted }) {
  const s = standoff(def, mounted);
  const top = s + PCB_T;
  const b = def.box;
  const tex = useMemo(
    () =>
      pcbTexture(def, {
        color: "#15171c",
        // Above the USB socket and buttons, which hide the strip just behind them in the angled view.
        title: { text: "ESP32 DEVKIT V1", x: 5, y: 14.6, size: 0.5 },
        extra: (g, PX, lx, ly) => {
          g.fillStyle = "rgba(248,250,252,0.85)";
          g.font = `700 ${PX * 0.36}px ui-monospace, monospace`;
          g.textAlign = "center";
          g.fillText("EN", lx(1.6), ly(15.4));
          g.fillText("BOOT", lx(8.4), ly(15.4));
        }
      }),
    [def]
  );
  const can = useMemo(() => markingTexture("esp32-can", { w: 6.7, h: 7.25, metal: true, ink: "#4b5563", lines: [{ text: "ESPRESSIF", size: 0.55, at: 0.3 }, { text: "ESP32-WROOM-32", size: 0.46, at: 0.5 }, { text: "FCC ID 2AC7Z", size: 0.34, at: 0.7, weight: 500 }] }), []);
  // ESP32-WROOM-32 module: 18 × 25.5 mm, antenna end flush with the board's top edge.
  const modW = 18 / 2.54;
  const modD = 25.5 / 2.54;
  const modZ = b.y + modD / 2;
  const usbZ = b.y + b.h - 1.1 + 0.4; // micro-USB sticks out about 1 mm
  return (
    <group>
      <Pcb def={def} texture={tex} y={s} color="#15171c" />
      <MaleHeaders pins={def.pins} pcbBottom={s} />
      {/* WROOM module: PCB with antenna, metal can */}
      <TopBox x={5} z={modZ} y={top} w={modW} d={modD} h={0.31} top={M.std("#1b1f2a", 0.5)} side={M.std("#1b1f2a", 0.5)} />
      <TopBox x={5} z={b.y + 1.24} y={top + 0.31} w={modW - 0.4} d={2.4} h={0.01} top={M.map("antenna", antennaTexture(), { roughness: 0.4 })} side={M.std("#1b1f2a")} />
      <TopBox x={5} z={b.y + modD - 0.15 - 7.25 / 2} y={top + 0.31} w={6.7} d={7.25} h={0.9} top={M.map("esp32-can", can, { roughness: 0.32, metalness: 0.85 })} side={M.metal()} />
      {/* micro-USB */}
      <Box x={5} z={usbZ} y={top} w={3} d={2.2} h={1.1} material={M.metal()} />
      <Box x={5} z={usbZ + 1.11} y={top + 0.25} w={2.4} d={0.02} h={0.6} material={M.plastic("#0b0b0c")} />
      {/* EN / BOOT buttons */}
      {[1.6, 8.4].map((x) => (
        <group key={x}>
          <Box x={x} z={16.6} y={top} w={1.6} d={1.2} h={0.6} material={M.metal()} />
          <Box x={x} z={16.6} y={top + 0.6} w={0.7} d={0.5} h={0.35} material={M.plastic("#1c1c1f")} />
        </group>
      ))}
      {/* Regulator, USB-UART chip, LEDs, caps */}
      <Box x={3} z={10} y={top} w={2.6} d={1.4} h={0.65} material={M.plastic("#1f2023")} />
      <Box x={3} z={9} y={top} w={1.4} d={0.6} h={0.4} material={M.metal()} />
      <Box x={6.8} z={12.4} y={top} w={2} d={2} h={0.45} material={M.plastic("#1f2023")} />
      <Box x={8.2} z={13.9} y={top} w={0.5} d={0.3} h={0.25} material={M.std("#ef4444", 0.4)} />
      <Box x={8.2} z={14.5} y={top} w={0.5} d={0.3} h={0.25} material={M.std("#3b82f6", 0.4)} />
      {[[4.6, 8.4], [5.6, 8.4], [2.2, 12.2], [7.6, 10.2]].map(([x, z]) => (
        <Box key={`${x}${z}`} x={x} z={z} y={top} w={0.6} d={0.35} h={0.3} material={M.std("#a16207", 0.5)} />
      ))}
    </group>
  );
}

function Nano({ def, mounted }) {
  const s = standoff(def, mounted);
  const top = s + PCB_T;
  const b = def.box;
  const tex = useMemo(() => pcbTexture(def, { color: "#1c5f9e", title: { text: "NANO", x: 3, y: 11.7 }, subtitle: { text: "ATmega328P", x: 3, y: 12.5 } }), [def]);
  const chip = useMemo(() => markingTexture("nano-chip", { w: 2.76, h: 2.76, color: "#1f2023", lines: [{ text: "ATMEL", size: 0.36, at: 0.4 }, { text: "328P", size: 0.42, at: 0.62 }], dot: true }), []);
  // Mini-USB B: 7.7 × 9.2 × 3.9 mm, sticking out about 1.3 mm past the top edge.
  const usbD = 9.2 / 2.54;
  const usbZ = b.y - 0.5 + usbD / 2;
  return (
    <group>
      <Pcb def={def} texture={tex} y={s} color="#1c5f9e" />
      <MaleHeaders pins={def.pins} pcbBottom={s} />
      <Box x={3} z={usbZ} y={top} w={7.7 / 2.54} d={usbD} h={3.9 / 2.54} material={M.metal()} />
      <Box x={3} z={b.y - 0.51} y={top + 0.35} w={2.3} d={0.02} h={0.8} material={M.plastic("#0b0b0c")} />
      {/* ATmega328P (TQFP-32, 7 × 7 mm, turned 45°) */}
      <group rotation={[0, Math.PI / 4, 0]} position={[3, 0, 4.8]}>
        <TopBox x={0} z={0} y={top} w={2.76} d={2.76} h={0.4} top={M.map("nano-chip", chip)} side={M.plastic("#1f2023")} />
      </group>
      {/* Reset button, LEDs (L, PWR, TX, RX) */}
      <Box x={3} z={8.06} y={top} w={1.3} d={1.3} h={0.6} material={M.metal()} />
      <Box x={3} z={8.06} y={top + 0.6} w={0.6} d={0.6} h={0.3} material={M.plastic("#e5e7eb")} />
      {[
        [1.19, "#f59e0b"],
        [2.4, "#22c55e"],
        [3.6, "#f59e0b"],
        [4.8, "#f59e0b"]
      ].map(([x, c]) => (
        // 0603 LEDs (1.6 × 0.8 mm), long side along the board — which also keeps them off the A7 / D2 labels.
        <Box key={x} x={x} z={9.9} y={top} w={0.8 / 2.54} d={1.6 / 2.54} h={0.25} material={M.std(c, 0.4)} />
      ))}
      {/* ICSP pads at the far end (often unpopulated on clones) */}
      {[2, 3, 4].flatMap((x) => [13.94, 14.94].map((z) => [x, z])).map(([x, z]) => (
        <group key={`${x}${z}`}>
          <Cyl x={x} z={z} y={top} r={0.3} h={0.02} material={M.gold()} seg={16} />
          <Cyl x={x} z={z} y={top + 0.02} r={0.15} h={0.01} material={M.plastic("#1a1a1a")} seg={12} />
        </group>
      ))}
    </group>
  );
}

/** Arduino Uno R3, laid out from the A000066 drawing (see the registry's notes). */
function Uno({ def }) {
  const s = UNO_FEET;
  const top = s + PCB_T;
  const tex = useMemo(
    () =>
      pcbTexture(def, {
        color: "#0a7b83",
        labels: true,
        title: { text: "UNO", x: 19.5, y: 8.4 },
        subtitle: { text: "ARDUINO", x: 19.5, y: 9.5 },
        extra: (g, PX, lx, ly) => {
          g.fillStyle = "rgba(248,250,252,0.9)";
          g.font = `700 ${PX * 0.42}px ui-sans-serif, system-ui`;
          g.textAlign = "center";
          g.fillText("DIGITAL (PWM ~)", lx(17), ly(2.7));
          g.fillText("POWER", lx(14.5), ly(16.9));
          g.fillText("ANALOG IN", lx(22.5), ly(16.9));
          g.font = `700 ${PX * 0.34}px ui-monospace, monospace`;
          g.fillText("L", lx(11.5), ly(3.05));
          g.fillText("TX", lx(11.5), ly(5.5));
          g.fillText("RX", lx(11.5), ly(6.6));
          g.fillText("ON", lx(23.9), ly(5.65));
          g.fillText("RESET", lx(2.1), ly(1.95));
          g.fillText("ICSP", lx(25.66), ly(11.1));
        }
      }),
    [def]
  );
  const chip = useMemo(() => markingTexture("uno-chip", { w: 13.66, h: 2.76, color: "#1c1c1f", lines: [{ text: "ATMEGA328P-PU", size: 0.6, at: 0.45 }, { text: "ATMEL", size: 0.4, at: 0.75, weight: 500 }], dot: true }), []);
  const female = useMemo(() => def.pins.map((p) => [p.x, top, p.y]), [def, top]);
  const sockets = useMemo(() => def.pins.map((p) => [p.x, top + UNO_HEADER, p.y]), [def, top]);
  const icsp = useMemo(
    () => [
      ...[25.16, 26.16].flatMap((x) => [7.95, 8.95, 9.95].map((z) => [x, top, z])), // ATmega328P
      ...[6.25, 7.25, 8.25].flatMap((x) => [1.29, 2.29].map((z) => [x, top, z])) // ATmega16U2
    ],
    [top]
  );
  return (
    <group>
      {/* Small feet under the four mounting holes */}
      {def.holes.map((h) => (
        <Cyl key={`${h.x}${h.y}`} x={h.x} z={h.y} y={0} r={0.55} h={UNO_FEET} material={M.plastic("#2a2a2a")} />
      ))}
      <Pcb def={def} texture={tex} y={s} color="#0a7b83" />
      <BoxInstances items={female} w={1} h={UNO_HEADER} d={1} material={M.plastic("#141416")} />
      <BoxInstances items={sockets} w={0.42} h={0.02} d={0.42} material={M.plastic("#000000")} />
      {/* USB-B (16.7 mm deep, overhangs ~6.5 mm) and barrel jack */}
      <Box x={0.7} z={5.035} y={top} w={6.56} d={4.75} h={4.29} material={M.metal()} />
      <Box x={-2.6} z={5.035} y={top + 0.6} w={0.04} d={3.3} h={3.1} material={M.plastic("#0b0b0c")} />
      <Box x={-2.56} z={5.035} y={top + 1.55} w={0.06} d={2.3} h={1.2} material={M.plastic("#f1f5f9")} />
      <Box x={2.155} z={17.105} y={top} w={5.59} d={3.57} h={4.33} material={M.plastic("#111113")} />
      <HCyl x={-0.66} z={17.105} y={top + 2.5} r={1.15} len={0.05} material={M.plastic("#020203")} />
      <HCyl x={-0.6} z={17.105} y={top + 2.5} r={0.35} len={0.2} material={M.metal()} />
      {/* ATmega328P in its DIP-28 socket */}
      <Box x={18.3} z={13.54} y={top} w={14.3} d={3.9} h={0.45} material={M.plastic("#2a2a2c")} />
      <TopBox x={18.3} z={13.54} y={top + 0.45} w={13.66} d={2.76} h={1.3} top={M.map("uno-chip", chip)} side={M.plastic("#1c1c1f")} />
      {/* 16 MHz crystal (USB chip), ATmega16U2, reset button, regulator, 47 µF caps */}
      <Box x={7.8} z={9.71} y={top} w={4.35} d={1.83} h={1.38} material={M.metal()} />
      <Box x={7.8} z={6.32} y={top} w={1.97} d={1.97} h={0.35} material={M.plastic("#1f2023")} />
      <Box x={2.09} z={0.35} y={top} w={2.36} d={2.36} h={1} material={M.metal()} />
      <Cyl x={2.09} z={0.35} y={top + 1} r={0.65} h={0.5} material={M.plastic("#b91c1c")} />
      <Box x={3.13} z={13.15} y={top} w={2.6} d={2.75} h={0.65} material={M.plastic("#1f2023")} />
      <Box x={3.13} z={11.95} y={top} w={1.3} d={0.6} h={0.65} material={M.metal()} />
      {[7.25, 10].map((x) => (
        <group key={x}>
          <Cyl x={x} z={16.43} y={top} r={1.24} h={0.45} material={M.plastic("#1f2023")} />
          <Cyl x={x} z={16.43} y={top + 0.45} r={1.2} h={1.7} material={M.metal()} />
        </group>
      ))}
      {/* ICSP headers (2 × 3 pins each) */}
      <BoxInstances items={icsp} w={0.25} h={2.4} d={0.25} material={M.gold()} />
      <BoxInstances items={icsp} w={0.98} h={0.98} d={0.98} material={M.plastic("#111113")} />
      {/* L / TX / RX and ON LEDs */}
      {[3.0, 5.45, 6.54].map((z) => (
        <Box key={z} x={10.71} z={z} y={top} w={0.5} d={0.3} h={0.25} material={M.std("#f59e0b", 0.4)} />
      ))}
      <Box x={23.07} z={5.61} y={top} w={0.5} d={0.3} h={0.25} material={M.std("#22c55e", 0.4)} />
    </group>
  );
}

/* ───────────── modules (breakout boards) ───────────── */

/** What the running sketch shows on a module's screen: a live canvas texture over the glass. */
function LiveScreen3D({ rect, y, screen }) {
  const { invalidate } = useThree();
  const W = screenCanvasSize(screen)[0];
  const H = screenCanvasSize(screen)[1];
  const [canvas, tex] = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return [c, t];
  }, [W, H]);
  useEffect(() => () => tex.dispose(), [tex]);
  useLayoutEffect(() => {
    drawScreen(canvas.getContext("2d"), screen, canvas.width, canvas.height);
    tex.needsUpdate = true;
    invalidate();
  }, [screen, canvas, tex, invalidate]);
  return (
    <mesh position={[rect.x + rect.w / 2, y, rect.y + rect.h / 2]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[rect.w * 0.97, rect.h * 0.94]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

const IDLE_SCREENS = {
  digits: { kind: "digits", segs: [0, 0, 0, 0], on: false },
  matrix: { kind: "matrix", rows: [0, 0, 0, 0, 0, 0, 0, 0], on: false }
};
const SCREEN_H = { digits: 2.6, matrix: 3.2 };
const TRAFFIC = { red: 0, yellow: 1, green: 2 };

/** A lamp LED on a module (traffic light): lit from Simulate's glow "r,y,g". */
function Lamp3D({ f, top, level }) {
  const c = LED_COLORS[f.color] || LED_COLORS.red;
  const light = level ? { color: c, level } : null;
  const mats = useGlow(light);
  const lens = mats ? mats.lens : M.glass(c, 0.55);
  return (
    <group>
      <Cyl x={f.x} z={f.y} y={top} r={f.r * 0.9} h={1.4} material={lens} />
      <mesh position={[f.x, top + 1.4, f.y]} material={lens} castShadow>
        <sphereGeometry args={[f.r * 0.9, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {mats ? <sprite position={[f.x, top + 2.6, f.y]} scale={[f.r * 5, f.r * 5, 1]} material={mats.halo} renderOrder={6} userData={{ glow: level }} /> : null}
      {mats ? (
        <mesh position={[f.x, top + 0.05, f.y]} rotation={[-Math.PI / 2, 0, 0]} material={mats.pool} renderOrder={5}>
          <planeGeometry args={[f.r * 9, f.r * 9]} />
        </mesh>
      ) : null}
    </group>
  );
}

/** Thin bare traces (water-level / rain boards). */
function Traces3D({ f, top }) {
  const vertical = f.h > f.w * 1.5;
  const n = Math.max(4, Math.round((vertical ? f.w : f.h) / 0.7));
  const step = (vertical ? f.w : f.h) / n;
  const items = useMemo(
    () => Array.from({ length: n }, (_, k) => (vertical ? [f.x + (k + 0.5) * step, top, f.y + f.h / 2] : [f.x + f.w / 2, top, f.y + (k + 0.5) * step])),
    [f, n, step, top, vertical]
  );
  return <BoxInstances items={items} w={vertical ? 0.14 : f.w} h={0.03} d={vertical ? f.h : 0.14} material={M.std("#e5e7eb", 0.3, 0.7)} />;
}

/** 28BYJ-48 geared stepper standing next to its driver board; the shaft turns with the sketch. */
function Stepper3D({ f, angle }) {
  const r = f.r;
  const turn = typeof angle === "number" ? (-angle * Math.PI) / 180 : 0;
  const sz = f.y - r * 0.32;
  return (
    <group>
      <Box x={f.x} z={f.y} y={6.4} w={r * 2.6} d={r * 0.4} h={0.3} material={M.metal()} />
      <Cyl x={f.x} z={f.y} y={0} r={r} h={6.7} material={M.std("#cfd4db", 0.35, 0.7)} seg={40} />
      <Box x={f.x} z={f.y + r * 0.85} y={0.6} w={r * 1.1} d={r * 0.5} h={5.4} material={M.std("#1d4ed8", 0.5)} />
      <Cyl x={f.x} z={sz} y={6.7} r={r * 0.3} h={0.6} material={M.metal()} />
      <group position={[f.x, 0, sz]} rotation={[0, turn, 0]} userData={{ stepperAngle: angle }}>
        <Cyl x={0} z={0} y={7.3} r={r * 0.16} h={2.4} material={M.gold()} />
        <Box x={0} z={-r * 0.3} y={9.4} w={0.25} d={r * 0.55} h={0.12} material={M.plastic("#334155")} />
      </group>
    </group>
  );
}

function Feature3D({ f, top, glow, pose, screen }) {
  switch (f.shape) {
    case "circle":
      if (f.r > 2)
        return (
          <group>
            <Cyl x={f.x} z={f.y} y={top} r={f.r} h={2.4} material={M.metal()} />
            <Cyl x={f.x} z={f.y} y={top + 2.4} r={f.r * 0.86} h={0.02} material={M.map(`hc-mesh`, meshTexture("hc", { bg: "#9aa3ae", fg: "#4b5563", holes: 9, round: true }), { roughness: 0.7, metalness: 0.4 })} />
          </group>
        );
      if (f.fill === "#cbd5e1")
        // Electret microphone: metal can with a black felt top.
        return (
          <group>
            <Cyl x={f.x} z={f.y} y={top} r={f.r} h={1.9} material={M.metal()} />
            <Cyl x={f.x} z={f.y} y={top + 1.9} r={f.r * 0.85} h={0.03} material={M.plastic("#111113")} />
          </group>
        );
      return (
        <group>
          <Cyl x={f.x} z={f.y} y={top} r={f.r} h={0.9} material={M.metal()} />
          <Cyl x={f.x} z={f.y} y={top + 0.9} r={f.r * 0.8} h={0.8} material={M.glass(f.fill === "#111827" ? "#1f2937" : "#e0f2fe", 0.85)} />
        </group>
      );
    case "rect":
      return <Box x={f.x + f.w / 2} z={f.y + f.h / 2} y={top} w={f.w} d={f.h} h={f.w > 3 ? 3.8 : 0.4} material={f.w > 3 ? M.std(f.fill, 0.35) : M.metal()} />;
    case "dome":
      return (
        <mesh position={[f.x, top, f.y]} material={M.std("#f1f5f9", 0.5)} castShadow>
          <sphereGeometry args={[f.r, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      );
    case "grille":
      return <TopBox x={f.x + f.w / 2} z={f.y + f.h / 2} y={top} w={f.w} d={f.h} h={2.2} top={M.map("dht-grille", meshTexture("dht", { bg: "#f1f5f9", fg: "#94a3b8", holes: 6 }), { roughness: 0.8 })} side={M.std("#f1f5f9", 0.8)} />;
    case "chip":
      return <Box x={f.x + f.w / 2} z={f.y + f.h / 2} y={top} w={f.w} d={f.h} h={Math.min(0.6, 0.15 + f.w * 0.08)} material={M.plastic("#111113")} />;
    case "trimmer":
      return (
        <group>
          <Box x={f.x + 0.9} z={f.y + 0.9} y={top} w={1.8} d={1.8} h={1.1} material={M.std("#2563eb", 0.45)} />
          <Cyl x={f.x + 0.9} z={f.y + 0.9} y={top + 1.1} r={0.5} h={0.15} material={M.gold()} />
        </group>
      );
    case "knob":
      return (
        <group>
          <Box x={f.x} z={f.y} y={top} w={(f.r + 0.6) * 2} d={(f.r + 0.6) * 2} h={2.4} material={M.metal()} />
          <Cyl x={f.x} z={f.y} y={top + 2.4} r={1.4} h={2.2} material={M.std("#d1d5db", 0.35, 0.8)} />
          <Cyl x={f.x} z={f.y} y={top + 4.6} r={1.15} h={5} material={M.std("#e5e7eb", 0.25, 0.9)} />
          <Box x={f.x} z={f.y - 0.95} y={top + 6.6} w={2.2} d={0.4} h={3} material={M.std("#9ca3af", 0.4, 0.8)} />
        </group>
      );
    case "stick":
      return (
        <group>
          <Box x={f.x} z={f.y} y={top} w={f.r * 1.75} d={f.r * 1.75} h={3.2} material={M.plastic("#1f2937")} />
          <mesh position={[f.x, top + 3.2, f.y]} material={M.plastic("#111113")} castShadow>
            <sphereGeometry args={[f.r * 0.62, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
          <Cyl x={f.x} z={f.y} y={top + 4.6} r={0.6} h={2.2} material={M.plastic("#111113")} />
          <Cyl x={f.x} z={f.y} y={top + 6.6} r={f.r * 0.62} rTop={f.r * 0.55} h={1.6} material={M.plastic("#18181b")} />
        </group>
      );
    case "pad":
      return <Cyl x={f.x} z={f.y} y={top} r={f.r} h={0.04} material={M.std("#fca5a5", 0.5)} />;
    case "fork": {
      const pw = f.w * 0.36;
      return (
        <group>
          {[0, f.w - pw].map((dx) => (
            <Box key={dx} x={f.x + dx + pw / 2} z={f.y + f.h / 2 + 0.4} y={top} w={pw * 0.56} d={f.h - 2.4} h={0.03} material={M.gold()} />
          ))}
        </group>
      );
    }
    case "traces":
      return <Traces3D f={f} top={top} />;
    case "coin":
      return <Cyl x={f.x} z={f.y} y={top} r={f.r} h={1.1} material={M.metal()} />;
    case "coil":
      return (
        <group>
          <Cyl x={f.x} z={f.y} y={top} r={f.r} h={2.6} material={M.plastic("#1f2937")} />
          <Cyl x={f.x} z={f.y} y={top + 2.6} r={f.r * 0.55} h={0.04} material={M.std("#b45309", 0.4, 0.6)} />
        </group>
      );
    case "heatsink":
      return (
        <group>
          <Box x={f.x + f.w / 2} z={f.y + f.h / 2} y={top} w={f.w} d={f.h} h={1.2} material={M.std("#111113", 0.5, 0.4)} />
          {Array.from({ length: 7 }, (_, k) => (
            <Box key={k} x={f.x + ((k + 0.5) * f.w) / 7} z={f.y + f.h / 2} y={top + 1.2} w={0.35} d={f.h} h={5.2} material={M.std("#111113", 0.5, 0.4)} />
          ))}
        </group>
      );
    case "terminal": {
      const along = f.w >= f.h;
      const n = Math.max(2, Math.round((along ? f.w : f.h) / 2));
      const step = (along ? f.w : f.h) / n;
      return (
        <group>
          <Box x={f.x + f.w / 2} z={f.y + f.h / 2} y={top} w={f.w} d={f.h} h={3.2} material={M.std("#1d4ed8", 0.45)} />
          {Array.from({ length: n }, (_, k) => (
            <Cyl key={k} x={along ? f.x + (k + 0.5) * step : f.x + f.w / 2} z={along ? f.y + f.h / 2 : f.y + (k + 0.5) * step} y={top + 3.2} r={0.6} h={0.12} material={M.metal()} />
          ))}
        </group>
      );
    }
    case "laser": {
      const lit = typeof glow === "number" && glow > 0;
      return (
        <group>
          <HCyl x={f.x} z={f.y + 1.7} y={top + 0.75} r={0.7} len={3.4} axis="z" material={M.std("#d4a72c", 0.3, 0.9)} />
          <mesh position={[f.x, top + 0.75, f.y - 0.02]} rotation={[Math.PI / 2, 0, 0]} userData={lit ? { glow: 1 } : undefined}>
            <circleGeometry args={[0.35, 20]} />
            {lit ? <meshBasicMaterial color="#ff2a2a" toneMapped={false} side={THREE.DoubleSide} /> : <meshStandardMaterial color="#7f1d1d" side={THREE.DoubleSide} />}
          </mesh>
        </group>
      );
    }
    case "lamp": {
      const levels = typeof glow === "string" ? glow.split(",").map(Number) : [];
      return <Lamp3D f={f} top={top} level={levels[TRAFFIC[f.color]] || 0} />;
    }
    case "coils": {
      const on = screen?.kind === "stepper" ? screen.coils : [];
      return (
        <group>
          {[0, 1, 2, 3].map((k) => (
            <mesh key={k} position={[f.x + k * 1.6, top + 0.3, f.y]} userData={on[k] ? { glow: 1 } : undefined}>
              <boxGeometry args={[0.8, 0.6, 0.5]} />
              {on[k] ? <meshBasicMaterial color="#ff3b30" toneMapped={false} /> : <meshStandardMaterial color="#7f1d1d" roughness={0.4} />}
            </mesh>
          ))}
        </group>
      );
    }
    case "stepper":
      return <Stepper3D f={f} angle={pose} />;
    default:
      return null;
  }
}

function Module3D({ def, mounted, screen = null, glow = null, pose = null }) {
  const a = def.art;
  const b = def.box;
  const s = standoff(def, mounted);
  const top = s + PCB_T;
  // Boards that share their box with something standing beside them (the stepper's motor) are narrower.
  const board = useMemo(() => (a.pcbW ? { ...def, box: { ...b, w: a.pcbW } } : def), [def, a, b]);
  const tex = useMemo(
    () =>
      pcbTexture(board, {
        color: a.pcb,
        ink: a.dark ? "#334155" : "#f8fafc",
        title: a.label
          ? { text: a.label, x: a.labelX ?? b.x + (a.pcbW ?? b.w) / 2, y: a.labelY ?? (a.screen ? b.y + b.h - 1.2 : b.y + b.h / 2 + (a.features?.some((f) => f.shape === "grille") ? 3 : 0.8)) }
          : null
      }),
    [board, a, b]
  );
  const sk = a.screen?.kind;
  const sh = SCREEN_H[sk] ?? 0.5;
  const shown = sk ? (screen?.kind === sk ? screen : IDLE_SCREENS[sk]) : screen?.kind === "oled" || screen?.kind === "lcd" ? screen : null;
  return (
    <group>
      <Pcb def={board} texture={tex} y={s} color={a.pcb} />
      <MaleHeaders pins={def.pins} pcbBottom={s} />
      {(a.features || []).map((f, i) => (
        <Feature3D key={i} f={f} top={f.shape === "stepper" ? 0 : top} glow={glow} pose={pose} screen={screen} />
      ))}
      {a.screen ? (
        <TopBox
          x={a.screen.x + a.screen.w / 2}
          z={a.screen.y + a.screen.h / 2}
          y={top}
          w={a.screen.w}
          d={a.screen.h}
          h={sh}
          top={M.map(
            `screen:${def.type}`,
            a.screen.fill
              ? screenTexture(def.type, { w: a.screen.w, h: a.screen.h, bg: "#4d7c0f", fg: "rgba(190,242,100,0.28)", grid: { cols: 16, rows: 2 } })
              : screenTexture(def.type, { w: a.screen.w, h: a.screen.h, bg: "#05070b", fg: "#05070b" }),
            { roughness: 0.15, metalness: 0.1 }
          )}
          side={M.plastic(sk ? "#e5e7eb" : "#0b0f14")}
        />
      ) : null}
      {a.screen && shown ? <LiveScreen3D rect={a.screen} y={top + sh + 0.02} screen={shown} /> : null}
    </group>
  );
}

/* ───────────── through-hole parts ───────────── */

const LED_COLORS = { red: "#ef4444", green: "#22c55e", yellow: "#facc15", blue: "#3b82f6", white: "#f1f5f9" };

/** Soft round falloff (white → transparent), shared by every LED's halo and light pool. */
let glowTexture = null;
function getGlowTexture() {
  if (glowTexture) return glowTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grad.addColorStop(0.6, "rgba(255,255,255,0.12)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowTexture = new THREE.CanvasTexture(c);
  glowTexture.colorSpace = THREE.SRGBColorSpace;
  return glowTexture;
}

/**
 * Materials for a lit LED (from Simulate): a saturated lens that isn't tone-mapped (so it reads as
 * its own light, not a lit surface), a soft halo and a pool of light on the board. Made per LED and
 * level and disposed when the level changes — the shared M.* cache isn't used for these.
 */
function useGlow(light) {
  const key = light ? `${light.color}|${light.level}` : "";
  const mats = useMemo(() => {
    if (!light) return null;
    const c = new THREE.Color(light.color);
    const lit = c.clone().lerp(new THREE.Color("#ffffff"), 0.15 * light.level);
    const map = getGlowTexture();
    return {
      lens: new THREE.MeshBasicMaterial({ color: lit, transparent: true, opacity: 0.75 + 0.25 * light.level, toneMapped: false }),
      halo: new THREE.SpriteMaterial({ map, color: c, transparent: true, opacity: 0.3 + 0.5 * light.level, depthWrite: false, toneMapped: false }),
      pool: new THREE.MeshBasicMaterial({ map, color: c, transparent: true, opacity: 0.25 + 0.45 * light.level, depthWrite: false, toneMapped: false })
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      mats?.lens.dispose();
      mats?.halo.dispose();
      mats?.pool.dispose();
    },
    [mats]
  );
  return mats;
}

function Halo({ x, light, mats }) {
  const s = 3 + 3.5 * light.level;
  const pool = 4 + 4 * light.level;
  return (
    <>
      <sprite position={[x, 3.1, 3]} scale={[s, s, 1]} material={mats.halo} renderOrder={6} userData={{ glow: light.level }} />
      <mesh position={[x, 0.04, 3]} rotation={[-Math.PI / 2, 0, 0]} material={mats.pool} renderOrder={5}>
        <planeGeometry args={[pool, pool]} />
      </mesh>
    </>
  );
}

function Led({ properties, glow }) {
  const c = LED_COLORS[properties?.color] || LED_COLORS.red;
  const light = glowColor(glow, c);
  const mats = useGlow(light);
  const lens = mats ? mats.lens : M.glass(c);
  return (
    <group>
      <Lead pts={[[0, 0, 3], [0, 1.5, 3]]} />
      <Lead pts={[[1, 0, 3], [1, 0.9, 3], [0.82, 1.5, 3]]} />
      <Cyl x={0.5} z={3} y={1.4} r={1.12} h={0.32} material={mats ? mats.lens : M.glass(c, 0.9)} />
      <Cyl x={0.5} z={3} y={1.72} r={0.98} h={1.9} material={lens} />
      <mesh position={[0.5, 3.62, 3]} material={lens} castShadow>
        <sphereGeometry args={[0.98, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {mats ? <Halo x={0.5} light={light} mats={mats} /> : null}
    </group>
  );
}

function RgbLed({ glow }) {
  const light = glowColor(glow, "#ffffff");
  const mats = useGlow(light);
  const lens = mats ? mats.lens : M.glass("#f8fafc", 0.75);
  return (
    <group>
      {[0, 1, 2, 3].map((x) => (
        <Lead key={x} pts={[[x, 0, 3], [x, 0.9, 3], [1.5 + (x - 1.5) * 0.3, 1.5, 3]]} />
      ))}
      <Cyl x={1.5} z={3} y={1.4} r={1.12} h={0.32} material={mats ? mats.lens : M.glass("#f8fafc", 0.92)} />
      <Cyl x={1.5} z={3} y={1.72} r={0.98} h={1.9} material={lens} />
      <mesh position={[1.5, 3.62, 3]} material={lens} castShadow>
        <sphereGeometry args={[0.98, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {mats ? <Halo x={1.5} light={light} mats={mats} /> : null}
    </group>
  );
}

function Resistor({ properties }) {
  const tex = resistorTexture(properties?.resistance);
  return (
    <group>
      <Lead pts={[[0, 0, 0], [0, 1, 0], [0.9, 1, 0]]} />
      <Lead pts={[[4, 0, 0], [4, 1, 0], [3.1, 1, 0]]} />
      <HCyl x={2} z={0} y={1} r={0.42} len={2.4} material={M.map(`res:${properties?.resistance}`, tex, { roughness: 0.55 })} />
      <HCyl x={1.05} z={0} y={1} r={0.47} len={0.5} material={M.std("#d9b98c", 0.55)} />
      <HCyl x={2.95} z={0} y={1} r={0.47} len={0.5} material={M.std("#d9b98c", 0.55)} />
    </group>
  );
}

function Diode({ body = null, band = null }) {
  return (
    <group>
      <Lead pts={[[0, 0, 0], [0, 0.8, 0], [1.1, 0.8, 0]]} />
      <Lead pts={[[4, 0, 0], [4, 0.8, 0], [2.9, 0.8, 0]]} />
      <HCyl x={2} z={0} y={0.8} r={0.36} len={1.8} material={body ? M.glass(body, 0.85) : M.plastic("#111113")} />
      <HCyl x={2.6} z={0} y={0.8} r={0.37} len={0.25} material={M.std(band || "#cbd5e1", 0.4)} />
    </group>
  );
}

function Capacitor() {
  return (
    <group>
      <Lead pts={[[0, 0, 2], [0, 1.2, 2], [0.3, 1.6, 2]]} />
      <Lead pts={[[1, 0, 2], [1, 1.2, 2], [0.7, 1.6, 2]]} />
      <mesh position={[0.5, 2.4, 2]} rotation={[Math.PI / 2, 0, 0]} material={M.std("#e8902c", 0.5)} castShadow>
        <cylinderGeometry args={[0.9, 0.9, 0.42, 28]} />
      </mesh>
    </group>
  );
}

function Electrolytic() {
  const side = useMemo(() => markingTexture("ecap", { w: 6, h: 2.6, color: "#1e3a8a", ink: "#cbd5e1", lines: [{ text: "▬  −  ▬", size: 0.8, at: 0.5 }] }), []);
  return (
    <group>
      <Lead pts={[[0, 0, 2], [0, 0.6, 2]]} />
      <Lead pts={[[1, 0, 2], [1, 0.6, 2]]} />
      <mesh position={[0.5, 0.6 + 1.3, 2]} rotation={[0, Math.PI, 0]} material={M.map("ecap", side, { roughness: 0.35 })} castShadow>
        <cylinderGeometry args={[1, 1, 2.6, 32]} />
      </mesh>
      <Cyl x={0.5} z={2} y={3.2} r={0.92} h={0.05} material={M.metal()} />
    </group>
  );
}

function To92({ label }) {
  const face = useMemo(() => markingTexture(`to92:${label}`, { w: 2, h: 2, color: "#1c1c1f", lines: [{ text: label, size: 0.42, at: 0.45 }] }), [label]);
  return (
    <group>
      {[0, 1, 2].map((x) => (
        <Lead key={x} pts={[[x, 0, 2], [x, 0.8, 2], [1 + (x - 1) * 0.5, 1.3, 2]]} />
      ))}
      <mesh position={[1, 2.25, 2.0]} material={M.plastic("#1c1c1f")} castShadow>
        <cylinderGeometry args={[0.95, 0.95, 1.9, 28, 1, false, Math.PI / 2, Math.PI]} />
      </mesh>
      <mesh position={[1, 2.25, 2.0]} material={M.map(`to92:${label}`, face)} castShadow>
        <boxGeometry args={[1.9, 1.9, 0.02]} />
      </mesh>
    </group>
  );
}

function Button() {
  return (
    <group>
      {[[0, 0], [0, 3], [2, 0], [2, 3]].map(([x, z]) => (
        <Lead key={`${x}${z}`} pts={[[x, 0, z], [x, 0.3, z], [x + (x ? -0.4 : 0.4), 0.3, z]]} r={0.11} />
      ))}
      <Box x={1} z={1.5} y={0.1} w={2.4} d={2.4} h={1.3} material={M.plastic("#1c1c1f")} />
      <Box x={1} z={1.5} y={1.4} w={2.3} d={2.3} h={0.08} material={M.metal()} />
      <Cyl x={1} z={1.5} y={1.48} r={0.62} h={0.7} material={M.plastic("#27272a")} />
    </group>
  );
}

function SlideSwitch() {
  return (
    <group>
      {[0, 1, 2].map((x) => (
        <Lead key={x} pts={[[x, 0, 0], [x, 0.5, 0]]} r={0.1} />
      ))}
      <Box x={1} z={0} y={0.5} w={3.4} d={1.6} h={1.5} material={M.metal()} />
      <Box x={0.55} z={0} y={2} w={0.7} d={0.6} h={1} material={M.plastic("#18181b")} />
    </group>
  );
}

function Pot() {
  return (
    <group>
      {[0, 1, 2].map((x) => (
        <Lead key={x} pts={[[x, 0, 0], [x, 0.7, 0], [x, 0.7, -0.6]]} r={0.1} />
      ))}
      <Box x={1} z={-1.3} y={0.5} w={3.4} d={2.6} h={1.6} material={M.std("#1d4ed8", 0.45)} />
      <Cyl x={1} z={-1.3} y={2.1} r={0.85} h={0.9} material={M.std("#f1f5f9", 0.5)} />
      <Box x={1} z={-1.3} y={3.0} w={1.2} d={0.18} h={0.06} material={M.plastic("#475569")} />
    </group>
  );
}

function Buzzer() {
  const topTex = useMemo(() => markingTexture("buzzer", { w: 4, h: 4, color: "#141416", ink: "#9ca3af", lines: [{ text: "+", size: 0.9, at: 0.25 }] }), []);
  return (
    <group>
      <Lead pts={[[0, 0, 0], [0, 0.4, 0]]} />
      <Lead pts={[[3, 0, 0], [3, 0.4, 0]]} />
      <mesh position={[1.5, 1.3, 0]} material={[M.plastic("#141416"), M.map("buzzer", topTex), M.plastic("#141416")]} castShadow>
        <cylinderGeometry args={[1.95, 1.95, 1.8, 36]} />
      </mesh>
      <Cyl x={1.5} z={0} y={2.2} r={0.32} h={0.02} material={M.plastic("#000000")} />
    </group>
  );
}

function Ldr() {
  const topTex = useMemo(() => {
    const t = meshTexture("ldr", { bg: "#f2c35b", fg: "#b45309", holes: 5 });
    return t;
  }, []);
  return (
    <group>
      <Lead pts={[[0, 0, 0], [0, 1.4, 0], [0.4, 1.6, 0]]} />
      <Lead pts={[[2, 0, 0], [2, 1.4, 0], [1.6, 1.6, 0]]} />
      <mesh position={[1, 1.8, 0]} material={[M.std("#e7e5e4", 0.4), M.map("ldr", topTex, { roughness: 0.3 }), M.std("#e7e5e4", 0.4)]} castShadow>
        <cylinderGeometry args={[0.98, 0.98, 0.4, 32]} />
      </mesh>
    </group>
  );
}

function Servo({ angle }) {
  // Horn turns with the running sketch (90° = as modelled); without a sketch it stays put.
  const turn = typeof angle === "number" ? ((90 - angle) * Math.PI) / 180 : 0;
  const cable = [
    ["#7c2d12", 2],
    ["#dc2626", 3],
    ["#f97316", 4]
  ];
  return (
    <group>
      <Box x={3.5} z={-6.5} y={0} w={9} d={4.8} h={8.8} material={M.std("#1d4ed8", 0.5)} />
      <Box x={3.5} z={-6.5} y={6.4} w={12.6} d={4.8} h={0.5} material={M.std("#1d4ed8", 0.5)} />
      <Cyl x={1.6} z={-6.5} y={8.8} r={1.5} h={0.7} material={M.std("#1d4ed8", 0.5)} />
      <group position={[1.6, 0, -6.5]} rotation={[0, turn, 0]}>
        <Cyl x={0} z={0} y={9.5} r={0.55} h={0.6} material={M.std("#f8fafc", 0.5)} />
        <Box x={1.8} z={0} y={10.1} w={6} d={1.1} h={0.45} material={M.std("#f8fafc", 0.5)} />
      </group>
      {cable.map(([c, x]) => (
        <Lead key={x} pts={[[3 + (x - 3) * 0.3, 1.2, -4.1], [3 + (x - 3) * 0.3, 1.2, -2.2], [x, 1.4, -1.2], [x, 1.4, -0.6]]} r={0.16} material={M.std(c, 0.6)} />
      ))}
      <Box x={3} z={0} y={0} w={3.1} d={1.2} h={2.2} material={M.plastic("#111113")} />
    </group>
  );
}

function Motor() {
  return (
    <group>
      <HCyl x={0.5} z={-3.6} y={1.9} r={1.9} len={5} axis="z" material={M.metal()} />
      <HCyl x={0.5} z={-6.4} y={1.9} r={0.9} len={0.6} axis="z" material={M.metal()} />
      <HCyl x={0.5} z={-7.4} y={1.9} r={0.14} len={1.6} axis="z" material={M.lead()} />
      <Box x={0.5} z={-1.0} y={0.6} w={2.6} d={0.3} h={2.6} material={M.plastic("#111827")} />
      <Lead pts={[[0, 1.6, -0.9], [0, 1.6, -0.3], [0, 0, 0]]} r={0.13} material={M.std("#dc2626", 0.6)} />
      <Lead pts={[[1, 1.6, -0.9], [1, 1.6, -0.3], [1, 0, 0]]} r={0.13} material={M.std("#111827", 0.6)} />
    </group>
  );
}

function Battery({ properties }) {
  const label = useMemo(() => markingTexture(`batt:${properties?.voltage}`, { w: 4.6, h: 7.4, color: "#1f2937", ink: "#f8fafc", lines: [{ text: `${properties?.voltage || "?"} V`, size: 1, at: 0.45 }, { text: "BATTERY", size: 0.45, at: 0.62, weight: 500 }] }), [properties?.voltage]);
  return (
    <group>
      <TopBox x={1.5} z={-5} y={0} w={4.6} d={7.4} h={2.6} top={M.map(`batt:${properties?.voltage}`, label)} side={M.plastic("#1f2937")} />
      <Lead pts={[[0.6, 1.3, -1.3], [0.6, 1.3, -0.8], [0, 0.6, -0.3], [0, 0, 0]]} r={0.14} material={M.std("#dc2626", 0.6)} />
      <Lead pts={[[2.4, 1.3, -1.3], [2.4, 1.3, -0.8], [3, 0.6, -0.3], [3, 0, 0]]} r={0.14} material={M.std("#111827", 0.6)} />
    </group>
  );
}

function Strip({ def, properties, screen = null }) {
  const n = Math.min(8, Number(properties?.ledCount) || 8);
  const leds = useMemo(() => Array.from({ length: n }, (_, i) => [3.9 + i * 1.5, 0.3, 0]), [n]);
  const colors = screen?.kind === "strip" ? screen.colors : null;
  return (
    <group>
      <Box x={7.5} z={0} y={0.15} w={16} d={2} h={0.15} material={M.plastic("#0b0b0c")} />
      <BoxInstances items={leds} w={1.1} h={0.35} d={1.1} material={M.std("#f8fafc", 0.4)} />
      {colors
        ? leds.map(([x], i) => {
            const c = ledColor(colors[i]);
            return c ? (
              <mesh key={i} position={[x, 0.66, 0]}>
                <boxGeometry args={[0.9, 0.06, 0.9]} />
                <meshBasicMaterial color={c} toneMapped={false} />
              </mesh>
            ) : null;
          })
        : null}
      {def.pins.map((p) => (
        <Lead key={p.id} pts={[[p.x, 0.25, 0.9], [p.x, 0.6, 1.4], [p.x, 0, p.y]]} r={0.12} material={M.std(p.role === "ground" ? "#111827" : p.role === "power-in" ? "#dc2626" : "#16a34a", 0.6)} />
      ))}
    </group>
  );
}

/* ───────────── Wave 1 parts ───────────── */

/** Membrane keypad lying flat, its ribbon ending in a female header on the 8 pins. */
function Keypad3D({ def }) {
  const b = def.box;
  const top = b.y;
  const bottom = -4;
  const tex = keypadTexture(b.w, bottom - top);
  return (
    <group>
      <TopBox x={b.x + b.w / 2} z={(top + bottom) / 2} y={0} w={b.w} d={bottom - top} h={0.3} top={M.map("keypad", tex, { roughness: 0.5 })} side={M.plastic("#111827")} />
      <Box x={3.5} z={(bottom - 0.6) / 2} y={0} w={7.9} d={-0.6 - bottom} h={0.06} material={M.glass("#d6d3d1", 0.7)} />
      <Box x={3.5} z={0} y={0} w={8.1} d={1.2} h={2.4} material={M.plastic("#111113")} />
    </group>
  );
}

function Tilt3D() {
  return (
    <group>
      <Lead pts={[[0, 0, 0], [0, 1.1, 0], [0.2, 1.1, -1.1]]} />
      <Lead pts={[[1, 0, 0], [1, 1.1, 0], [0.8, 1.1, -1.1]]} />
      <HCyl x={0.5} z={-3.2} y={1.1} r={1.1} len={4.2} axis="z" material={M.std("#9ca3af", 0.35, 0.8)} />
      <HCyl x={0.5} z={-1.3} y={1.1} r={1.12} len={0.5} axis="z" material={M.plastic("#111113")} />
    </group>
  );
}

function Reed3D() {
  return (
    <group>
      <Lead pts={[[0, 0, 0], [0, 0.8, 0], [0.8, 0.8, 0]]} />
      <Lead pts={[[4, 0, 0], [4, 0.8, 0], [3.2, 0.8, 0]]} />
      <HCyl x={2} z={0} y={0.8} r={0.45} len={2.6} material={M.glass("#bae6fd", 0.45)} />
      <Box x={1.55} z={0} y={0.76} w={1.4} d={0.12} h={0.06} material={M.std("#64748b", 0.3, 0.8)} />
      <Box x={2.45} z={0} y={0.84} w={1.4} d={0.12} h={0.06} material={M.std("#64748b", 0.3, 0.8)} />
    </group>
  );
}

function SlidePot3D({ def }) {
  const b = def.box;
  const L = b.x + b.w - 0.4;
  const mid = (b.x + L) / 2;
  return (
    <group>
      {def.pins.map((p) => (
        <Lead key={p.id} pts={[[p.x, 0, 0], [p.x, 0.6, 0], [p.x, 0.6, -0.7]]} r={0.1} />
      ))}
      <Box x={b.x + b.w / 2} z={-2.25} y={0.4} w={b.w - 0.2} d={3.3} h={2.4} material={M.std("#cbd5e1", 0.35, 0.7)} />
      <Box x={mid} z={-2.25} y={2.8} w={L - b.x - 2.2} d={0.35} h={0.02} material={M.plastic("#111113")} />
      <Box x={mid} z={-2.25} y={2.8} w={0.4} d={0.3} h={2.2} material={M.metal()} />
      <Box x={mid} z={-2.25} y={5} w={2} d={3.6} h={2.6} material={M.plastic("#111113")} />
    </group>
  );
}

function IrReceiver3D() {
  return (
    <group>
      {[0, 1, 2].map((x) => (
        <Lead key={x} pts={[[x, 0, 0], [x, 1.2, 0]]} />
      ))}
      <Box x={1} z={-0.1} y={1.2} w={3} d={1.4} h={3.4} material={M.plastic("#1f2937")} />
      <mesh position={[1, 3.1, 0.6]} rotation={[Math.PI / 2, 0, 0]} material={M.plastic("#111113")} castShadow>
        <sphereGeometry args={[0.95, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
    </group>
  );
}

/** One-digit 7-segment display: segments lit from Simulate's glow "a,…,g,dp". */
function Seg7_3D({ def, glow }) {
  const b = def.box;
  const levels = typeof glow === "string" ? glow.split(",").map(Number) : [];
  const H = 3;
  const x0 = b.x + 1.3;
  const y0 = b.y + 1.85;
  const w = b.w - 2.9;
  const h = b.h - 3.7;
  const t = 0.38;
  const segs = [
    [x0 + w / 2, y0 + t / 2, w - 2 * t, t],
    [x0 + w - t / 2, y0 + h / 4, t, h / 2 - t * 1.5],
    [x0 + w - t / 2, y0 + (3 * h) / 4, t, h / 2 - t * 1.5],
    [x0 + w / 2, y0 + h - t / 2, w - 2 * t, t],
    [x0 + t / 2, y0 + (3 * h) / 4, t, h / 2 - t * 1.5],
    [x0 + t / 2, y0 + h / 4, t, h / 2 - t * 1.5],
    [x0 + w / 2, y0 + h / 2, w - 2 * t, t],
    [x0 + w + 0.45, y0 + h - t / 2, 0.5, 0.5]
  ];
  return (
    <group>
      <Box x={b.x + b.w / 2} z={b.y + b.h / 2} y={0} w={b.w} d={b.h} h={H} material={M.std("#e5e7eb", 0.6)} />
      <Box x={b.x + b.w / 2} z={b.y + b.h / 2} y={H} w={b.w - 0.3} d={b.h - 0.3} h={0.02} material={M.plastic("#1f2937")} />
      {segs.map(([x, z, sw, sd], k) => (
        <mesh key={k} position={[x, H + 0.03, z]} rotation={[-Math.PI / 2, 0, 0]} userData={levels[k] ? { glow: levels[k] } : undefined}>
          <planeGeometry args={[sw, sd]} />
          {levels[k] ? <meshBasicMaterial color="#ff3b30" toneMapped={false} transparent opacity={0.5 + 0.5 * levels[k]} /> : <meshStandardMaterial color="#4b5563" roughness={0.5} />}
        </mesh>
      ))}
    </group>
  );
}

/** MG996R: tall black case with mounting ears, white horn on the output shaft. */
function Mg996r3D({ def, angle }) {
  const b = def.box;
  const bodyW = 40.7 / 2.54;
  const bodyD = 19.7 / 2.54;
  const bodyX = b.x + (b.w - bodyW) / 2;
  const cz = b.y + bodyD / 2;
  const sx = bodyX + 10 / 2.54;
  const turn = typeof angle === "number" ? ((90 - angle) * Math.PI) / 180 : 0;
  const cable = [
    ["#7c2d12", 2],
    ["#dc2626", 3],
    ["#f97316", 4]
  ];
  return (
    <group>
      <Box x={bodyX + bodyW / 2} z={cz} y={0} w={bodyW} d={bodyD} h={14.6} material={M.plastic("#1f2937")} />
      <Box x={b.x + b.w / 2} z={cz} y={10.6} w={b.w} d={bodyD} h={0.9} material={M.plastic("#1f2937")} />
      <Cyl x={sx} z={cz} y={14.6} r={2.2} h={1.2} material={M.plastic("#1f2937")} />
      <group position={[sx, 0, cz]} rotation={[0, turn, 0]}>
        <Cyl x={0} z={0} y={15.8} r={1} h={0.9} material={M.std("#f8fafc", 0.5)} />
        <Box x={2.8} z={0} y={16.7} w={8} d={1.4} h={0.6} material={M.std("#f8fafc", 0.5)} />
      </group>
      {cable.map(([c, x]) => (
        <Lead key={x} pts={[[bodyX + bodyW * 0.55 + (x - 3) * 0.35, 2, b.y + bodyD], [bodyX + bodyW * 0.55 + (x - 3) * 0.35, 1.6, -3.5], [x, 1.4, -1.2], [x, 1.4, -0.6]]} r={0.18} material={M.std(c, 0.6)} />
      ))}
      <Box x={3} z={0} y={0} w={3.1} d={1.2} h={2.2} material={M.plastic("#111113")} />
    </group>
  );
}

function To220_3D({ def }) {
  const label = def.art.label;
  const face = useMemo(() => markingTexture(`to220:${label}`, { w: 4, h: 3.6, color: "#111113", lines: [{ text: label, size: 0.6, at: 0.5 }] }), [label]);
  return (
    <group>
      {[0, 1, 2].map((x) => (
        <Lead key={x} pts={[[x, 0, 0], [x, 1.6, 0]]} r={0.12} />
      ))}
      <Box x={1} z={0} y={1.6} w={4} d={1.8} h={3.6} material={M.plastic("#111113")} />
      <mesh position={[1, 3.4, 0.91]} material={M.map(`to220:${label}`, face)}>
        <planeGeometry args={[4, 3.6]} />
      </mesh>
      <Box x={1} z={-0.65} y={5.2} w={4} d={0.5} h={2.5} material={M.metal()} />
    </group>
  );
}

function Dip3D({ def }) {
  const xs = def.pins.map((p) => p.x);
  const x0 = Math.min(...xs) - 0.6;
  const x1 = Math.max(...xs) + 0.6;
  const label = def.art.label;
  const face = useMemo(() => markingTexture(`dip:${label}`, { w: x1 - x0, h: 2.5, color: "#18181b", lines: [{ text: label, size: label.length > 6 ? 0.55 : 0.45, at: 0.5, mono: true }], dot: true }), [label, x0, x1]);
  return (
    <group>
      {def.pins.map((p) => (
        <Lead key={p.id} pts={[[p.x, 0, p.y], [p.x, 0.9, p.y], [p.x, 0.9, p.y === 0 ? 0.3 : 2.7]]} r={0.1} />
      ))}
      <TopBox x={(x0 + x1) / 2} z={1.5} y={0.5} w={x1 - x0} d={2.5} h={1.3} top={M.map(`dip:${label}`, face)} side={M.plastic("#18181b")} />
    </group>
  );
}

function BatteryPack3D({ def }) {
  const a = def.art;
  const b = def.box;
  const d = b.h - 1.3;
  const H = a.label === "9V" ? 6.9 : a.label === "18650" ? 8 : 6;
  const cells = a.label.startsWith("4") ? 4 : a.label === "18650" ? 1 : 0;
  const face = useMemo(() => markingTexture(`pack:${def.type}`, { w: b.w, h: d, color: a.color, ink: "#f8fafc", lines: [{ text: a.label, size: Math.min(2.4, b.w / 4), at: 0.5 }] }), [def.type, b.w, d, a]);
  const cw = cells ? (b.w - 1.2) / cells : 0;
  return (
    <group>
      {cells ? (
        <group>
          <Box x={b.x + b.w / 2} z={b.y + d / 2} y={0} w={b.w} d={d} h={1} material={M.plastic(a.color)} />
          {Array.from({ length: cells }, (_, k) => (
            <HCyl key={k} x={b.x + 0.6 + (k + 0.5) * cw} z={b.y + d / 2} y={1 + cw * 0.45} r={cw * 0.45} len={d - 1.6} axis="z" material={M.std(cells === 1 ? "#16a34a" : "#9ca3af", 0.4, cells === 1 ? 0.1 : 0.7)} />
          ))}
          <Box x={b.x + 0.15} z={b.y + d / 2} y={0} w={0.3} d={d} h={H * 0.7} material={M.plastic(a.color)} />
          <Box x={b.x + b.w - 0.15} z={b.y + d / 2} y={0} w={0.3} d={d} h={H * 0.7} material={M.plastic(a.color)} />
        </group>
      ) : (
        <group>
          <TopBox x={b.x + b.w / 2} z={b.y + d / 2} y={0} w={b.w} d={d} h={H} top={M.map(`pack:${def.type}`, face)} side={M.plastic(a.color)} />
          <Cyl x={b.x + b.w * 0.3} z={b.y + 1.4} y={H} r={0.9} h={0.8} material={M.metal()} />
          <Cyl x={b.x + b.w * 0.7} z={b.y + 1.4} y={H} r={1} h={0.8} material={M.metal()} seg={6} />
        </group>
      )}
      <Lead pts={[[0, 1, b.y + d], [0, 1, -0.4], [0, 0, 0]]} r={0.14} material={M.std("#dc2626", 0.6)} />
      <Lead pts={[[2, 1, b.y + d], [2, 1, -0.4], [2, 0, 0]]} r={0.14} material={M.std("#111827", 0.6)} />
    </group>
  );
}

/** Generic fallback: a labelled block over its pins. */
function Fallback({ def }) {
  const b = def.box;
  return (
    <group>
      {def.pins.map((p) => (
        <Lead key={p.id} pts={[[p.x, 0, p.y], [p.x, 0.5, p.y]]} />
      ))}
      <Box x={b.x + b.w / 2} z={b.y + b.h / 2} y={0.5} w={b.w} d={b.h} h={1.2} material={M.std("#64748b", 0.5)} />
    </group>
  );
}

/** One part in local coordinates. */
export const PartModel = memo(function PartModel({ def, properties, mounted, glow = null, pose = null, screen = null }) {
  const kind = def.art?.kind;
  if (kind === "breadboard") return <Breadboard3D def={def} />;
  if (def.type === "esp32-devkit") return <Esp32 def={def} mounted={mounted} />;
  if (def.type === "arduino-nano") return <Nano def={def} mounted={mounted} />;
  if (def.type === "arduino-uno") return <Uno def={def} />;
  if (kind === "module") return <Module3D def={def} mounted={mounted} screen={screen} glow={glow} pose={pose} />;
  switch (kind) {
    case "led":
      return <Led properties={properties} glow={glow} />;
    case "rgb-led":
      return <RgbLed glow={glow} />;
    case "resistor":
      return <Resistor properties={properties} />;
    case "diode":
      return <Diode body={def.art.body} band={def.art.band} />;
    case "capacitor":
      return <Capacitor />;
    case "capacitor-e":
      return <Electrolytic />;
    case "transistor":
      return <To92 label="2N2222" />;
    case "lm35":
      return <To92 label="LM35" />;
    case "button":
      return <Button />;
    case "switch":
      return <SlideSwitch />;
    case "pot":
      return <Pot />;
    case "buzzer":
      return <Buzzer />;
    case "ldr":
      return <Ldr />;
    case "servo":
      return def.art.model === "MG996R" ? <Mg996r3D def={def} angle={pose} /> : <Servo angle={pose} />;
    case "to92":
      return <To92 label={def.art.label} />;
    case "keypad":
      return <Keypad3D def={def} />;
    case "tilt":
      return <Tilt3D />;
    case "reed":
      return <Reed3D />;
    case "slide-pot":
      return <SlidePot3D def={def} />;
    case "ir-receiver":
      return <IrReceiver3D />;
    case "seg7":
      return <Seg7_3D def={def} glow={glow} />;
    case "to220":
      return <To220_3D def={def} />;
    case "dip":
      return <Dip3D def={def} />;
    case "battery-pack":
      return <BatteryPack3D def={def} />;
    case "motor":
      return <Motor />;
    case "battery":
      return <Battery properties={properties} />;
    case "strip":
      return <Strip def={def} properties={properties} screen={screen} />;
    default:
      return <Fallback def={def} />;
  }
});
