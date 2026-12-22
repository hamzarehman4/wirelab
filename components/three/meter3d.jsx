"use client";

/**
 * A handheld multimeter on the bench (resistance / continuity, and DC volts from Simulate) and its two probes.
 * Units are pitch (0.1"); the meter is drawn a little smaller than a real one so it doesn't crowd
 * the circuit. The display is a canvas texture redrawn when the reading changes.
 */

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { M } from "./models";

export const METER = { w: 24, d: 40, h: 4.2 };
const FACE = { w: 20.4, d: 36.4 };
const PX = 26;
const DIAL = 23.4; // knob centre, from the top of the face
const JACKS = { red: { x: 5.2, z: 14.6 }, black: { x: -5.2, z: 14.6 } };

/** World position of a probe's jack on a meter standing at `at`. */
export function jackPosition(at, color) {
  const j = JACKS[color];
  return new THREE.Vector3(at.x + j.x, METER.h + 0.6, at.z + j.z);
}

function faceTexture(display) {
  const c = document.createElement("canvas");
  c.width = Math.round(FACE.w * PX);
  c.height = Math.round(FACE.d * PX);
  const g = c.getContext("2d");
  const W = c.width;
  const H = c.height;
  const u = (v) => v * PX;
  g.fillStyle = "#26292e";
  g.fillRect(0, 0, W, H);

  // Display window.
  const lx = u(1.6);
  const ly = u(1.8);
  const lw = W - u(3.2);
  const lh = u(10.4);
  g.fillStyle = "#121417";
  g.fillRect(lx - u(0.5), ly - u(0.5), lw + u(1), lh + u(1));
  g.fillStyle = "#b7c2ae";
  g.fillRect(lx, ly, lw, lh);
  g.fillStyle = "#1d2420";
  g.textBaseline = "alphabetic";
  g.textAlign = "right";
  g.font = `600 ${u(5.4)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  g.fillText(display.value, lx + lw - u(4.2), ly + u(7.4));
  g.font = `600 ${u(2.6)}px ui-sans-serif, system-ui, sans-serif`;
  g.fillText(display.unit, lx + lw - u(0.8), ly + u(7.4));
  g.textAlign = "left";
  g.font = `600 ${u(1.3)}px ui-sans-serif, system-ui, sans-serif`;
  g.fillText("AUTO", lx + u(0.8), ly + u(1.9));
  if (display.beep) g.fillText("•)))", lx + u(0.8), ly + u(9.6));

  // Dial labels around the knob (the knob itself is a 3D part). Ω / continuity, and V⎓ while
  // Simulate is on; the other ranges are printed dim: they're there for realism, not as options.
  const cx = W / 2;
  const cy = u(DIAL);
  const r = u(6.3);
  const marks = [
    ["OFF", -150],
    ["V⎓", -105],
    ["V~", -60],
    ["Ω •)))", 0],
    ["mA", 60],
    ["10A", 105],
    ["hFE", 150]
  ];
  g.textAlign = "center";
  g.textBaseline = "middle";
  for (const [t, deg] of marks) {
    const a = ((deg - 90) * Math.PI) / 180;
    const live = display.mode === "volt" ? t === "V⎓" : t.startsWith("Ω");
    g.fillStyle = live ? "#fde047" : "#5f6670";
    g.font = `600 ${u(live ? 1.5 : 1.25)}px ui-sans-serif, system-ui, sans-serif`;
    g.fillText(t, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }

  // Jack labels.
  g.font = `600 ${u(1.15)}px ui-sans-serif, system-ui, sans-serif`;
  g.fillStyle = "#e5e7eb";
  const jy = u(FACE.d / 2 + JACKS.red.z) - u(2.3);
  g.fillText("COM", cx + u(JACKS.black.x), jy);
  g.fillStyle = "#fca5a5";
  g.fillText("VΩmA", cx + u(JACKS.red.x), jy);
  g.fillStyle = "#9ca3af";
  g.fillText("10A", cx, jy);
  g.font = `700 ${u(1.4)}px ui-sans-serif, system-ui, sans-serif`;
  g.fillStyle = "#e5e7eb";
  g.fillText("DIGITAL MULTIMETER", cx, u(13.5));

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The meter, lying on the table with its face up. */
export function Multimeter3D({ at, display }) {
  const key = `${display.value}|${display.unit}|${display.beep ? 1 : 0}|${display.mode}`;
  const tex = useMemo(() => faceTexture(display), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const faceMat = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0 }), [tex]);
  useEffect(
    () => () => {
      faceMat.dispose();
      tex.dispose();
    },
    [tex, faceMat]
  );
  const rubber = M.std("#e8a317", 0.8);
  const shell = M.plastic("#2b2f35");
  const faceMats = useMemo(() => [shell, shell, faceMat, shell, shell, shell], [shell, faceMat]);
  return (
    <group position={[at.x, 0, at.z]}>
      {/* rubber holster */}
      <mesh position={[0, METER.h / 2, 0]} material={rubber} castShadow receiveShadow>
        <boxGeometry args={[METER.w, METER.h, METER.d]} />
      </mesh>
      {/* face panel */}
      <mesh position={[0, METER.h + 0.05, 0]} material={faceMats} receiveShadow>
        <boxGeometry args={[FACE.w, 0.2, FACE.d]} />
      </mesh>
      {/* rotary knob pointing at the range in use (Ω, or V⎓ at −105°) */}
      <group position={[0, METER.h + 0.15, -FACE.d / 2 + DIAL]} rotation={[0, display.mode === "volt" ? (105 * Math.PI) / 180 : 0, 0]}>
        <mesh position={[0, 0.7, 0]} material={M.plastic("#1b1d21")} castShadow>
          <cylinderGeometry args={[3.9, 4.1, 1.4, 40]} />
        </mesh>
        <mesh position={[0, 1.55, -1.5]} material={M.plastic("#e5e7eb")} castShadow>
          <boxGeometry args={[0.7, 0.35, 4.2]} />
        </mesh>
      </group>
      {/* jacks */}
      {[JACKS.black, JACKS.red, { x: 0, z: JACKS.red.z }].map((j, i) => (
        <group key={i} position={[j.x, METER.h + 0.15, j.z]}>
          <mesh position={[0, 0.25, 0]} material={M.plastic(i === 1 ? "#b91c1c" : "#111827")}>
            <cylinderGeometry args={[1.25, 1.3, 0.5, 24]} />
          </mesh>
          <mesh position={[0, 0.52, 0]} material={M.plastic("#050505")}>
            <cylinderGeometry args={[0.55, 0.55, 0.06, 16]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const PROBE = { tip: 2.4, body: 10, lean: 0.42 };

/** Where a probe touching `p` has its back end (the cable leaves from there). */
function probeAxis(p, toward) {
  const dir = new THREE.Vector3(toward.x - p.x, 0, toward.z - p.z);
  if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
  dir.normalize();
  const axis = new THREE.Vector3(dir.z, 0, -dir.x);
  const q = new THREE.Quaternion().setFromAxisAngle(axis, PROBE.lean);
  return { q, up: new THREE.Vector3(0, 1, 0).applyQuaternion(q), dir };
}

/** A test probe whose tip touches pin `p`, leaning toward the meter, with its lead to the jack. */
export function Probe3D({ p, color, jack }) {
  const body = color === "red" ? "#d32f2f" : "#202327";
  const { q, up, dir } = useMemo(() => probeAxis(p, jack), [p, jack]);
  const tipBase = useMemo(() => new THREE.Vector3(p.x, p.y - 0.25, p.z), [p]);
  const back = useMemo(() => tipBase.clone().addScaledVector(up, PROBE.tip + PROBE.body + 0.6), [tipBase, up]);
  const lead = useMemo(() => {
    // Arch over the bench (never through a breadboard or a board) and drop into the jack.
    const mid = back.clone().lerp(jack, 0.5);
    mid.y = Math.max(back.y, jack.y) * 0.85 + 1;
    const pts = [back, back.clone().addScaledVector(up, 1.6).addScaledVector(dir, 1.5), mid, jack.clone().add(new THREE.Vector3(0, 2.2, 0)), jack];
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "centripetal", 0.5), 64, 0.26, 8, false);
  }, [back, jack, up, dir]);
  useEffect(() => () => lead.dispose(), [lead]);
  return (
    <group>
      <group position={tipBase} quaternion={q}>
        <mesh position={[0, PROBE.tip / 2, 0]} material={M.metal()} castShadow>
          <cylinderGeometry args={[0.13, 0.04, PROBE.tip, 10]} />
        </mesh>
        <mesh position={[0, PROBE.tip + 0.2, 0]} material={M.plastic(body)} castShadow>
          <cylinderGeometry args={[0.85, 0.5, 0.4, 20]} />
        </mesh>
        <mesh position={[0, PROBE.tip + 0.4 + PROBE.body / 2, 0]} material={M.plastic(body)} castShadow>
          <cylinderGeometry args={[0.5, 0.42, PROBE.body, 20]} />
        </mesh>
      </group>
      <mesh geometry={lead} material={M.plastic(body)} castShadow />
    </group>
  );
}
