"use client";

/**
 * The 3D bench: the same circuit document as the 2D canvas, drawn as real parts on a table.
 *
 * Editing rules are shared with the 2D view (moveComponents / addWire / updateWire, the same
 * pitch grid and the same mounts), so a circuit built in one view is identical in the other.
 * Pointer handling is ours (capture phase on the wrapper); anything we don't use falls through to
 * OrbitControls: left-drag empty space to orbit, right-drag to pan, scroll to zoom.
 */

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { PITCH, WIRE_COLORS } from "../../lib/constants";
import { getComponentDef } from "../../lib/components";
import { pinWorld, pivotOf, snap, worldBox } from "../../lib/geometry";
import { addWire, contentBounds, moveComponents, movingSet, reconnectWire, updateWire } from "../../lib/ops";
import { formatOhms, measure } from "../../lib/meter";
import { describePin } from "../../lib/pinInfo";
import { formatVolts, glowOf, poseOf } from "../../lib/dc";
import { parsePinRef } from "../../lib/schema";
import { suggestPins } from "../../lib/suggestPins";
import { benchCard } from "../BenchControls";
import { useTheme } from "../useTheme";
import { CanvasMenu, PART_MIME, PinCard, autoColor, distToSegment, liveAt } from "../CircuitCanvas";
import { LabIcon } from "../labUi";
import { BB_H, M, PartModel, attachY } from "./models";
import { METER, Multimeter3D, Probe3D, jackPosition } from "./meter3d";
import { markTip, useTips } from "../useTips";
import { matTexture } from "./textures";

const TIPS_3D = [
  ["add", "Drag parts from the library"],
  ["wire", "Click a pin to start a wire"],
  ["view", "Drag to look around, right-drag to move, scroll to zoom"]
];

const P = PITCH;
const LIFT = 1.4; // parts float this much while being dragged
const HOUSING = 2.2; // jumper-wire plug height above the hole
const WIRE_HEX = Object.fromEntries(WIRE_COLORS.map((c) => [c.id, c.hex]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const VIEW_ANGLED = new THREE.Vector3(0, 1.2, 1).normalize();
const VIEW_TOP = new THREE.Vector3(0, 1, 0.0008).normalize();
const VIEWS = {
  front: new THREE.Vector3(0, 0.25, 1),
  back: new THREE.Vector3(0, 0.25, -1),
  right: new THREE.Vector3(1, 0.25, 0),
  left: new THREE.Vector3(-1, 0.25, 0),
  top: VIEW_TOP
};
const PREFS_KEY = "electronic-lab-bench3d";
const QUALITIES = [
  ["auto", "Auto"],
  ["high", "High"],
  ["fast", "Fast"]
];

function loadPrefs() {
  const base = { quality: "auto", names: false };
  if (typeof window === "undefined") return base;
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) || "{}");
    return {
      quality: QUALITIES.some(([id]) => id === saved.quality) ? saved.quality : base.quality,
      names: saved.names === true
    };
  } catch {
    return base;
  }
}

/** Weak machines (school laptops, Chromebooks) start without shadows and at 1× resolution. */
function lowEndDevice() {
  if (typeof navigator === "undefined") return false;
  const cores = navigator.hardwareConcurrency || 8;
  const mem = navigator.deviceMemory || 8;
  return cores <= 4 || mem <= 4;
}

/**
 * Auto quality also drops to Fast for big circuits: every mesh is drawn a second time for shadows,
 * so ~300 parts means ~7,000 draw calls per frame with shadows on and about half that without.
 * Two thresholds so adding and removing one part near the limit doesn't flip it back and forth.
 */
const BIG_SCENE = { fastAbove: 120, highBelow: 100 };

const NO_INSETS = { left: 0, right: 0, top: 0, bottom: 0 };
/** The room around the mat: a light studio, or the bench at night, where lit LEDs stand out. */
const ROOM = {
  light: { wall: "#dfe6ee", desk: "#d3dce7", mat: "#ffffff", edge: "#2f5446", sky: "#ffffff", ground: "#c3cfde", fill: 0.7, key: 1.9, env: 0.55 },
  dark: { wall: "#0e1930", desk: "#111f3a", mat: "#7f95b0", edge: "#1a3040", sky: "#b9ccec", ground: "#1b2b4b", fill: 0.55, key: 1.35, env: 0.4 }
};

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

let audio = null;
/** The meter's continuity beep (short, quiet). */
function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audio = audio || new Ctx();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = "square";
    o.frequency.value = 2700;
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.05, audio.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.22);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + 0.24);
  } catch {
    /* no sound: the display still shows the reading */
  }
}

/* ───────────── scene model (pure) ───────────── */

function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Where every part stands and where every pin is in 3D (units = pitch). */
function buildModel(circuit, liftIds) {
  const list = [];
  const boards = [];
  for (const comp of circuit.components) {
    const def = getComponentDef(comp.type);
    const place = circuit.layout.components[comp.id];
    if (!def || !place) continue;
    list.push({ comp, def, place });
    if (def.breadboard) boards.push({ id: comp.id, box: worldBox(def, place) });
  }
  const mountedIds = new Set();
  const occupied = new Set();
  for (const k of circuit.connections) {
    if (k.kind !== "mount") continue;
    const a = parsePinRef(k.from)?.inst;
    if (a) mountedIds.add(a);
    occupied.add(k.to);
  }
  const parts = [];
  const pins = [];
  const pos = new Map();
  for (const { comp, def, place } of list) {
    let base = 0;
    if (!def.breadboard) {
      const b = worldBox(def, place);
      const area = Math.max(1, b.w * b.h);
      const on = boards.some((bb) => bb.id !== comp.id && overlapArea(b, bb.box) >= area * 0.3);
      if (on) base = BB_H;
    }
    if (liftIds?.has(comp.id)) base += LIFT;
    const mounted = mountedIds.has(comp.id);
    parts.push({ comp, def, place, base, mounted });
    for (const pin of def.pins) {
      const w = pinWorld(def, pin, place);
      const ref = `${comp.id}.${pin.id}`;
      const p = { ref, inst: comp.id, hole: pin.role === "hole", x: w.x / P, y: base + attachY(def, pin, mounted), z: w.y / P };
      pins.push(p);
      pos.set(ref, p);
    }
  }
  // Breadboards first so they're drawn (and picked) underneath.
  parts.sort((a, b) => Number(Boolean(b.def.breadboard)) - Number(Boolean(a.def.breadboard)));
  return { parts, pins, pos, occupied };
}

/** Polyline with its corners rounded off (solid-core wire bends). */
function rounded(points, r = 0.35) {
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const p = points[i];
    const a = points[i - 1].clone().sub(p);
    const b = points[i + 1].clone().sub(p);
    const ra = Math.min(r, a.length() / 2);
    const rb = Math.min(r, b.length() / 2);
    out.push(p.clone().add(a.normalize().multiplyScalar(ra)), p, p.clone().add(b.normalize().multiplyScalar(rb)));
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Path of a wire. "jumper": up out of the first hole through a plug, an arch (or the user's bends),
 * down into the second. "flat": solid-core wire bent down into both holes, lying just above the board.
 */
function wireCurve(a, b, bends, style = "jumper") {
  if (style === "flat") {
    const H = Math.max(a.y, b.y) + 0.45;
    const v = [new THREE.Vector3(a.x, a.y + 0.05, a.z), new THREE.Vector3(a.x, H, a.z)];
    for (const p of bends) v.push(new THREE.Vector3(p.x, H, p.z));
    v.push(new THREE.Vector3(b.x, H, b.z), new THREE.Vector3(b.x, b.y + 0.05, b.z));
    const pts = rounded(v.filter((p, i) => i === 0 || p.distanceToSquared(v[i - 1]) > 1e-6));
    return { curve: new THREE.CatmullRomCurve3(pts, false, "centripetal", 0.5), H, segments: 24 + 12 * pts.length };
  }
  const ya = a.y + HOUSING;
  const yb = b.y + HOUSING;
  const chain = [[a.x, a.z], ...bends.map((p) => [p.x, p.z]), [b.x, b.z]];
  let len = 0;
  for (let i = 0; i < chain.length - 1; i += 1) len += Math.hypot(chain[i + 1][0] - chain[i][0], chain[i + 1][1] - chain[i][1]);
  const H = Math.max(ya, yb) + clamp(len * 0.12, 0.8, 6);
  const v = [new THREE.Vector3(a.x, ya, a.z), new THREE.Vector3(a.x, ya + 0.7, a.z)];
  if (bends.length) for (const p of bends) v.push(new THREE.Vector3(p.x, H, p.z));
  else v.push(new THREE.Vector3((a.x + b.x) / 2, H, (a.z + b.z) / 2));
  v.push(new THREE.Vector3(b.x, yb + 0.7, b.z), new THREE.Vector3(b.x, yb, b.z));
  return { curve: new THREE.CatmullRomCurve3(v, false, "centripetal", 0.5), H, segments: 18 + 10 * v.length };
}

/* ───────────── 3D pieces ───────────── */

const rings = new Map();
function ringMat(color) {
  if (!rings.has(color)) rings.set(color, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false }));
  return rings.get(color);
}

function PinRing({ p, color = "#2563eb", r = 0.5 }) {
  return (
    <mesh position={[p.x, p.y + 0.06, p.z]} rotation={[-Math.PI / 2, 0, 0]} material={ringMat(color)} renderOrder={20}>
      <ringGeometry args={[r * 0.68, r, 28]} />
    </mesh>
  );
}

/** Where a wire being drawn would fit: a lit pin, bigger when only a few are lit. */
function PinHint({ p, few }) {
  return (
    <group>
      <PinRing p={p} color="#00cffa" r={few ? 1.25 : 0.72} />
      <mesh position={[p.x, p.y + 0.05, p.z]} rotation={[-Math.PI / 2, 0, 0]} material={HINT_FILL} renderOrder={19}>
        <circleGeometry args={[few ? 1.05 : 0.6, 28]} />
      </mesh>
    </group>
  );
}
const HINT_FILL = new THREE.MeshBasicMaterial({ color: "#00cffa", transparent: true, opacity: 0.45, depthTest: false, depthWrite: false });
const FEW_HINTS = 4; // up to this many are named on the bench

const PartNode3D = memo(function PartNode3D({ comp, def, place, base, mounted, onMeasure, glow, pose, screen }) {
  const ref = useRef(null);
  const pv = pivotOf(def);
  const rot = -((place.rotation || 0) * Math.PI) / 180;
  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(g);
    box.min.y = Math.max(box.min.y, base); // header pins go into the surface; outline what's above it
    onMeasure(comp.id, box);
  }, [comp, def, place, base, mounted, onMeasure]);
  return (
    <group ref={ref} position={[place.x / P + pv.x, base, place.y / P + pv.y]} rotation={[0, rot, 0]} userData={{ partId: comp.id }}>
      <group position={[-pv.x, 0, -pv.y]}>
        <PartModel def={def} properties={comp.properties} mounted={mounted} glow={glow} pose={pose} screen={screen} />
      </group>
    </group>
  );
});

function WireEnds({ a, b, style }) {
  if (style === "flat") {
    // Bare tinned ends going into the holes.
    return (
      <>
        {[a, b].map((p, i) => (
          <mesh key={i} position={[p.x, p.y - 0.1, p.z]} material={M.lead()}>
            <cylinderGeometry args={[0.1, 0.1, 0.5, 8]} />
          </mesh>
        ))}
      </>
    );
  }
  return (
    <>
      {[a, b].map((p, i) => (
        <group key={i} position={[p.x, p.y, p.z]}>
          <mesh position={[0, 0.15 + (HOUSING - 0.15) / 2, 0]} material={M.plastic("#1f2937")} castShadow>
            <boxGeometry args={[0.78, HOUSING - 0.15, 0.78]} />
          </mesh>
          <mesh position={[0, -0.1, 0]} material={M.metal()}>
            <cylinderGeometry args={[0.11, 0.11, 0.5, 8]} />
          </mesh>
        </group>
      ))}
    </>
  );
}

const Wire3D = memo(function Wire3D({ id, a, b, bends, color, style, selected, hot, showBends, moving }) {
  const key = `${style}|${a.x},${a.y},${a.z}|${b.x},${b.y},${b.z}|${bends.map((p) => `${p.x},${p.z}`).join(";")}`;
  const { tube, pick, glow, H } = useMemo(() => {
    const { curve, H: h, segments } = wireCurve(a, b, bends, style);
    return {
      tube: new THREE.TubeGeometry(curve, segments, style === "flat" ? 0.2 : 0.24, 10, false),
      pick: new THREE.TubeGeometry(curve, Math.ceil(segments / 2), 0.8, 6, false),
      glow: new THREE.TubeGeometry(curve, Math.ceil(segments / 2), 0.46, 10, false),
      H: h
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      tube.dispose();
      pick.dispose();
      glow.dispose();
    },
    [tube, pick, glow]
  );
  const glowMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: selected ? "#2563eb" : "#f59e0b", transparent: true, opacity: 0.32, depthWrite: false }),
    [selected]
  );
  useEffect(() => () => glowMat.dispose(), [glowMat]);
  return (
    <group>
      <mesh geometry={tube} material={M.std(WIRE_HEX[color] || WIRE_HEX.green, 0.42)} castShadow />
      {selected || hot ? <mesh geometry={glow} material={glowMat} /> : null}
      {moving ? null : <mesh geometry={pick} visible={false} userData={{ wireId: id }} />}
      <WireEnds a={a} b={b} style={style} />
      {showBends
        ? [
            [a, "from"],
            [b, "to"]
          ].map(([p, end]) => (
            <mesh key={end} position={[p.x, p.y + (style === "flat" ? 0.75 : HOUSING + 0.45), p.z]} material={M.std("#2563eb", 0.35)} userData={{ wireEnd: `${id}:${end}` }} renderOrder={16}>
              <sphereGeometry args={[0.55, 18, 12]} />
            </mesh>
          ))
        : null}
      {showBends
        ? bends.map((p, i) => (
            <mesh key={i} position={[p.x, H, p.z]} material={M.std("#ffffff", 0.35)} userData={{ bend: `${id}:${i}` }} renderOrder={15}>
              <boxGeometry args={[1, 1, 1]} />
            </mesh>
          ))
        : null}
    </group>
  );
});

function DraftWire({ a, b, bends, color, style }) {
  const geo = useMemo(() => {
    const { curve, segments } = wireCurve(a, b, bends, style);
    return new THREE.TubeGeometry(curve, segments, 0.22, 8, false);
  }, [a, b, bends, style]);
  useEffect(() => () => geo.dispose(), [geo]);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: color || "#2563eb", transparent: true, opacity: 0.75, depthWrite: false }), [color]);
  useEffect(() => () => mat.dispose(), [mat]);
  return <mesh geometry={geo} material={mat} renderOrder={12} />;
}

function SelectionBox({ box }) {
  const { geo, center } = useMemo(() => {
    const b = box.clone().expandByScalar(0.35);
    const size = b.getSize(new THREE.Vector3());
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z));
    return { geo: g, center: b.getCenter(new THREE.Vector3()) };
  }, [box]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <lineSegments geometry={geo} position={center} renderOrder={18}>
      <lineBasicMaterial color="#2563eb" transparent opacity={0.95} depthTest={false} />
    </lineSegments>
  );
}

/** A cutting mat (inch grid) under the work, on a plain desk. The mat grows with the circuit. */
function Table({ bounds, room }) {
  const c = bounds.center;
  const cx = Math.round(c.x / 10) * 10;
  const cz = Math.round(c.z / 10) * 10;
  const w = Math.max(220, Math.ceil((bounds.radius * 2 + 60) / 20) * 20);
  const d = Math.max(150, Math.ceil((bounds.radius * 1.6 + 50) / 20) * 20);
  const tex = useMemo(() => {
    const t = matTexture().clone();
    t.repeat.set(w / 10, d / 10);
    t.needsUpdate = true;
    return t;
  }, [w, d]);
  useEffect(() => () => tex.dispose(), [tex]);
  const top = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, color: room.mat, roughness: 0.92, metalness: 0 }), [tex, room]);
  useEffect(() => () => top.dispose(), [top]);
  const edge = M.std(room.edge, 0.9);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.32, 0]} receiveShadow>
        <planeGeometry args={[9000, 9000]} />
        <meshStandardMaterial color={room.desk} roughness={0.95} />
      </mesh>
      <mesh position={[cx, -0.16, cz]} material={[edge, edge, top, edge, edge, edge]} receiveShadow>
        <boxGeometry args={[w, 0.3, d]} />
      </mesh>
    </>
  );
}

/** Camera controls, environment lighting and the overlay projector. */
function Rig({ apiRef, overlayRef, boxesRef, cubeRef, panMode, onReady, insets, room }) {
  const { camera, gl, scene, invalidate, size } = useThree();
  const controlsRef = useRef(null);
  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.14;
    c.screenSpacePanning = false;
    c.zoomToCursor = true;
    c.minDistance = 6;
    c.maxDistance = 1200;
    c.maxPolarAngle = Math.PI * 0.47;
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    const onChange = () => invalidate();
    c.addEventListener("change", onChange);
    controlsRef.current = c;
    apiRef.current = { ...apiRef.current, camera, gl, scene, controls: c, invalidate };
    onReady?.();
    return () => {
      c.removeEventListener("change", onChange);
      c.dispose();
    };
  }, [camera, gl, scene, invalidate, apiRef]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (controlsRef.current) controlsRef.current.mouseButtons.LEFT = panMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  }, [panMode]);

  // The panels cover part of the canvas, so the picture is shifted to put its centre in the middle of
  // what's left. When a panel opens or closes the shift glides.
  const shift = useRef(null);
  const shiftTo = useRef({ x: 0, y: 0 });
  shiftTo.current = { x: (insets.right - insets.left) / 2, y: (insets.bottom - insets.top) / 2 };
  useEffect(() => {
    if (shift.current) shift.current.dirty = true;
    invalidate();
  }, [size, insets.left, insets.right, insets.top, insets.bottom, invalidate]);
  const applyShift = (state, delta) => {
    const to = shiftTo.current;
    const now = shift.current;
    if (!now || reducedMotion()) shift.current = { ...to, dirty: true };
    else if (now.x !== to.x || now.y !== to.y) {
      const k = 1 - Math.exp(-Math.min(delta, 0.05) * 14);
      now.x += (to.x - now.x) * k;
      now.y += (to.y - now.y) * k;
      if (Math.abs(to.x - now.x) + Math.abs(to.y - now.y) < 0.5) Object.assign(now, to);
      else state.invalidate();
      now.dirty = true;
    }
    if (!shift.current.dirty) return;
    shift.current.dirty = false;
    const { width, height } = state.size;
    camera.setViewOffset(width, height, shift.current.x, shift.current.y, width, height);
  };

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    invalidate();
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
      room.traverse?.((o) => {
        o.geometry?.dispose?.();
        o.material?.dispose?.();
      });
    };
  }, [gl, scene, invalidate]);

  useEffect(() => {
    scene.environmentIntensity = room.env;
    scene.background = new THREE.Color(room.wall);
    scene.fog = new THREE.Fog(room.wall, 260, 720);
    invalidate();
  }, [scene, room, invalidate]);

  const v = useMemo(() => new THREE.Vector3(), []);
  const sph = useMemo(() => ({ a: new THREE.Spherical(), b: new THREE.Spherical(), off: new THREE.Vector3() }), []);
  useFrame((state, delta) => {
    applyShift(state, delta);
    // The haze starts behind the work however far back the camera is, or a narrow screen (which has to
    // stand far away to fit everything) would see it all through fog.
    if (scene.fog && controlsRef.current) {
      const away = camera.position.distanceTo(controlsRef.current.target);
      scene.fog.near = Math.max(260, away * 1.6);
      scene.fog.far = Math.max(720, away * 4);
    }
    // Camera moves (presets, fit, focus, zoom buttons) glide along the orbit instead of jumping.
    const anim = apiRef.current.anim;
    const c = controlsRef.current;
    if (anim && c) {
      const t = Math.min(1, (performance.now() - anim.t0) / anim.dur);
      const e = 1 - (1 - t) ** 3;
      sph.a.setFromVector3(anim.fromOff);
      sph.b.setFromVector3(anim.toOff);
      let dTheta = sph.b.theta - sph.a.theta;
      if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
      if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
      sph.a.radius += (sph.b.radius - sph.a.radius) * e;
      sph.a.phi += (sph.b.phi - sph.a.phi) * e;
      sph.a.theta += dTheta * e;
      c.target.lerpVectors(anim.fromTarget, anim.toTarget, e);
      camera.position.copy(c.target).add(sph.off.setFromSpherical(sph.a));
      if (t >= 1) apiRef.current.anim = null;
      else state.invalidate();
    }
    c?.update();
    // The view cube turns with the camera.
    if (cubeRef.current) {
      camera.updateMatrixWorld();
      const m = camera.matrixWorldInverse.elements;
      const f = (n) => n.toFixed(5);
      cubeRef.current.style.transform = `matrix3d(${f(m[0])},${f(-m[1])},${f(m[2])},0,${f(-m[4])},${f(m[5])},${f(-m[6])},0,${f(m[8])},${f(-m[9])},${f(m[10])},0,0,0,0,1)`;
    }
    // Labels and badges are HTML; place them where their part is on screen.
    const entries = overlayRef.current;
    if (!entries.size) return;
    const { width, height } = state.size;
    camera.updateMatrixWorld();
    for (const it of entries.values()) {
      const box = it.at ? null : boxesRef.current.get(it.id);
      if ((!box && !it.at) || !it.el) {
        if (it.el) it.el.style.visibility = "hidden";
        continue;
      }
      if (it.at) v.set(it.at.x, it.at.y, it.at.z);
      else if (it.kind === "badge") v.set(box.max.x, box.max.y + 0.4, box.min.z);
      else v.set((box.min.x + box.max.x) / 2, box.max.y + 0.6, (box.min.z + box.max.z) / 2);
      v.project(camera);
      if (v.z > 1) {
        it.el.style.visibility = "hidden";
        continue;
      }
      const x = ((v.x + 1) / 2) * width;
      const y = ((1 - v.y) / 2) * height;
      it.el.style.visibility = "visible";
      it.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    }
  });
  return null;
}

function Lights({ bounds, shadows, room }) {
  const ref = useRef(null);
  const { scene } = useThree();
  useLayoutEffect(() => {
    const l = ref.current;
    if (!l) return;
    const c = bounds.center;
    const R = bounds.radius;
    const dir = new THREE.Vector3(-0.45, 1, 0.55).normalize();
    l.position.copy(c).addScaledVector(dir, R + 90);
    l.target.position.copy(c);
    if (!l.target.parent) scene.add(l.target);
    l.target.updateMatrixWorld();
    const cam = l.shadow.camera;
    const s = R + 10;
    cam.left = -s;
    cam.right = s;
    cam.top = s;
    cam.bottom = -s;
    cam.near = 1;
    cam.far = R * 2 + 220;
    cam.updateProjectionMatrix();
    l.shadow.needsUpdate = true;
  }, [bounds, scene]);
  return (
    <>
      <hemisphereLight color={room.sky} groundColor={room.ground} intensity={room.fill} />
      <directionalLight ref={ref} intensity={room.key} castShadow={shadows} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.035} />
    </>
  );
}

/** Rebuild shaders when shadows are switched on or off. */
function QualityRefresh({ high }) {
  const { scene, invalidate } = useThree();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    scene.traverse((o) => {
      const m = o.material;
      if (m) for (const x of Array.isArray(m) ? m : [m]) x.needsUpdate = true;
    });
    invalidate();
  }, [high, scene, invalidate]);
  return null;
}

/** Everything inside the canvas. Pure rendering — all decisions are made by Scene3D. */
function Bench({ model, wires, selectedParts, selectedWire, hot, hoverWire, movingWire, draftView, hoverPin, highlightPins, landing, apiRef, onMeasure, boxes, bounds, readOnly, high, meter, sim, room, suggested }) {
  const partsRef = useRef(null);
  const wiresRef = useRef(null);
  useEffect(() => {
    apiRef.current = { ...apiRef.current, partsGroup: partsRef.current, wiresGroup: wiresRef.current };
  }, [apiRef]);
  return (
    <>
      <QualityRefresh high={high} />
      <Lights bounds={bounds} shadows={high} room={room} />
      <Table bounds={bounds} room={room} />
      <group ref={partsRef}>
        {model.parts.map(({ comp, def, place, base, mounted }) => (
          <PartNode3D key={comp.id} comp={comp} def={def} place={place} base={base} mounted={mounted} onMeasure={onMeasure} glow={glowOf(sim?.parts[comp.id])} pose={poseOf(sim?.parts[comp.id])} screen={sim?.parts[comp.id]?.screen || null} />
        ))}
      </group>
      <group ref={wiresRef}>
        {wires.map((w) => (
          <Wire3D
            key={w.id}
            {...w}
            selected={selectedWire === w.id}
            hot={hoverWire === w.id || hot.has(w.from) || hot.has(w.to)}
            showBends={!readOnly && selectedWire === w.id}
            moving={movingWire === w.id}
          />
        ))}
      </group>
      {[...selectedParts].map((id) => (boxes.get(id) ? <SelectionBox key={id} box={boxes.get(id)} /> : null))}
      {[...highlightPins].map((ref) => {
        const p = model.pos.get(ref);
        return p ? <PinRing key={`h${ref}`} p={p} color="#f59e0b" r={0.62} /> : null;
      })}
      {suggested.map((ref) => {
        const p = model.pos.get(ref);
        return p ? <PinHint key={`s${ref}`} p={p} few={suggested.length <= FEW_HINTS} /> : null;
      })}
      {landing.map((p) => (
        <PinRing key={`l${p.ref}`} p={p} color="#16a34a" r={0.55} />
      ))}
      {hoverPin && model.pos.get(hoverPin) ? <PinRing p={model.pos.get(hoverPin)} color="#2563eb" r={0.72} /> : null}
      {meter ? (
        <>
          <Multimeter3D at={meter.at} display={meter.display} />
          {meter.red ? <Probe3D p={meter.red} color="red" jack={meter.jacks.red} /> : null}
          {meter.black ? <Probe3D p={meter.black} color="black" jack={meter.jacks.black} /> : null}
        </>
      ) : null}
      {draftView ? (
        <>
          <PinRing p={draftView.a} color="#2563eb" r={0.62} />
          <DraftWire a={draftView.a} b={draftView.b} bends={draftView.bends} color={draftView.color} style={draftView.style} />
        </>
      ) : null}
    </>
  );
}

const toolBtn = (on) =>
  `flex h-8 items-center gap-1.5 rounded-lg px-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? "bg-slate-900 font-medium text-surface" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`;

/* ───────────── the view ───────────── */

const Scene3D = forwardRef(function Scene3D(
  { circuit, netlist, selection, onSelectionChange, onCommit, onAddPart, onNotice, issuesByPart, highlightPins, onRotate, onDelete, onDuplicate, wirePrefs, sim = null, onPress = null, readOnly = false, insets = NO_INSETS },
  ref
) {
  const wrapRef = useRef(null);
  const insetsRef = useRef(insets);
  insetsRef.current = insets;
  const room = useTheme().dark ? ROOM.dark : ROOM.light;
  const apiRef = useRef({});
  const overlayRef = useRef(new Map());
  const boxesRef = useRef(new Map());
  const [boxes, setBoxes] = useState(() => new Map());
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState(null); // { ids:Set, dx, dy, circuit }
  const [draft, setDraft] = useState(null); // { from, points:[px], cursor:{x,y,z} }
  const [bend, setBend] = useState(null); // { wireId, index, point:{x,y} px }
  const [hoverPin, setHoverPin] = useState(null); // { ref, sx, sy }
  const [hoverPart, setHoverPart] = useState(null);
  const [menu, setMenu] = useState(null);
  const [marquee, setMarquee] = useState(null); // screen { x0,y0,x1,y1 }
  const [spaceDown, setSpaceDown] = useState(false);
  const [viewMode, setViewMode] = useState("angled");
  const [prefs, setPrefs] = useState(loadPrefs);
  const [lowEnd] = useState(lowEndDevice);
  const partCount = circuit.components.length;
  const [bigScene, setBigScene] = useState(() => partCount > BIG_SCENE.fastAbove);
  useEffect(() => {
    setBigScene((big) => (big ? partCount >= BIG_SCENE.highBelow : partCount > BIG_SCENE.fastAbove));
  }, [partCount]);
  const high = prefs.quality === "high" || (prefs.quality === "auto" && !lowEnd && !bigScene);
  const [tool, setTool] = useState("build"); // "build" | "meter"
  const [probes, setProbes] = useState({ red: null, black: null });
  // Volts need Simulate's estimate; without it the meter only does resistance / continuity.
  const [meterPick, setMeterPick] = useState(null);
  const meterMode = sim ? meterPick || "volt" : "ohm";
  const [replug, setReplug] = useState(null); // { wireId, end, pin, cursor }
  const [hoverWire, setHoverWire] = useState(null);
  const [viewMenu, setViewMenu] = useState(false);
  const cubeRef = useRef(null);
  const gesture = useRef(null);
  const tap = useRef(null);
  const rightDown = useRef(null);
  const orbiting = useRef(false);
  const fitted = useRef(false);
  const tmp = useMemo(() => ({ ray: new THREE.Raycaster(), v: new THREE.Vector3(), v2: new THREE.Vector3(), n: new THREE.Vector2(), plane: new THREE.Plane() }), []);

  const shown = drag?.circuit || circuit;
  const model = useMemo(() => buildModel(shown, drag?.ids), [shown, drag]);
  const selectedParts = useMemo(() => new Set(selection.parts), [selection.parts]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* ignore */
    }
  }, [prefs]);

  const bounds = useMemo(() => {
    const b = contentBounds(circuit);
    if (!b) return { center: new THREE.Vector3(0, 0, 0), radius: 40 };
    const center = new THREE.Vector3((b.x0 + b.x1) / 2 / P, 0, (b.y0 + b.y1) / 2 / P);
    return { center, radius: Math.max(12, Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 / P) };
  }, [circuit]);

  const onMeasure = useCallback((id, box) => {
    boxesRef.current.set(id, box);
    setBoxes((prev) => {
      const old = prev.get(id);
      if (old && old.equals(box)) return prev;
      const next = new Map(prev);
      next.set(id, box);
      return next;
    });
  }, []);

  /* ── wires (with live bend / drag previews) ── */
  const wires = useMemo(() => {
    const out = [];
    for (const k of shown.connections) {
      if (k.kind !== "wire") continue;
      let a = model.pos.get(k.from);
      let b = model.pos.get(k.to);
      if (replug?.wireId === k.id) {
        // The end being re-plugged follows the pointer (or sits in the pin it will go into).
        const to = (replug.pin && model.pos.get(replug.pin)) || replug.cursor;
        if (to && replug.end === "from") a = to;
        if (to && replug.end === "to") b = to;
      }
      if (!a || !b) continue;
      const look = shown.layout.wires[k.id] || { color: "green", points: [] };
      let pts = look.points;
      if (bend?.wireId === k.id) pts = pts.map((p, i) => (i === bend.index ? bend.point : p));
      out.push({ id: k.id, from: k.from, to: k.to, a, b, color: look.color, style: look.style === "flat" ? "flat" : "jumper", bends: pts.map((p) => ({ x: p.x / P, z: p.y / P })) });
    }
    return out;
  }, [shown, model, bend, replug]);

  const netHighlight = useMemo(() => {
    const set = new Set(highlightPins || []);
    for (const ref of [hoverPin?.ref, tool === "meter" ? probes.red : null]) {
      const root = ref && netlist ? netlist.netOf(ref) : null;
      if (root) for (const r of netlist.members(root)) set.add(r);
    }
    return set;
  }, [hoverPin, netlist, highlightPins, tool, probes.red]);

  // While a wire is being drawn: the pins it most likely belongs in.
  const suggested = useMemo(() => (draft && netlist ? suggestPins(circuit, netlist, draft.from) : []), [draft?.from, circuit, netlist]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── multimeter ── */
  const meterAt = useMemo(() => {
    const b = contentBounds(circuit);
    return b ? { x: b.x1 / P + METER.w / 2 + 8, z: (b.y0 + b.y1) / 2 / P } : { x: 45, z: 0 };
  }, [circuit]);
  const reading = useMemo(
    () => (tool === "meter" && meterMode === "ohm" && probes.red && probes.black && netlist ? measure(circuit, netlist, probes.red, probes.black) : null),
    [tool, meterMode, probes, netlist, circuit]
  );
  const voltReading = useMemo(() => (tool === "meter" && meterMode === "volt" && probes.red && probes.black && sim ? sim.between(probes.red, probes.black) : null), [tool, meterMode, probes, sim]);
  const meterView = useMemo(() => {
    if (tool !== "meter") return null;
    let display = { value: "OL", unit: "Ω", beep: false, mode: "ohm" };
    if (meterMode === "volt") {
      const v = voltReading?.volts;
      display = { value: v === null || v === undefined ? (voltReading?.reason === "separate-circuits" ? "----" : "0.00") : v.toFixed(Math.abs(v) >= 10 ? 1 : 2), unit: "V", beep: false, mode: "volt" };
    } else if (reading?.kind === "short") display = { value: "0.0", unit: "Ω", beep: true, mode: "ohm" };
    else if (reading?.kind === "resistance") {
      const [value, unit] = formatOhms(reading.ohms).split(" ");
      display = { value, unit, beep: false, mode: "ohm" };
    }
    return {
      at: meterAt,
      display,
      red: probes.red ? model.pos.get(probes.red) || null : null,
      black: probes.black ? model.pos.get(probes.black) || null : null,
      jacks: { red: jackPosition(meterAt, "red"), black: jackPosition(meterAt, "black") }
    };
  }, [tool, reading, voltReading, meterMode, meterAt, probes, model]);

  // Beep once each time the probes land on two pins that are connected.
  const lastBeep = useRef("");
  useEffect(() => {
    const key = reading?.kind === "short" ? `${probes.red}|${probes.black}` : "";
    if (key && key !== lastBeep.current) beep();
    lastBeep.current = key;
  }, [reading, probes]);

  // Probes come off pins that no longer exist (undo, delete).
  useEffect(() => {
    const keep = (r) => (r && model.pos.has(r) ? r : null);
    if (keep(probes.red) !== probes.red || keep(probes.black) !== probes.black) {
      const red = keep(probes.red) || keep(probes.black);
      setProbes({ red, black: red === keep(probes.black) ? null : keep(probes.black) });
    }
  }, [model, probes]);

  const chooseTool = useCallback((next) => {
    setTool(next);
    setDraft(null);
    setProbes({ red: null, black: null });
    setMenu(null);
  }, []);

  const draftView = useMemo(() => {
    if (!draft) return null;
    const a = model.pos.get(draft.from);
    if (!a) return null;
    let b = hoverPin && hoverPin.ref !== draft.from ? model.pos.get(hoverPin.ref) : null;
    if (!b) b = draft.cursor ? { x: Math.round(draft.cursor.x), y: draft.cursor.y, z: Math.round(draft.cursor.z) } : a;
    const color = wirePrefs?.color && wirePrefs.color !== "auto" ? WIRE_HEX[wirePrefs.color] : null;
    return { a, b, bends: draft.points.map((p) => ({ x: p.x / P, z: p.y / P })), color, style: wirePrefs?.style === "flat" ? "flat" : "jumper" };
  }, [draft, hoverPin, model, wirePrefs]);

  // While a part is dragged, the holes its legs will go into (green = it will plug in there).
  const landing = useMemo(() => {
    if (!drag?.circuit) return [];
    const out = [];
    for (const k of drag.circuit.connections) {
      if (k.kind !== "mount") continue;
      const aMoving = drag.ids.has(parsePinRef(k.from)?.inst);
      const bMoving = drag.ids.has(parsePinRef(k.to)?.inst);
      if (aMoving === bMoving) continue; // a breadboard carrying its own parts: nothing new lands
      const p = model.pos.get(aMoving ? k.to : k.from);
      if (p?.hole) out.push(p);
    }
    return out;
  }, [drag, model]);

  /* ── camera helpers ── */
  /** Glide the camera to look at `target` from `position` (or jump there with dur 0). */
  const moveCamera = useCallback((target, position, dur = 450) => {
    const api = apiRef.current;
    if (!api.camera || !api.controls) return;
    if (!dur || reducedMotion()) {
      api.anim = null;
      api.controls.target.copy(target);
      api.camera.position.copy(position);
      api.controls.update();
      api.invalidate();
      return;
    }
    api.anim = {
      t0: performance.now(),
      dur,
      fromTarget: api.controls.target.clone(),
      toTarget: target.clone(),
      fromOff: api.camera.position.clone().sub(api.controls.target),
      toOff: position.clone().sub(target)
    };
    api.invalidate();
  }, []);

  /** Where the camera is heading (the end of a glide in progress, else where it is). */
  const aim = () => {
    const api = apiRef.current;
    if (api.anim) return { target: api.anim.toTarget.clone(), off: api.anim.toOff.clone() };
    return { target: api.controls.target.clone(), off: api.camera.position.clone().sub(api.controls.target) };
  };

  /** Aim at a footprint {x0,z0,x1,z1,h} (units) so it fills the view from direction `dir`. */
  const frame = useCallback((fp, dir, opts = {}) => {
    const api = apiRef.current;
    const el = wrapRef.current;
    if (!api.camera || !api.controls || !el) return false;
    const cam = api.camera;
    const d = (dir || aim().off.normalize()).clone();
    if (d.y < 0.25) d.y = 0.25;
    d.normalize();
    const W = Math.max(4, fp.x1 - fp.x0);
    const D = Math.max(4, fp.z1 - fp.z0);
    const az = Math.atan2(d.x, d.z);
    const elev = Math.asin(clamp(d.y, -1, 1));
    const across = Math.abs(W * Math.cos(az)) + Math.abs(D * Math.sin(az));
    const deep = Math.abs(W * Math.sin(az)) + Math.abs(D * Math.cos(az));
    const tall = deep * Math.sin(elev) + (fp.h || 4) * Math.cos(elev);
    // Only the part of the canvas the panels leave free counts.
    const cover = insetsRef.current;
    const H = Math.max(1, el.clientHeight);
    const half = Math.tan((cam.fov * Math.PI) / 360);
    const freeH = Math.max(140, H - cover.top - cover.bottom);
    const freeW = Math.max(140, el.clientWidth - cover.left - cover.right);
    const dist = clamp(Math.max(across / 2 / ((half * freeW) / H), tall / 2 / ((half * freeH) / H)) * 1.12 + (deep / 2) * Math.cos(elev) * 0.35, 12, 1100);
    const center = new THREE.Vector3((fp.x0 + fp.x1) / 2, (fp.h || 0) / 3, (fp.z0 + fp.z1) / 2);
    moveCamera(center, center.clone().addScaledVector(d, dist), opts.instant ? 0 : 450);
    return true;
  }, [moveCamera]); // eslint-disable-line react-hooks/exhaustive-deps

  const fitView = useCallback(
    (dir, opts) => {
      const b = contentBounds(circuit);
      if (!b) return frame({ x0: -30, z0: -20, x1: 30, z1: 20, h: 0 }, dir || VIEW_ANGLED, opts);
      return frame({ x0: b.x0 / P - 2, z0: b.y0 / P - 2, x1: b.x1 / P + 2, z1: b.y1 / P + 2, h: 6 }, dir, opts);
    },
    [circuit, frame]
  );

  const setPreset = useCallback(
    (mode) => {
      setViewMode(mode);
      moved.current = mode !== "angled";
      fitView(mode === "angled" ? VIEW_ANGLED : VIEWS[mode] || VIEW_ANGLED);
    },
    [fitView]
  );

  const zoomBy = useCallback(
    (f) => {
      const api = apiRef.current;
      if (!api.camera || !api.controls) return;
      const { target, off } = aim();
      const len = clamp(off.length() / f, api.controls.minDistance, api.controls.maxDistance);
      moveCamera(target, target.clone().addScaledVector(off.normalize(), len), 220);
    },
    [moveCamera] // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Turn the view around the target (radians), or slide it along the bench (fractions of the view). */
  const nudgeCamera = (dTheta, dPhi, panX = 0, panZ = 0) => {
    const api = apiRef.current;
    if (!api.camera || !api.controls) return;
    moved.current = true;
    api.anim = null;
    const cam = api.camera;
    const t = api.controls.target;
    if (panX || panZ) {
      const dist = cam.position.distanceTo(t);
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).setY(0).normalize();
      const fwd = new THREE.Vector3().subVectors(t, cam.position).setY(0);
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
      fwd.normalize();
      const move = right.multiplyScalar(panX * dist).add(fwd.multiplyScalar(panZ * dist));
      cam.position.add(move);
      t.add(move);
    } else {
      const off = cam.position.clone().sub(t);
      const sph = new THREE.Spherical().setFromVector3(off);
      sph.theta += dTheta;
      sph.phi = clamp(sph.phi + dPhi, 0.02, api.controls.maxPolarAngle);
      off.setFromSpherical(sph);
      cam.position.copy(t).add(off);
    }
    api.controls.update();
    api.invalidate();
  };

  /** Walk around the bench a quarter turn (snapped to the sides, so Front → Right → Back → Left). */
  const turnView = (dir) => {
    const api = apiRef.current;
    if (!api.camera || !api.controls) return;
    const { target, off } = aim();
    const sph = new THREE.Spherical().setFromVector3(off);
    const q = Math.PI / 2;
    sph.theta = Math.round(sph.theta / q) * q + dir * q;
    sph.phi = clamp(sph.phi, 0.05, api.controls.maxPolarAngle);
    moved.current = true;
    setViewMode(null);
    moveCamera(target, target.clone().add(new THREE.Vector3().setFromSpherical(sph)));
  };

  /** Frame the selected parts (or everything when nothing is selected). */
  const focusSelection = () => {
    const sel = selection.parts.map((id) => boxesRef.current.get(id)).filter(Boolean);
    if (!sel.length) return fitView();
    moved.current = true;
    const box = sel.reduce((acc, b) => acc.union(b), sel[0].clone());
    return frame({ x0: box.min.x - 3, z0: box.min.z - 3, x1: box.max.x + 3, z1: box.max.z + 3, h: box.max.y });
  };

  const savePicture = () => {
    const api = apiRef.current;
    if (!api.gl) return;
    try {
      api.gl.render(api.scene, api.camera);
      api.gl.domElement.toBlob((blob) => {
        if (!blob) {
          onNotice?.("Couldn't save the picture in this browser.", "warning");
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "circuit-3d.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }, "image/png");
    } catch {
      onNotice?.("Couldn't save the picture in this browser.", "warning");
    }
  };

  // Switching the multimeter on brings it into view next to the circuit; switching it off goes
  // back to where the camera was.
  const preMeterView = useRef(null);
  useEffect(() => {
    const api = apiRef.current;
    if (tool !== "meter") {
      const back = preMeterView.current;
      preMeterView.current = null;
      if (back && api.camera) moveCamera(back.target, back.target.clone().add(back.off));
      return;
    }
    if (!api.camera || !api.controls) return;
    preMeterView.current = aim();
    const b = contentBounds(circuit);
    const x0 = b ? b.x0 / P : meterAt.x - 40;
    const z0 = Math.min(b ? b.y0 / P : 0, meterAt.z - METER.d / 2);
    const z1 = Math.max(b ? b.y1 / P : 0, meterAt.z + METER.d / 2);
    // Extra room on the right and front so the reading card doesn't cover the meter.
    frame({ x0: x0 - 2, z0: z0 - 2, x1: meterAt.x + METER.w / 2 + 18, z1: z1 + 10, h: 6 });
  }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(
    ref,
    () => ({
      fitView: () => fitView(),
      zoomBy: (f) => {
        moved.current = true;
        zoomBy(f);
      },
      centerWorld: () => {
        const t = apiRef.current.controls?.target;
        return t ? { x: t.x * P, y: t.z * P } : { x: 0, y: 0 };
      },
      cancelDraft: () => {
        if (draft) {
          setDraft(null);
          return true;
        }
        if (tool === "meter") {
          chooseTool("build");
          return true;
        }
        return false;
      },
      zoomPercent: () => {
        const api = apiRef.current;
        if (!api.camera || !api.controls) return 100;
        return Math.round((160 / api.camera.position.distanceTo(api.controls.target)) * 100);
      }
    }),
    [fitView, zoomBy, draft, tool, chooseTool]
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Frame the circuit once the canvas exists and has room.
  useEffect(() => {
    if (!ready || !size.w || !size.h || fitted.current) return;
    fitted.current = fitView(VIEW_ANGLED, { instant: true });
  }, [ready, size, fitView]);

  // Until someone moves the view, keep the whole circuit framed as panels open and close.
  const moved = useRef(false);
  useEffect(() => {
    if (fitted.current && !moved.current && tool !== "meter") fitView(VIEW_ANGLED);
  }, [insets.left, insets.right, insets.top, insets.bottom, size]); // eslint-disable-line react-hooks/exhaustive-deps

  // Track orbiting so hover work pauses while the camera moves.
  useEffect(() => {
    const c = apiRef.current.controls;
    if (!ready || !c) return undefined;
    const start = () => {
      apiRef.current.anim = null; // the user took the camera: stop any glide
      orbiting.current = true;
      moved.current = true;
      markTip("view");
      setHoverPin(null);
      setHoverPart(null);
    };
    const end = () => {
      orbiting.current = false;
    };
    c.addEventListener("start", start);
    c.addEventListener("end", end);
    return () => {
      c.removeEventListener("start", start);
      c.removeEventListener("end", end);
    };
  }, [ready]);

  // Space held = pan with the left button.
  useEffect(() => {
    const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.(".monaco-editor"));
    const down = (e) => {
      if (e.code === "Space" && !typing(e.target)) {
        if (wrapRef.current?.matches(":hover")) e.preventDefault();
        setSpaceDown(true);
      }
      if (!typing(e.target)) handlers.current.key?.(e);
    };
    const up = (e) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // A wire being drawn is dropped if its start pin disappears (undo, delete).
  useEffect(() => {
    if (draft && !model.pos.has(draft.from)) setDraft(null);
  }, [draft, model]);

  /* ── picking ── */
  const local = (cx, cy) => {
    const r = wrapRef.current.getBoundingClientRect();
    return { sx: cx - r.left, sy: cy - r.top, w: r.width, h: r.height };
  };

  const castFrom = (cx, cy) => {
    const api = apiRef.current;
    const l = local(cx, cy);
    tmp.n.set((l.sx / l.w) * 2 - 1, -(l.sy / l.h) * 2 + 1);
    tmp.ray.far = Infinity;
    tmp.ray.setFromCamera(tmp.n, api.camera);
    return tmp.ray;
  };

  const partIdOf = (o) => {
    while (o) {
      if (o.userData?.partId) return o.userData.partId;
      o = o.parent;
    }
    return null;
  };

  /** First thing under the pointer: a bend handle, a wire or a part. */
  const pickObject = (cx, cy) => {
    const api = apiRef.current;
    if (!api.camera || !api.partsGroup) return null;
    const ray = castFrom(cx, cy);
    const hits = ray.intersectObjects([api.wiresGroup, api.partsGroup].filter(Boolean), true);
    // Handles (wire ends, bends) sit inside the wire's wide pick tube, so they win when hit at all.
    for (const h of hits) {
      const u = h.object.userData;
      if (u?.wireEnd) {
        const [wireId, end] = u.wireEnd.split(":");
        return { kind: "end", wireId, end, point: h.point };
      }
      if (u?.bend) {
        const [wireId, idx] = u.bend.split(":");
        return { kind: "bend", wireId, index: Number(idx), point: h.point };
      }
    }
    for (const h of hits) {
      let o = h.object;
      while (o) {
        if (o.userData?.bend) {
          const [wireId, idx] = o.userData.bend.split(":");
          return { kind: "bend", wireId, index: Number(idx), point: h.point };
        }
        if (o.userData?.wireEnd) {
          const [wireId, end] = o.userData.wireEnd.split(":");
          return { kind: "end", wireId, end, point: h.point };
        }
        if (o.userData?.wireId) return { kind: "wire", id: o.userData.wireId, point: h.point };
        if (o.userData?.partId) return { kind: "part", id: o.userData.partId, point: h.point };
        o = o.parent;
      }
    }
    return null;
  };

  /** Where the pointer meets the bench (top of whatever is under it, else the table). */
  const surfaceAt = (cx, cy) => {
    const api = apiRef.current;
    if (!api.camera) return null;
    const ray = castFrom(cx, cy);
    if (api.partsGroup) {
      const hit = ray.intersectObject(api.partsGroup, true)[0];
      if (hit) return hit.point.clone();
    }
    tmp.plane.set(new THREE.Vector3(0, 1, 0), 0);
    return ray.ray.intersectPlane(tmp.plane, new THREE.Vector3());
  };

  const planeAt = (cx, cy, y) => {
    const ray = castFrom(cx, cy);
    tmp.plane.set(new THREE.Vector3(0, 1, 0), -y);
    return ray.ray.intersectPlane(tmp.plane, new THREE.Vector3());
  };

  const occluded = (p) => {
    const api = apiRef.current;
    const origin = api.camera.position;
    const dir = tmp.v2.set(p.x, p.y, p.z).sub(origin);
    const dist = dir.length();
    dir.normalize();
    tmp.ray.set(origin, dir);
    tmp.ray.far = dist;
    const hits = tmp.ray.intersectObject(api.partsGroup, true);
    tmp.ray.far = Infinity;
    for (const h of hits) {
      if (h.distance > dist - 0.35) break;
      const id = partIdOf(h.object);
      if (id && id !== p.inst) return true;
    }
    return false;
  };

  /** Nearest visible pin to the pointer, within about half a pitch on screen. */
  const pickPin = (cx, cy, except = null) => {
    const api = apiRef.current;
    if (!api.camera || !api.controls || !api.partsGroup) return null;
    const cam = api.camera;
    cam.updateMatrixWorld();
    const l = local(cx, cy);
    const t = api.controls.target;
    tmp.v.copy(t).project(cam);
    const ax = tmp.v.x;
    const ay = tmp.v.y;
    tmp.v.set(t.x + 1, t.y, t.z).project(cam);
    const pitchAtTarget = Math.hypot(((tmp.v.x - ax) * l.w) / 2, ((tmp.v.y - ay) * l.h) / 2);
    const dT = cam.position.distanceTo(t);
    const cands = [];
    for (const p of model.pins) {
      if (p.ref === except) continue;
      if (p.hole && model.occupied.has(p.ref)) continue;
      tmp.v.set(p.x, p.y, p.z).project(cam);
      if (tmp.v.z > 1 || tmp.v.z < -1) continue;
      const sx = ((tmp.v.x + 1) / 2) * l.w;
      const sy = ((1 - tmp.v.y) / 2) * l.h;
      const dx = sx - l.sx;
      const dy = sy - l.sy;
      if (Math.abs(dx) > 24 || Math.abs(dy) > 24) continue;
      const pitchPx = (pitchAtTarget * dT) / Math.max(1, cam.position.distanceTo(tmp.v2.set(p.x, p.y, p.z)));
      const reach = clamp(pitchPx * 0.45, 5, 16);
      const d = Math.hypot(dx, dy);
      if (d <= reach) cands.push({ p, d: d - (p.hole ? 0 : 2) });
    }
    cands.sort((a, b) => a.d - b.d);
    for (const c of cands.slice(0, 5)) if (!occluded(c.p)) return c.p.ref;
    return null;
  };

  /* ── edits ── */
  const finishWire = (from, to, points) => {
    const color = wirePrefs?.color && wirePrefs.color !== "auto" ? wirePrefs.color : autoColor(circuit, from, to);
    const res = addWire(circuit, from, to, { color, style: wirePrefs?.style, points });
    setDraft(null);
    if (!res.id) {
      onNotice?.(res.error, "warning");
      return;
    }
    onCommit(res.circuit, "Add wire");
    onSelectionChange({ parts: [], wire: res.id });
  };

  const focusPart = (id) => {
    const box = boxesRef.current.get(id);
    if (!box) return;
    moved.current = true;
    frame({ x0: box.min.x - 3, z0: box.min.z - 3, x1: box.max.x + 3, z1: box.max.z + 3, h: box.max.y });
  };

  /* ── pointer (capture phase, ahead of the camera controls) ── */
  const handlers = useRef({});

  /**
   * Bench keys: M multimeter, F frame the selection, arrows turn the view when nothing is selected
   * (Shift + arrows slide it). With parts selected the workspace's arrows nudge them instead.
   */
  handlers.current.key = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("[role=dialog]")) return;
    const k = e.key;
    if (k === "m" || k === "M") {
      chooseTool(tool === "meter" ? "build" : "meter");
      return;
    }
    if (k === "f" || k === "F") {
      focusSelection();
      return;
    }
    if (!k.startsWith("Arrow") || selection.parts.length) return;
    const el = wrapRef.current;
    if (!el || !(el.matches(":hover") || el.contains(document.activeElement))) return;
    e.preventDefault();
    const turn = Math.PI / 30;
    const step = 0.04;
    if (e.shiftKey) {
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[k];
      if (d) nudgeCamera(0, 0, d[0], d[1]);
    } else {
      const d = { ArrowLeft: [-turn, 0], ArrowRight: [turn, 0], ArrowUp: [0, -turn], ArrowDown: [0, turn] }[k];
      if (d) nudgeCamera(d[0], d[1]);
    }
  };
  handlers.current.down = (e) => {
    if (menu) setMenu(null);
    if (!apiRef.current.camera) return;
    if (e.button === 2) {
      rightDown.current = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0 || spaceDown) return;
    wrapRef.current?.focus({ preventScroll: true });
    const stop = () => {
      e.stopPropagation();
      e.preventDefault();
      wrapRef.current.setPointerCapture?.(e.pointerId);
    };

    if (tool === "meter") {
      // Multimeter: a click on a pin places a probe; anywhere else turns the view as usual.
      const pin = pickPin(e.clientX, e.clientY);
      if (!pin) return;
      e.stopPropagation();
      e.preventDefault();
      setProbes((p) => (!p.red || p.black ? { red: pin, black: null } : pin === p.red ? p : { red: p.red, black: pin }));
      return;
    }

    if (draft) {
      const pin = pickPin(e.clientX, e.clientY, draft.from);
      if (pin) {
        e.stopPropagation();
        e.preventDefault();
        finishWire(draft.from, pin, draft.points);
        return;
      }
      tap.current = { x: e.clientX, y: e.clientY, kind: "bend" };
      return;
    }
    if (readOnly) {
      tap.current = { x: e.clientX, y: e.clientY, kind: "empty" };
      return;
    }

    const obj = pickObject(e.clientX, e.clientY);
    if (obj?.kind === "bend") {
      const w = wires.find((x) => x.id === obj.wireId);
      const H = w ? wireCurve(w.a, w.b, w.bends, w.style).H : obj.point.y;
      stop();
      gesture.current = { kind: "bend", wireId: obj.wireId, index: obj.index, H };
      return;
    }
    if (obj?.kind === "end") {
      // Pull a wire's plug out and put it in another pin.
      const k = circuit.connections.find((c) => c.id === obj.wireId);
      if (k) {
        stop();
        gesture.current = { kind: "replug", wireId: k.id, end: obj.end, fixed: obj.end === "from" ? k.to : k.from, pin: null };
        setReplug({ wireId: k.id, end: obj.end, pin: null, cursor: null });
        wrapRef.current.style.cursor = "grabbing";
        return;
      }
    }
    const pin = pickPin(e.clientX, e.clientY);
    if (pin) {
      stop();
      setDraft({ from: pin, points: [], cursor: null });
      gesture.current = { kind: "wire", sx: e.clientX, sy: e.clientY };
      return;
    }
    if (obj?.kind === "part") {
      stop();
      const id = obj.id;
      // While simulating, holding the mouse on a push-button presses it (no drag).
      if (onPress && !e.shiftKey && circuit.components.find((c) => c.id === id)?.type === "push-button") {
        onPress(id, true);
        gesture.current = { kind: "press", id };
        return;
      }
      if (e.shiftKey) {
        const next = selectedParts.has(id) ? selection.parts.filter((x) => x !== id) : [...selection.parts, id];
        onSelectionChange({ parts: next, wire: null });
        return;
      }
      const ids = selectedParts.has(id) ? selection.parts : [id];
      if (!selectedParts.has(id)) onSelectionChange({ parts: ids, wire: null });
      gesture.current = { kind: "move", y: obj.point.y, start: obj.point.clone(), sel: ids, ids: movingSet(circuit, ids), moved: false, sx: e.clientX, sy: e.clientY, dx: 0, dy: 0 };
      return;
    }
    if (obj?.kind === "wire") {
      stop();
      onSelectionChange({ parts: [], wire: obj.id });
      return;
    }
    if (e.shiftKey) {
      stop();
      const l = local(e.clientX, e.clientY);
      gesture.current = { kind: "marquee" };
      setMarquee({ x0: l.sx, y0: l.sy, x1: l.sx, y1: l.sy });
      return;
    }
    tap.current = { x: e.clientX, y: e.clientY, kind: "empty" };
  };

  handlers.current.move = (e) => {
    const g = gesture.current;
    if (g?.kind === "move") {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 3) return;
      g.moved = true;
      const pt = planeAt(e.clientX, e.clientY, g.y);
      if (!pt) return;
      const dx = snap((pt.x - g.start.x) * P);
      const dy = snap((pt.z - g.start.z) * P);
      if (dx !== g.dx || dy !== g.dy || !drag) {
        g.dx = dx;
        g.dy = dy;
        g.preview = dx || dy ? moveComponents(circuit, g.sel, dx, dy) : null;
        setDrag({ ids: g.ids, dx, dy, circuit: g.preview || circuit });
      }
      return;
    }
    if (g?.kind === "bend") {
      const pt = planeAt(e.clientX, e.clientY, g.H);
      if (!pt) return;
      const point = { x: snap(pt.x * P), y: snap(pt.z * P) };
      setBend((b) => (b && b.point.x === point.x && b.point.y === point.y ? b : { wireId: g.wireId, index: g.index, point }));
      return;
    }
    if (g?.kind === "marquee") {
      const l = local(e.clientX, e.clientY);
      setMarquee((m) => (m ? { ...m, x1: l.sx, y1: l.sy } : m));
      return;
    }
    if (g?.kind === "replug") {
      const pin = pickPin(e.clientX, e.clientY, g.fixed);
      const pt = pin ? null : surfaceAt(e.clientX, e.clientY);
      g.pin = pin;
      setReplug((r) => (r ? { ...r, pin, cursor: pt ? { x: pt.x, y: pt.y + 0.05, z: pt.z } : r.cursor } : r));
      const l = local(e.clientX, e.clientY);
      setHoverPin((h) => (pin ? (h?.ref === pin ? h : { ref: pin, sx: l.sx, sy: l.sy }) : null));
      return;
    }
    if (orbiting.current || (e.buttons && g?.kind !== "wire")) return;
    if (!apiRef.current.camera) return;

    const pin = pickPin(e.clientX, e.clientY);
    if (draft) {
      const a = model.pos.get(draft.from);
      const pt = surfaceAt(e.clientX, e.clientY);
      if (a && pt) setDraft((d) => (d ? { ...d, cursor: { x: pt.x, y: pt.y + 0.05, z: pt.z } } : d));
    }
    if (pin !== hoverPin?.ref) {
      const l = local(e.clientX, e.clientY);
      setHoverPin(pin ? { ref: pin, sx: l.sx, sy: l.sy } : null);
    }
    if (!pin && !draft && tool !== "meter") {
      const obj = pickObject(e.clientX, e.clientY);
      const id = obj?.kind === "part" ? obj.id : null;
      if (id !== hoverPart) setHoverPart(id);
      const wid = obj?.kind === "wire" ? obj.id : null;
      if (wid !== hoverWire) setHoverWire(wid);
      wrapRef.current.style.cursor = obj ? (obj.kind === "part" || obj.kind === "end" ? "grab" : "pointer") : "";
    } else {
      if (hoverPart) setHoverPart(null);
      if (hoverWire) setHoverWire(null);
      wrapRef.current.style.cursor = pin ? "crosshair" : "";
    }
  };

  handlers.current.up = (e) => {
    const g = gesture.current;
    gesture.current = null;
    if (wrapRef.current?.hasPointerCapture?.(e.pointerId)) wrapRef.current.releasePointerCapture(e.pointerId);
    const t = tap.current;
    tap.current = null;
    if (t && e.button === 0 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 5) {
      if (t.kind === "bend" && draft) {
        const pt = surfaceAt(e.clientX, e.clientY);
        if (pt) setDraft((d) => (d && d.points.length < 40 ? { ...d, points: [...d.points, { x: snap(pt.x * P), y: snap(pt.z * P) }] } : d));
      } else if (t.kind === "empty") {
        onSelectionChange({ parts: [], wire: null });
      }
    }
    if (!g) return;
    if (g.kind === "replug") {
      setReplug(null);
      setHoverPin(null);
      wrapRef.current.style.cursor = "";
      if (g.pin) {
        const res = reconnectWire(circuit, g.wireId, g.end, g.pin);
        if (res.ok) {
          onCommit(res.circuit, "Move wire end");
          onSelectionChange({ parts: [], wire: g.wireId });
        } else if (res.error) onNotice?.(res.error, "warning");
      }
      return;
    }
    if (g.kind === "press") {
      onPress?.(g.id, false);
      return;
    }
    if (g.kind === "move") {
      if (g.preview) onCommit(g.preview, "Move");
      setDrag(null);
      return;
    }
    if (g.kind === "bend") {
      if (bend) {
        const look = circuit.layout.wires[bend.wireId];
        const before = look?.points[bend.index];
        if (look && (!before || before.x !== bend.point.x || before.y !== bend.point.y)) {
          onCommit(updateWire(circuit, bend.wireId, { points: look.points.map((p, i) => (i === bend.index ? bend.point : p)) }), "Move wire bend");
        }
      }
      setBend(null);
      return;
    }
    if (g.kind === "marquee") {
      const m = marquee;
      setMarquee(null);
      if (!m) return;
      const x0 = Math.min(m.x0, m.x1);
      const x1 = Math.max(m.x0, m.x1);
      const y0 = Math.min(m.y0, m.y1);
      const y1 = Math.max(m.y0, m.y1);
      if (x1 - x0 < 3 && y1 - y0 < 3) return;
      const cam = apiRef.current.camera;
      const l = local(e.clientX, e.clientY);
      const inside = model.parts.filter(({ def, place, base }) => {
        const b = worldBox(def, place);
        const corners = [
          [b.x, b.y],
          [b.x + b.w, b.y],
          [b.x, b.y + b.h],
          [b.x + b.w, b.y + b.h]
        ];
        return corners.every(([x, y]) => {
          tmp.v.set(x / P, base, y / P).project(cam);
          const sx = ((tmp.v.x + 1) / 2) * l.w;
          const sy = ((1 - tmp.v.y) / 2) * l.h;
          return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1;
        });
      });
      const ids = inside.map((p) => p.comp.id);
      onSelectionChange({ parts: [...new Set([...selection.parts, ...ids])], wire: null });
      return;
    }
    if (g.kind === "wire" && draft) {
      const moved = Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 6;
      if (!moved) return; // a click: keep drawing (click the next pin, or empty space for a bend)
      const pin = pickPin(e.clientX, e.clientY, draft.from);
      if (pin) finishWire(draft.from, pin, draft.points);
    }
  };

  handlers.current.context = (e) => {
    e.preventDefault();
    const rd = rightDown.current;
    rightDown.current = null;
    if (readOnly || tool === "meter" || !apiRef.current.camera) return;
    if (rd && Math.hypot(e.clientX - rd.x, e.clientY - rd.y) > 5) return; // that was a pan
    const obj = pickObject(e.clientX, e.clientY);
    const l = local(e.clientX, e.clientY);
    if (obj?.kind === "part") {
      if (!selectedParts.has(obj.id)) onSelectionChange({ parts: [obj.id], wire: null });
      setMenu({ sx: l.sx, sy: l.sy, kind: "part", ids: selectedParts.has(obj.id) ? selection.parts : [obj.id] });
    } else if (obj?.kind === "wire" || obj?.kind === "bend" || obj?.kind === "end") {
      const id = obj.kind === "wire" ? obj.id : obj.wireId;
      onSelectionChange({ parts: [], wire: id });
      setMenu({ sx: l.sx, sy: l.sy, kind: "wire", id });
    } else setMenu(null);
  };

  /**
   * Wheel / trackpad. Two-finger swipe on a trackpad orbits (Shift + swipe pans), pinch zooms toward
   * the pointer, and a mouse wheel zooms toward the pointer.
   */
  const lastTrackpad = useRef(0);
  handlers.current.wheel = (e) => {
    const api = apiRef.current;
    if (!api.camera || !api.controls) return;
    e.preventDefault();
    e.stopPropagation();
    api.anim = null;
    moved.current = true;
    if (menu) setMenu(null);
    const cam = api.camera;
    const t = api.controls.target;
    const h = wrapRef.current.clientHeight || 600;
    const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? h : 1;
    const dx = e.deltaX * px;
    const dy = e.deltaY * px;
    const now = performance.now();
    // Chrome/Safari report wheelDeltaY = -3 × deltaY for trackpads; mouse wheels step in 120s.
    const looksTrackpad = e.wheelDeltaY !== undefined && e.wheelDeltaY !== 0 ? e.wheelDeltaY === -3 * e.deltaY : e.deltaMode === 0 && e.deltaX !== 0;
    const trackpad = !e.ctrlKey && (looksTrackpad || e.deltaX !== 0 || now - lastTrackpad.current < 250);
    if (trackpad) lastTrackpad.current = now;

    if (e.ctrlKey || !trackpad) {
      // Zoom toward the point under the pointer.
      const f = Math.exp(-clamp(dy, -120, 120) * (e.ctrlKey ? 0.012 : 0.0018));
      const dist = cam.position.distanceTo(t);
      const next = clamp(dist / f, api.controls.minDistance, api.controls.maxDistance);
      if (Math.abs(next - dist) < 1e-3) return;
      const k = next / dist;
      const aim = surfaceAt(e.clientX, e.clientY) || t.clone();
      cam.position.sub(aim).multiplyScalar(k).add(aim);
      t.sub(aim).multiplyScalar(k).add(aim);
    } else if (e.shiftKey) {
      // Pan along the bench.
      const dist = cam.position.distanceTo(t);
      const s = (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / h;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).setY(0).normalize();
      const fwd = new THREE.Vector3().subVectors(t, cam.position).setY(0);
      if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
      fwd.normalize();
      const mx = e.deltaY !== 0 && e.deltaX === 0 ? dy : dx; // some browsers turn Shift+scroll into sideways
      const my = e.deltaY !== 0 && e.deltaX === 0 ? 0 : dy;
      const move = right.multiplyScalar(mx * s).add(fwd.multiplyScalar(-my * s));
      cam.position.add(move);
      t.add(move);
    } else {
      // Orbit, as if dragging the bench with the fingers.
      const off = cam.position.clone().sub(t);
      const sph = new THREE.Spherical().setFromVector3(off);
      sph.theta += (dx * 2 * Math.PI) / h * 0.5;
      sph.phi = clamp(sph.phi + ((dy * 2 * Math.PI) / h) * 0.5, 0.02, api.controls.maxPolarAngle);
      off.setFromSpherical(sph);
      cam.position.copy(t).add(off);
      cam.lookAt(t);
    }
    api.controls.update();
    api.invalidate();
    setHoverPin(null);
  };

  handlers.current.dbl = (e) => {
    if (!apiRef.current.camera) return;
    const obj = pickObject(e.clientX, e.clientY);
    if (!obj) return;
    if (obj.kind === "part") {
      focusPart(obj.id);
      return;
    }
    if (readOnly || tool === "meter") return;
    if (obj.kind === "bend") {
      const look = circuit.layout.wires[obj.wireId];
      if (look) onCommit(updateWire(circuit, obj.wireId, { points: look.points.filter((_, i) => i !== obj.index) }), "Remove wire bend");
      return;
    }
    if (obj.kind === "wire") {
      const k = circuit.connections.find((c) => c.id === obj.id);
      const look = circuit.layout.wires[obj.id];
      const a = model.pos.get(k?.from);
      const b = model.pos.get(k?.to);
      if (!k || !look || !a || !b) return;
      const w = { x: obj.point.x * P, y: obj.point.z * P };
      const pts = [{ x: a.x * P, y: a.z * P }, ...look.points, { x: b.x * P, y: b.z * P }];
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const d = distToSegment(w, pts[i], pts[i + 1]);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      const points = [...look.points];
      points.splice(best, 0, { x: snap(w.x), y: snap(w.y) });
      onCommit(updateWire(circuit, obj.id, { points }), "Add wire bend");
      onSelectionChange({ parts: [], wire: obj.id });
    }
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    // Buttons and cards drawn over the bench handle their own clicks.
    const onUi = (e) => e.target?.closest?.("[data-bench-ui]");
    const down = (e) => !onUi(e) && handlers.current.down(e);
    const move = (e) => {
      if (onUi(e) && !gesture.current) {
        setHoverPin(null);
        return;
      }
      handlers.current.move(e);
    };
    const up = (e) => handlers.current.up(e);
    const ctx = (e) => (onUi(e) ? e.preventDefault() : handlers.current.context(e));
    const dbl = (e) => !onUi(e) && handlers.current.dbl(e);
    const wheel = (e) => {
      if (onUi(e)) return;
      markTip("view");
      handlers.current.wheel(e);
    };
    const leave = () => {
      if (!gesture.current) setHoverPin(null);
    };
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move, true);
    el.addEventListener("pointerup", up, true);
    el.addEventListener("pointercancel", up, true);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("contextmenu", ctx, true);
    el.addEventListener("dblclick", dbl, true);
    el.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => {
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move, true);
      el.removeEventListener("pointerup", up, true);
      el.removeEventListener("pointercancel", up, true);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("contextmenu", ctx, true);
      el.removeEventListener("dblclick", dbl, true);
      el.removeEventListener("wheel", wheel, { capture: true });
    };
  }, []);

  const onDragOver = (e) => {
    if (readOnly || !e.dataTransfer.types.includes(PART_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const onDrop = (e) => {
    const type = e.dataTransfer.getData(PART_MIME);
    if (!type || readOnly) return;
    e.preventDefault();
    const pt = surfaceAt(e.clientX, e.clientY);
    onAddPart(type, pt ? { x: pt.x * P, y: pt.z * P } : undefined);
  };

  /* ── HTML overlay: names and check badges ── */
  const overlayItems = useMemo(() => {
    const items = [];
    const named = new Set([...selection.parts, hoverPart].filter(Boolean));
    for (const c of circuit.components) {
      const def = getComponentDef(c.type);
      if (!def) continue;
      if ((prefs.names || named.has(c.id)) && !def.breadboard) items.push({ key: `l:${c.id}`, id: c.id, kind: "label", text: c.label ? `${c.label} (${c.id})` : c.id, selected: selectedParts.has(c.id) });
      const sev = issuesByPart?.get(c.id);
      if (sev === "error" || sev === "warning") items.push({ key: `b:${c.id}`, id: c.id, kind: "badge", sev });
    }
    if (suggested.length <= FEW_HINTS) {
      for (const ref of suggested) {
        const at = model.pos.get(ref);
        if (at) items.push({ key: `p:${ref}`, kind: "pin", at, text: getComponentDef(circuit.components.find((c) => c.id === parsePinRef(ref).inst)?.type)?.pinById.get(parsePinRef(ref).pin)?.label });
      }
    }
    return items;
  }, [circuit.components, selection.parts, selectedParts, hoverPart, issuesByPart, prefs.names, suggested, model]);

  useEffect(() => {
    // Entries register through refs; drop ones that left and redraw so new ones are placed.
    const keys = new Set(overlayItems.map((i) => i.key));
    for (const k of overlayRef.current.keys()) if (!keys.has(k)) overlayRef.current.delete(k);
    apiRef.current.invalidate?.();
  }, [overlayItems]);

  const hoverInfo = useMemo(() => (hoverPin ? describePin(circuit, netlist, hoverPin.ref) : null), [hoverPin, circuit, netlist]);

  const pinName = useCallback(
    (ref) => {
      const r = parsePinRef(ref);
      const comp = circuit.components.find((c) => c.id === r?.inst);
      const pin = getComponentDef(comp?.type)?.pinById.get(r.pin);
      if (!pin) return ref;
      return pin.role === "hole" ? `${comp.label || comp.id} · hole ${pin.id}` : `${comp.label || comp.id} · ${pin.label}`;
    },
    [circuit.components]
  );

  const meterText = useMemo(() => {
    if (tool !== "meter") return null;
    if (!probes.red) return { tone: "muted", text: "Click any pin or breadboard hole to touch it with the red probe." };
    if (!probes.black) return { tone: "muted", text: "Now click a second pin for the black probe. Pins already joined to the red probe are lit." };
    if (meterMode === "volt") {
      const v = voltReading?.volts;
      if (voltReading?.reason === "separate-circuits") return { tone: "muted", text: "The probes are on two circuits that share no ground, so there's no voltage between them to read." };
      if (v === null || v === undefined) return { tone: "muted", text: "No voltage here: nothing powers these pins (estimate)." };
      return { tone: "info", text: `About ${formatVolts(v)} from black to red — an estimate, not a measurement.${v < -0.05 ? " Negative: the red probe is at the lower voltage." : ""}` };
    }
    if (!reading || reading.kind === "invalid") return { tone: "muted", text: "Place both probes on pins." };
    if (reading.kind === "short") return { tone: "good", text: "Connected. These two pins are joined, so the meter beeps." };
    if (reading.kind === "resistance") {
      return { tone: "info", text: `Not joined directly: ${formatOhms(reading.ohms)} through ${reading.through.join(", ")}.` };
    }
    return { tone: "bad", text: "Not connected. The meter reads OL (open)." };
  }, [tool, probes, reading, meterMode, voltReading]);

  // Close the view menu on a click elsewhere.
  const viewMenuRef = useRef(null);
  useEffect(() => {
    if (!viewMenu) return undefined;
    const close = (e) => {
      if (!viewMenuRef.current?.contains(e.target)) setViewMenu(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [viewMenu]);

  const tips = useTips(TIPS_3D, { parts: circuit.components.length, wires: circuit.connections.filter((c) => c.kind === "wire").length });
  const status = tool === "meter"
    ? "Multimeter · click a pin for the red probe, then another for the black · drag to look around · M or Esc to go back to building"
    : draft
    ? `Click a pin to finish the wire${suggested.length ? ", the lit ones fit" : ""} · click the bench to add a bend · Esc cancels`
    : readOnly
      ? "View only · drag to look around"
      : selection.wire
        ? "Drag a blue end to plug the wire into another pin · double-click the wire to add a bend · Del removes it"
        : tips;

  return (
    <div ref={wrapRef} tabIndex={-1} style={{ background: room.wall }} className="relative h-full w-full touch-none select-none overflow-hidden outline-none" onDragOver={onDragOver} onDrop={onDrop} role="application" aria-label="3D circuit bench">
      <Canvas
        frameloop="demand"
        shadows={high ? "percentage" : false}
        dpr={high ? [1, 2] : 1}
        camera={{ fov: 32, near: 0.5, far: 5000, position: [0, 80, 90] }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        style={{ position: "absolute", inset: 0 }}
      >
        <Rig apiRef={apiRef} overlayRef={overlayRef} boxesRef={boxesRef} cubeRef={cubeRef} panMode={spaceDown} onReady={() => setReady(true)} insets={insets} room={room} />
        <Bench
          model={model}
          wires={wires}
          selectedParts={selectedParts}
          selectedWire={selection.wire}
          hot={netHighlight}
          hoverWire={hoverWire}
          movingWire={replug?.wireId || null}
          draftView={draftView}
          landing={landing}
          hoverPin={hoverPin?.ref || null}
          highlightPins={netHighlight}
          apiRef={apiRef}
          onMeasure={onMeasure}
          boxes={boxes}
          bounds={bounds}
          readOnly={readOnly}
          high={high}
          meter={meterView}
          sim={sim}
          room={room}
          suggested={suggested}
        />
      </Canvas>

      {/* Names and check badges, placed each frame by the Rig. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {overlayItems.map((it) => (
          <div
            key={it.key}
            ref={(el) => {
              if (el) overlayRef.current.set(it.key, { el, id: it.id, kind: it.kind, at: it.at });
            }}
            className="absolute left-0 top-0"
            style={{ visibility: "hidden" }}
          >
            {it.kind === "pin" ? (
              <span className="mb-2 block whitespace-nowrap rounded-md bg-trace px-1.5 py-0.5 text-[12px] font-semibold text-mask shadow" data-suggested-pin>{it.text}</span>
            ) : it.kind === "badge" ? (
              <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white ${it.sev === "error" ? "bg-rose-600" : "bg-amber-500"}`}>!</span>
            ) : (
              <span className={`mb-1 block whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[11px] ${it.selected ? "border-blue-200 bg-surface text-blue-700" : "border-slate-200 bg-surface text-slate-600"}`}>{it.text}</span>
            )}
          </div>
        ))}
      </div>

      <div className="pointer-events-none absolute z-10" style={insets}>
      {/* Tool and view options */}
      <div className="pointer-events-auto absolute left-0 top-0 flex items-start gap-1.5 text-[12.5px]" data-bench-ui>
        <div className={`flex p-1 ${benchCard}`} role="group" aria-label="Bench tool">
          {[
            ["build", readOnly ? "Look" : "Build", "hand", "Build: move parts and draw wires"],
            ["meter", "Multimeter", "meter", "Multimeter: check what's connected (M)"]
          ].map(([id, label, icon, title]) => (
            <button key={id} type="button" onClick={() => chooseTool(id)} aria-pressed={tool === id} title={title} className={toolBtn(tool === id)}>
              <LabIcon name={icon} className="h-3.5 w-3.5" />
              <span className="max-sm:sr-only">{label}</span>
            </button>
          ))}
        </div>
        <div className={`relative p-1 ${benchCard}`} ref={viewMenuRef}>
          <button type="button" onClick={() => setViewMenu((v) => !v)} aria-expanded={viewMenu} className={toolBtn(viewMenu)} title="View options">
            <LabIcon name="sliders" className="h-3.5 w-3.5" />
            <span className="max-sm:sr-only">View</span>
          </button>
          {viewMenu ? (
            <div className={`absolute left-0 top-full z-20 mt-1.5 w-60 p-3 text-[12.5px] text-slate-700 ${benchCard}`} role="group" aria-label="View options">
              <div className="mb-2 flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Camera">
                {[
                  ["angled", "Angled"],
                  ["top", "From above"]
                ].map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setPreset(id)} aria-pressed={viewMode === id} className={`flex-1 rounded-md py-1 ${viewMode === id ? "bg-surface font-medium text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                    {label}
                  </button>
                ))}
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 py-1">
                <span>Show all part names</span>
                <input type="checkbox" checked={prefs.names} onChange={(e) => setPrefs((p) => ({ ...p, names: e.target.checked }))} />
              </label>
              <div className="mt-1.5 font-medium text-slate-700">Quality</div>
              <div className="mt-1 flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Quality">
                {QUALITIES.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={prefs.quality === id}
                    onClick={() => setPrefs((p) => ({ ...p, quality: id }))}
                    className={`flex-1 rounded-md py-1 ${prefs.quality === id ? "bg-surface font-medium text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-[11.5px] text-slate-500">
                {prefs.quality === "auto" ? `Auto picked ${high ? "High" : "Fast"} for ${!lowEnd && bigScene ? "a circuit this size" : "this computer"}. ` : ""}Fast turns off shadows and sharpness so slower laptops and big circuits stay smooth.
              </p>
              <button
                type="button"
                onClick={() => {
                  setViewMenu(false);
                  savePicture();
                }}
                className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
              >
                <LabIcon name="camera" className="h-3.5 w-3.5" />
                Save picture (PNG)
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* View cube: turns with the camera; click a face to look from that side, arrows walk around. */}
      <div className="pointer-events-auto absolute right-[2px] top-[26px] z-10 flex items-center gap-[64px]" data-bench-ui>
        {[
          [-1, "Turn view left", "M15 6l-6 6 6 6"],
          [1, "Turn view right", "M9 6l6 6-6 6"]
        ].map(([d, label, path]) => (
          <button key={label} type="button" onClick={() => turnView(d)} title={label} aria-label={label} className="flex h-5 w-5 items-center justify-center rounded border border-slate-200 bg-surface text-slate-500 hover:border-slate-300 hover:text-slate-900">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d={path} />
            </svg>
          </button>
        ))}
      </div>
      <div className="pointer-events-auto absolute right-[28px] top-[10px] z-10 h-[52px] w-[52px]" style={{ perspective: 420 }} data-bench-ui role="group" aria-label="View from a side">
        <div ref={cubeRef} className="relative h-full w-full" style={{ transformStyle: "preserve-3d" }}>
          {[
            ["top", "Top", "rotateX(90deg)"],
            ["front", "Front", ""],
            ["right", "Right", "rotateY(90deg)"],
            ["left", "Left", "rotateY(-90deg)"],
            ["back", "Back", "rotateY(180deg)"]
          ].map(([id, label, rot]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPreset(id)}
              title={`Look from the ${label.toLowerCase()}`}
              aria-label={`Look from the ${label.toLowerCase()}`}
              className="absolute inset-0 flex items-center justify-center border border-slate-300 bg-surface text-[10px] font-semibold uppercase text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              style={{ transform: `${rot} translateZ(26px)`, backfaceVisibility: "hidden" }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Multimeter reading */}
      {tool === "meter" && meterText ? (
        <div className={`pointer-events-auto absolute bottom-0 right-0 z-10 w-72 p-3 text-[12px] text-slate-700 ${benchCard}`} data-bench-ui role="status" aria-label="Multimeter reading">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900">Multimeter</span>
            {sim ? (
              <span className="flex overflow-hidden rounded-md border border-slate-200 text-[11.5px]" role="group" aria-label="Meter mode">
                {[
                  ["volt", "V⎓"],
                  ["ohm", "Ω"]
                ].map(([id, text]) => (
                  <button key={id} type="button" aria-pressed={meterMode === id} onClick={() => setMeterPick(id)} className={`h-6 px-2 ${meterMode === id ? "bg-slate-900 font-semibold text-surface" : "bg-surface text-slate-600 hover:bg-slate-50"}`}>
                    {text}
                  </button>
                ))}
              </span>
            ) : (
              <span className="text-[11px] text-slate-500" title="Press Start to read estimated voltages.">
                Resistance and continuity · V⎓ after Start
              </span>
            )}
          </div>
          <div className="mt-1.5 flex items-baseline justify-end gap-1.5 rounded-md bg-[#b7c2ae] px-3 py-1.5 font-mono text-[#1d2420]">
            <span className="text-[22px] font-semibold leading-none" data-reading>
              {meterView?.display.value}
            </span>
            <span className="text-[13px] font-semibold">{meterView?.display.unit}</span>
          </div>
          <dl className="mt-2 space-y-0.5">
            {[
              ["red", "Red", "bg-red-600"],
              ["black", "Black", "bg-neutral-900"]
            ].map(([k, label, dot]) => (
              <div key={k} className="flex items-center gap-1.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
                <dt className="w-9 shrink-0 text-slate-500">{label}</dt>
                <dd className="truncate text-slate-800">{probes[k] ? pinName(probes[k]) : "not placed"}</dd>
              </div>
            ))}
          </dl>
          <p className={`mt-2 ${meterText.tone === "good" ? "text-emerald-700" : meterText.tone === "bad" ? "text-rose-700" : meterText.tone === "info" ? "text-slate-800" : "text-slate-500"}`}>{meterText.text}</p>
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
            <span className="text-[11px] text-slate-500">{meterMode === "volt" ? "Estimated, not measured." : "Counts wires and resistors only."}</span>
            <span className="flex gap-1">
              <button type="button" onClick={() => setProbes({ red: null, black: null })} disabled={!probes.red} className="rounded-md border border-slate-200 px-2 py-0.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40">
                Clear
              </button>
              <button type="button" onClick={() => chooseTool("build")} className="rounded-md border border-slate-200 px-2 py-0.5 text-slate-600 hover:bg-slate-50">
                Done
              </button>
            </span>
          </div>
        </div>
      ) : null}

        {status ? <p className={`absolute left-0 top-[48px] max-w-[min(100%,460px)] ${status === tips ? "max-sm:hidden" : "max-sm:top-[88px]"} rounded-lg bg-surface/90 px-2.5 py-1 text-[12px] leading-snug text-slate-600`} data-bench-status>{status}</p> : null}
      </div>

      {marquee ? (
        <div
          className="pointer-events-none absolute border border-blue-600 bg-blue-600/5"
          style={{ left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1), width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0) }}
        />
      ) : null}

      {hoverInfo && hoverPin && !gesture.current ? <PinCard info={hoverInfo} sx={hoverPin.sx} sy={hoverPin.sy} size={size} live={liveAt(sim, hoverPin.ref)} /> : null}

      {!circuit.components.length ? (
        <div className="pointer-events-none absolute flex items-center justify-center p-6" style={insets}>
          <p className="max-w-sm rounded-xl bg-surface/90 px-4 py-3 text-center text-[13px] leading-relaxed text-slate-600">
            Drag a board and parts onto the bench, press Ctrl K to find one by name, or ask the assistant to set up a circuit.
          </p>
        </div>
      ) : null}

      {menu ? (
        <CanvasMenu
          menu={menu}
          size={size}
          onClose={() => setMenu(null)}
          onRotate={onRotate}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          onWireColor={(id, color) => onCommit(updateWire(circuit, id, { color }), "Wire colour")}
        />
      ) : null}
    </div>
  );
});

export default Scene3D;
