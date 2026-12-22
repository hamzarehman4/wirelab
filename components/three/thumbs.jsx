"use client";

/**
 * Library pictures rendered from the same 3D models as the bench. Drawn one at a time on a small
 * offscreen canvas, then the WebGL context is released. Results are cached for the browser session.
 */

import { useLayoutEffect, useRef } from "react";
import { createRoot, extend, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { defaultProperties } from "../../lib/components";
import { PartModel } from "./models";

// <Canvas> registers three's classes itself; a bare root (used here) must do it, e.g. when only the 2D view was opened.
extend(THREE);

const SIZE = 192;
const STORE_KEY = "electronic-lab-thumbs-v1";
const memory = new Map();

function loadStored() {
  if (memory.size) return;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(STORE_KEY) || "{}");
    for (const [k, v] of Object.entries(saved)) if (typeof v === "string" && v.startsWith("data:image/")) memory.set(k, v);
  } catch {
    /* ignore */
  }
}

function store() {
  try {
    window.sessionStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(memory)));
  } catch {
    /* storage full or blocked: keep them in memory only */
  }
}

export function cachedThumbs() {
  loadStored();
  return Object.fromEntries(memory);
}

const VIEW = new THREE.Vector3(0.55, 1.05, 1.25).normalize();

function Shot({ def, onDone }) {
  const ref = useRef(null);
  const { gl, scene, camera } = useThree();
  useLayoutEffect(() => {
    const g = ref.current;
    g.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(g);
    box.min.y = Math.max(box.min.y, 0);
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(1.5, box.getSize(new THREE.Vector3()).length() / 2);
    const fov = (camera.fov * Math.PI) / 180;
    camera.position.copy(center).addScaledVector(VIEW, (radius / Math.sin(fov / 2)) * 0.88);
    camera.near = 0.1;
    camera.far = radius * 20 + 100;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    gl.render(scene, camera);
    let url = gl.domElement.toDataURL("image/webp", 0.92);
    if (!url.startsWith("data:image/webp")) url = gl.domElement.toDataURL("image/png");
    onDone(url);
  }, [def, gl, scene, camera, onDone]);
  return (
    <group ref={ref}>
      <PartModel def={def} properties={defaultProperties(def)} mounted={false} />
    </group>
  );
}

function Lights() {
  const { gl, scene } = useThree();
  useLayoutEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.6;
    return () => {
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight args={["#ffffff", "#cbd5e1", 0.8]} />
      <directionalLight position={[-20, 40, 30]} intensity={1.6} />
    </>
  );
}

let running = null;

/**
 * Render pictures for the given part definitions that aren't cached yet.
 * `onThumb(type, url)` is called as each one is ready. Safe to call more than once.
 */
export function renderThumbs(defs, onThumb) {
  loadStored();
  const todo = defs.filter((d) => !memory.has(d.type));
  if (!todo.length) return Promise.resolve();
  if (running) return running.then(() => renderThumbs(defs, onThumb));
  running = (async () => {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const root = createRoot(canvas);
    try {
      await root.configure({
        size: { width: SIZE, height: SIZE, top: 0, left: 0 },
        dpr: 1,
        frameloop: "never",
        flat: false,
        gl: { antialias: true, alpha: true, preserveDrawingBuffer: true },
        camera: { fov: 30, position: [0, 40, 40] },
        events: undefined
      });
      for (const def of todo) {
        // Yield between parts so the page stays responsive.
        await new Promise((r) => (window.requestIdleCallback ? window.requestIdleCallback(r, { timeout: 200 }) : setTimeout(r, 16)));
        const url = await new Promise((resolve) => {
          root.render(
            <>
              <Lights />
              <Shot key={def.type} def={def} onDone={resolve} />
            </>
          );
        });
        memory.set(def.type, url);
        onThumb?.(def.type, url);
      }
      store();
    } finally {
      root.unmount();
      try {
        canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        /* ignore */
      }
      running = null;
    }
  })();
  return running;
}
