"use client";

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { PITCH, WIRE_COLORS } from "../lib/constants";
import { getComponentDef } from "../lib/components";
import { pinWorld, pivotOf, snap, worldBox } from "../lib/geometry";
import { addWire, contentBounds, moveComponents, movingSet, updateWire } from "../lib/ops";
import { describePin } from "../lib/pinInfo";
import { formatAmps, formatVolts, glowOf, poseOf } from "../lib/dc";
import { parsePinRef } from "../lib/schema";
import { suggestPins } from "../lib/suggestPins";
import PartArt from "./PartArt";
import { markTip, useTips } from "./useTips";

const TIPS_2D = [
  ["add", "Drag parts from the library"],
  ["wire", "Click a pin to start a wire"],
  ["view", "Scroll to move, Ctrl/⌘ + scroll to zoom"]
];

export const PART_MIME = "application/x-lab-part";
const P = PITCH;
const MIN_K = 0.2;
const MAX_K = 5;
const WIRE_HEX = Object.fromEntries(WIRE_COLORS.map((c) => [c.id, c.hex]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const keyOf = (x, y) => `${Math.round(x)},${Math.round(y)}`;

/** Wire colour from what it joins: ground black, supply red, signals cycle. */
export function autoColor(circuit, from, to) {
  const roleOf = (ref) => {
    const r = parsePinRef(ref);
    const c = circuit.components.find((x) => x.id === r?.inst);
    const pin = getComponentDef(c?.type)?.pinById.get(r?.pin);
    if (!pin) return "";
    if (pin.role === "hole") return /^(tn|bn)\d/.test(pin.id) ? "ground" : /^(tp|bp)\d/.test(pin.id) ? "power-out" : "hole";
    return pin.role;
  };
  const roles = [roleOf(from), roleOf(to)];
  if (roles.includes("ground")) return "black";
  if (roles.includes("power-out") || roles.includes("power-in")) return "red";
  const signal = ["green", "blue", "yellow", "orange", "purple"];
  return signal[circuit.connections.filter((k) => k.kind === "wire").length % signal.length];
}

export function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const PartNode = memo(function PartNode({ comp, def, place, dx, dy, dimmed, glow, pose, screen }) {
  const pv = pivotOf(def);
  return (
    <g
      data-part={comp.id}
      transform={`translate(${place.x + dx} ${place.y + dy}) rotate(${place.rotation || 0} ${pv.x * P} ${pv.y * P})`}
      opacity={dimmed ? 0.55 : 1}
      style={{ cursor: "move" }}
    >
      <PartArt def={def} properties={comp.properties} glow={glow} pose={pose} screen={screen} />
    </g>
  );
});

const NO_INSETS = { left: 0, right: 0, top: 0, bottom: 0 };

/**
 * The breadboard view. Edits are committed through `onCommit(nextCircuit, label)` so the editor can
 * keep undo history; while dragging, positions are only previewed. `insets` is what the floating
 * panels cover: the circuit is centred in the rest.
 */
const CircuitCanvas = forwardRef(function CircuitCanvas(
  { circuit, netlist, selection, onSelectionChange, onCommit, onAddPart, onNotice, issuesByPart, highlightPins, onRotate, onDelete, onDuplicate, wirePrefs, sim = null, onPress = null, readOnly = false, insets = NO_INSETS },
  ref
) {
  const insetsRef = useRef(insets);
  insetsRef.current = insets;
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [view, setView] = useState({ x: 40, y: 40, k: 1.4 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState(null); // { ids:Set, dx, dy }
  const [marquee, setMarquee] = useState(null); // { x0,y0,x1,y1 } world
  const [draft, setDraft] = useState(null); // { from, points[], cursor }
  const [bend, setBend] = useState(null); // { wireId, index, point }
  const [hoverPin, setHoverPin] = useState(null); // { ref, sx, sy }
  const [menu, setMenu] = useState(null); // { sx, sy, kind, id }
  const [spaceDown, setSpaceDown] = useState(false);
  const gesture = useRef(null);
  const fittedFor = useRef(null);

  const parts = useMemo(() => {
    const list = [];
    for (const comp of circuit.components) {
      const def = getComponentDef(comp.type);
      const place = circuit.layout.components[comp.id];
      if (def && place) list.push({ comp, def, place });
    }
    // Breadboards underneath everything else.
    return list.sort((a, b) => Number(Boolean(b.def.breadboard)) - Number(Boolean(a.def.breadboard)));
  }, [circuit]);

  /** Every pin's world position, and a grid lookup for hit-testing (part pins before holes). */
  const pins = useMemo(() => {
    const pos = new Map();
    const grid = new Map();
    for (const { comp, def, place } of parts) {
      for (const pin of def.pins) {
        const w = pinWorld(def, pin, place);
        const ref = `${comp.id}.${pin.id}`;
        pos.set(ref, w);
        const k = keyOf(w.x, w.y);
        const list = grid.get(k) || [];
        if (pin.role === "hole") list.push(ref);
        else list.unshift(ref);
        grid.set(k, list);
      }
    }
    return { pos, grid };
  }, [parts]);

  const connectedPins = useMemo(() => {
    const set = new Set();
    for (const k of circuit.connections) {
      set.add(k.from);
      set.add(k.to);
    }
    return set;
  }, [circuit.connections]);

  const selectedParts = useMemo(() => new Set(selection.parts), [selection.parts]);

  const pinPos = useCallback(
    (ref) => {
      const p = pins.pos.get(ref);
      if (!p) return null;
      if (drag && drag.ids.has(parsePinRef(ref)?.inst)) return { x: p.x + drag.dx, y: p.y + drag.dy };
      return p;
    },
    [pins, drag]
  );

  const toWorld = useCallback((clientX, clientY) => {
    const r = svgRef.current.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k };
  }, []);

  const pinAt = useCallback(
    (w) => {
      const gx = snap(w.x);
      const gy = snap(w.y);
      const reach = clamp(7 / viewRef.current.k, 2.6, 4.2);
      if (Math.hypot(w.x - gx, w.y - gy) > reach) return null;
      return pins.grid.get(keyOf(gx, gy))?.[0] || null;
    },
    [pins]
  );
  /** Every pin at the grid point under `w` (a part's leg and the hole it sits in share one). */
  const pinsAt = useCallback(
    (w) => {
      const gx = snap(w.x);
      const gy = snap(w.y);
      const reach = clamp(7 / viewRef.current.k, 2.6, 4.2);
      if (Math.hypot(w.x - gx, w.y - gy) > reach) return [];
      return pins.grid.get(keyOf(gx, gy)) || [];
    },
    [pins]
  );

  /* ── view ── */
  const zoomAt = useCallback((factor, sx, sy) => {
    setView((v) => {
      const k = clamp(v.k * factor, MIN_K, MAX_K);
      const f = k / v.k;
      return { k, x: sx - (sx - v.x) * f, y: sy - (sy - v.y) * f };
    });
  }, []);

  const fitView = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const cover = insetsRef.current;
    const W = Math.max(140, el.clientWidth - cover.left - cover.right);
    const H = Math.max(140, el.clientHeight - cover.top - cover.bottom);
    const cx = cover.left + W / 2;
    const cy = cover.top + H / 2;
    const b = contentBounds(circuit);
    if (!b || !el.clientWidth || !el.clientHeight) {
      setView({ x: cx, y: cy, k: 1.4 });
      return;
    }
    const pad = 48;
    const k = clamp(Math.min((W - pad * 2) / Math.max(b.x1 - b.x0, 1), (H - pad * 2) / Math.max(b.y1 - b.y0, 1)), MIN_K, 2.4);
    setView({ k, x: cx - ((b.x0 + b.x1) / 2) * k, y: cy - ((b.y0 + b.y1) / 2) * k });
  }, [circuit]);

  /** The middle of the part of the view no panel covers. */
  const middle = () => {
    const el = wrapRef.current;
    const c = insetsRef.current;
    return { x: (c.left + (el?.clientWidth || 0) - c.right) / 2, y: (c.top + (el?.clientHeight || 0) - c.bottom) / 2 };
  };

  useImperativeHandle(
    ref,
    () => ({
      fitView,
      zoomBy: (f) => {
        moved.current = true;
        const m = middle();
        zoomAt(f, m.x, m.y);
      },
      /** World point at the middle of what's on screen (where a clicked library part goes). */
      centerWorld: () => {
        const v = viewRef.current;
        const m = middle();
        return { x: (m.x - v.x) / v.k, y: (m.y - v.y) / v.k };
      },
      cancelDraft: () => {
        if (!draft) return false;
        setDraft(null);
        return true;
      },
      zoomPercent: () => Math.round(viewRef.current.k * 100)
    }),
    [fitView, zoomAt, draft]
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fit once when the editor first has room.
  useEffect(() => {
    if (!size.w || !size.h || fittedFor.current) return;
    fittedFor.current = true;
    fitView();
  }, [size, fitView]);

  // Until someone moves the view, keep the whole circuit framed as panels open and close.
  const moved = useRef(false);
  useEffect(() => {
    if (fittedFor.current && !moved.current) fitView();
  }, [insets.left, insets.right, insets.top, insets.bottom, size]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wheel: pan; Ctrl/⌘ + wheel or pinch: zoom. Needs a non-passive listener to stop page scroll.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      moved.current = true;
      markTip("view");
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-clamp(e.deltaY, -60, 60) * 0.008), e.clientX - r.left, e.clientY - r.top);
      } else {
        const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
        setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
      }
      setMenu(null);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // Space held = pan with the left button.
  useEffect(() => {
    const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.(".monaco-editor"));
    const down = (e) => {
      if (e.code === "Space" && !typing(e.target)) {
        if (wrapRef.current?.matches(":hover")) e.preventDefault();
        setSpaceDown(true);
      }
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
    if (draft && !pins.pos.has(draft.from)) setDraft(null);
  }, [draft, pins]);

  const finishWire = useCallback(
    (from, to, points) => {
      const color = wirePrefs?.color && wirePrefs.color !== "auto" ? wirePrefs.color : autoColor(circuit, from, to);
      const res = addWire(circuit, from, to, { color, style: wirePrefs?.style, points });
      setDraft(null);
      if (!res.id) {
        onNotice?.(res.error, "warning");
        return;
      }
      onCommit(res.circuit, "Add wire");
      onSelectionChange({ parts: [], wire: res.id });
    },
    [circuit, onCommit, onNotice, onSelectionChange, wirePrefs]
  );

  /* ── pointer ── */
  const onPointerDown = (e) => {
    setMenu(null);
    const w = toWorld(e.clientX, e.clientY);
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      e.preventDefault();
      moved.current = true;
      gesture.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      svgRef.current.setPointerCapture(e.pointerId);
      markTip("view");
      return;
    }
    if (e.button !== 0) return;
    wrapRef.current?.focus({ preventScroll: true });
    const target = e.target;

    if (draft) {
      const pin = pinAt(w);
      if (pin && pin !== draft.from) finishWire(draft.from, pin, draft.points);
      else if (!pin) setDraft((d) => (d && d.points.length < 40 ? { ...d, points: [...d.points, { x: snap(w.x), y: snap(w.y) }] } : d));
      return;
    }
    if (readOnly) return;

    const bendEl = target.closest?.("[data-bend]");
    if (bendEl) {
      const [wireId, idx] = bendEl.getAttribute("data-bend").split(":");
      gesture.current = { kind: "bend", wireId, index: Number(idx) };
      setBend({ wireId, index: Number(idx), point: { x: snap(w.x), y: snap(w.y) } });
      svgRef.current.setPointerCapture(e.pointerId);
      return;
    }

    const partEl = target.closest?.("[data-part]");
    const partId = partEl?.getAttribute("data-part");
    const here = pinsAt(w);
    // On a part, its own leg wins; a breadboard hole under the part's body belongs to the part (clicking selects it).
    const pin = (partId && here.find((r) => parsePinRef(r)?.inst === partId)) || here[0] || null;
    const overBody = Boolean(pin && partId && parsePinRef(pin)?.inst !== partId && getComponentDef(circuit.components.find((c) => c.id === parsePinRef(pin)?.inst)?.type)?.breadboard);
    if (pin && !overBody) {
      setDraft({ from: pin, points: [], cursor: w });
      gesture.current = { kind: "wire", sx: e.clientX, sy: e.clientY };
      svgRef.current.setPointerCapture(e.pointerId);
      return;
    }

    if (partEl) {
      const id = partEl.getAttribute("data-part");
      // While simulating, holding the mouse on a push-button presses it (no drag).
      if (onPress && !e.shiftKey && circuit.components.find((c) => c.id === id)?.type === "push-button") {
        onPress(id, true);
        gesture.current = { kind: "press", id };
        svgRef.current.setPointerCapture(e.pointerId);
        return;
      }
      if (e.shiftKey) {
        const next = selectedParts.has(id) ? selection.parts.filter((x) => x !== id) : [...selection.parts, id];
        onSelectionChange({ parts: next, wire: null });
        return;
      }
      const ids = selectedParts.has(id) ? selection.parts : [id];
      if (!selectedParts.has(id)) onSelectionChange({ parts: ids, wire: null });
      gesture.current = { kind: "move", start: w, sel: ids, ids: movingSet(circuit, ids), moved: false, sx: e.clientX, sy: e.clientY };
      svgRef.current.setPointerCapture(e.pointerId);
      return;
    }

    const wireEl = target.closest?.("[data-wire]");
    if (wireEl) {
      onSelectionChange({ parts: [], wire: wireEl.getAttribute("data-wire") });
      return;
    }

    if (!e.shiftKey) onSelectionChange({ parts: [], wire: null });
    gesture.current = { kind: "marquee", start: w, add: e.shiftKey };
    setMarquee({ x0: w.x, y0: w.y, x1: w.x, y1: w.y });
    svgRef.current.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const g = gesture.current;
    const w = toWorld(e.clientX, e.clientY);
    if (g?.kind === "pan") {
      setView((v) => ({ ...v, x: g.vx + (e.clientX - g.sx), y: g.vy + (e.clientY - g.sy) }));
      return;
    }
    if (g?.kind === "move") {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 3) return;
      g.moved = true;
      const dx = snap(w.x - g.start.x);
      const dy = snap(w.y - g.start.y);
      setDrag((d) => (d && d.dx === dx && d.dy === dy ? d : { ids: g.ids, dx, dy }));
      return;
    }
    if (g?.kind === "marquee") {
      setMarquee((m) => (m ? { ...m, x1: w.x, y1: w.y } : m));
      return;
    }
    if (g?.kind === "bend") {
      const point = { x: snap(w.x), y: snap(w.y) };
      setBend((b) => (b && (b.point.x !== point.x || b.point.y !== point.y) ? { ...b, point } : b));
      return;
    }
    if (draft) setDraft((d) => (d ? { ...d, cursor: w } : d));
    const pin = pinAt(w);
    if (pin !== hoverPin?.ref) {
      const r = svgRef.current.getBoundingClientRect();
      setHoverPin(pin ? { ref: pin, sx: e.clientX - r.left, sy: e.clientY - r.top } : null);
    }
  };

  const onPointerUp = (e) => {
    const g = gesture.current;
    gesture.current = null;
    if (svgRef.current?.hasPointerCapture?.(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
    if (!g) return;
    if (g.kind === "press") {
      onPress?.(g.id, false);
      return;
    }
    if (g.kind === "move") {
      if (drag && (drag.dx || drag.dy)) onCommit(moveComponents(circuit, g.sel, drag.dx, drag.dy), "Move");
      setDrag(null);
      return;
    }
    if (g.kind === "marquee" && marquee) {
      const x0 = Math.min(marquee.x0, marquee.x1);
      const x1 = Math.max(marquee.x0, marquee.x1);
      const y0 = Math.min(marquee.y0, marquee.y1);
      const y1 = Math.max(marquee.y0, marquee.y1);
      setMarquee(null);
      if (x1 - x0 < 2 && y1 - y0 < 2) return;
      const inside = parts.filter(({ def, place }) => {
        const b = worldBox(def, place);
        return b.x >= x0 && b.y >= y0 && b.x + b.w <= x1 && b.y + b.h <= y1;
      });
      const ids = inside.map((p) => p.comp.id);
      onSelectionChange({ parts: g.add ? [...new Set([...selection.parts, ...ids])] : ids, wire: null });
      return;
    }
    if (g.kind === "bend" && bend) {
      const look = circuit.layout.wires[bend.wireId];
      if (look) {
        const points = look.points.map((p, i) => (i === bend.index ? bend.point : p));
        const before = look.points[bend.index];
        if (!before || before.x !== bend.point.x || before.y !== bend.point.y) onCommit(updateWire(circuit, bend.wireId, { points }), "Move wire bend");
      }
      setBend(null);
      return;
    }
    if (g.kind === "wire" && draft) {
      const moved = Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 6;
      if (!moved) return; // click: keep drawing (click the next pin, or empty space for a bend)
      const pin = pinAt(toWorld(e.clientX, e.clientY));
      if (pin && pin !== draft.from) finishWire(draft.from, pin, draft.points);
    }
  };

  const onDoubleClick = (e) => {
    if (readOnly) return;
    const bendEl = e.target.closest?.("[data-bend]");
    if (bendEl) {
      const [wireId, idx] = bendEl.getAttribute("data-bend").split(":");
      const look = circuit.layout.wires[wireId];
      if (look) onCommit(updateWire(circuit, wireId, { points: look.points.filter((_, i) => i !== Number(idx)) }), "Remove wire bend");
      return;
    }
    const wireEl = e.target.closest?.("[data-wire]");
    if (!wireEl) return;
    const id = wireEl.getAttribute("data-wire");
    const k = circuit.connections.find((c) => c.id === id);
    const look = circuit.layout.wires[id];
    if (!k || !look) return;
    const w = toWorld(e.clientX, e.clientY);
    const pts = [pinPos(k.from), ...look.points, pinPos(k.to)];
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
    onCommit(updateWire(circuit, id, { points }), "Add wire bend");
    onSelectionChange({ parts: [], wire: id });
  };

  const onContextMenu = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const r = wrapRef.current.getBoundingClientRect();
    const partEl = e.target.closest?.("[data-part]");
    const wireEl = e.target.closest?.("[data-wire]");
    if (partEl) {
      const id = partEl.getAttribute("data-part");
      if (!selectedParts.has(id)) onSelectionChange({ parts: [id], wire: null });
      setMenu({ sx: e.clientX - r.left, sy: e.clientY - r.top, kind: "part", ids: selectedParts.has(id) ? selection.parts : [id] });
    } else if (wireEl) {
      const id = wireEl.getAttribute("data-wire");
      onSelectionChange({ parts: [], wire: id });
      setMenu({ sx: e.clientX - r.left, sy: e.clientY - r.top, kind: "wire", id });
    } else {
      setMenu(null);
    }
  };

  const onDragOver = (e) => {
    if (readOnly || !e.dataTransfer.types.includes(PART_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const onDrop = (e) => {
    const type = e.dataTransfer.getData(PART_MIME);
    if (!type || readOnly) return;
    e.preventDefault();
    onAddPart(type, toWorld(e.clientX, e.clientY));
  };

  /* ── what to draw ── */
  const netHighlight = useMemo(() => {
    const set = new Set(highlightPins || []);
    if (hoverPin && netlist) {
      const root = netlist.netOf(hoverPin.ref);
      if (root) for (const ref of netlist.members(root)) set.add(ref);
    }
    return set;
  }, [hoverPin, netlist, highlightPins]);

  const hoverInfo = useMemo(() => (hoverPin ? describePin(circuit, netlist, hoverPin.ref) : null), [hoverPin, circuit, netlist]);

  const suggested = useMemo(() => (draft && netlist ? suggestPins(circuit, netlist, draft.from) : []), [draft?.from, circuit, netlist]); // eslint-disable-line react-hooks/exhaustive-deps

  const wires = circuit.connections.filter((k) => k.kind === "wire");
  const k = view.k;
  const tips = useTips(TIPS_2D, { parts: circuit.components.length, wires: wires.length });
  const status = draft
    ? `Click a pin to finish the wire${suggested.length ? ", the ringed ones fit" : ""} · click empty space to add a bend · Esc cancels`
    : readOnly
      ? "View only"
      : tips;

  return (
    <div
      ref={wrapRef}
      tabIndex={-1}
      className="relative h-full w-full overflow-hidden bg-slate-50 outline-none"
      style={{
        backgroundImage: "radial-gradient(circle, rgb(var(--slate-300)) 1px, transparent 1.2px)",
        backgroundSize: `${P * k}px ${P * k}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
        cursor: spaceDown || gesture.current?.kind === "pan" ? "grab" : draft ? "crosshair" : "default"
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <svg
        ref={svgRef}
        className="absolute inset-0 h-full w-full touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHoverPin(null)}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        role="application"
        aria-label="Circuit canvas"
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${k})`}>
          {parts.map(({ comp, def, place }) => {
            const moving = drag?.ids.has(comp.id);
            return <PartNode key={comp.id} comp={comp} def={def} place={place} dx={moving ? drag.dx : 0} dy={moving ? drag.dy : 0} dimmed={false} glow={glowOf(sim?.parts[comp.id])} pose={poseOf(sim?.parts[comp.id])} screen={sim?.parts[comp.id]?.screen || null} />;
          })}

          {/* Pins that are plugged in or wired get a small ring, so it's clear what's connected. */}
          {parts.map(({ comp, def }) =>
            def.breadboard
              ? null
              : def.pins.map((pin) => {
                  const ref = `${comp.id}.${pin.id}`;
                  if (!connectedPins.has(ref)) return null;
                  const p = pinPos(ref);
                  return p ? <circle key={ref} cx={p.x} cy={p.y} r={1.3} fill="#10b981" pointerEvents="none" /> : null;
                })
          )}

          {wires.map((w) => {
            const a = pinPos(w.from);
            const b = pinPos(w.to);
            if (!a || !b) return null;
            const look = circuit.layout.wires[w.id] || { color: "green", points: [] };
            const both = drag && drag.ids.has(parsePinRef(w.from)?.inst) && drag.ids.has(parsePinRef(w.to)?.inst);
            let pts = look.points.map((p) => (both ? { x: p.x + drag.dx, y: p.y + drag.dy } : p));
            if (bend?.wireId === w.id) pts = pts.map((p, i) => (i === bend.index ? bend.point : p));
            const d = [a, ...pts, b].map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
            const selected = selection.wire === w.id;
            const hot = netHighlight.has(w.from) || netHighlight.has(w.to);
            return (
              <g key={w.id} data-wire={w.id} style={{ cursor: "pointer" }}>
                <path d={d} stroke="transparent" strokeWidth={9} fill="none" strokeLinecap="round" strokeLinejoin="round" />
                {selected || hot ? <path d={d} stroke={selected ? "#2563eb" : "#f59e0b"} strokeWidth={4.4} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={0.35} /> : null}
                <path d={d} stroke={WIRE_HEX[look.color] || WIRE_HEX.green} strokeWidth={look.style === "flat" ? 1.8 : 2.2} fill="none" strokeLinecap="round" strokeLinejoin={look.style === "flat" ? "miter" : "round"} />
                {look.style === "flat" ? (
                  <>
                    <circle cx={a.x} cy={a.y} r={1.2} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.4} />
                    <circle cx={b.x} cy={b.y} r={1.2} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.4} />
                  </>
                ) : (
                  <>
                    <circle cx={a.x} cy={a.y} r={1.9} fill={WIRE_HEX[look.color] || WIRE_HEX.green} />
                    <circle cx={b.x} cy={b.y} r={1.9} fill={WIRE_HEX[look.color] || WIRE_HEX.green} />
                  </>
                )}
                {selected && !readOnly
                  ? pts.map((p, i) => <rect key={i} data-bend={`${w.id}:${i}`} x={p.x - 2.6} y={p.y - 2.6} width={5.2} height={5.2} rx={1} fill="#fff" stroke="#0f172a" strokeWidth={1} style={{ cursor: "move" }} />)
                  : null}
              </g>
            );
          })}

          {[...netHighlight].map((ref) => {
            const p = pinPos(ref);
            return p ? <circle key={`h${ref}`} cx={p.x} cy={p.y} r={2.8} fill="none" stroke="#f59e0b" strokeWidth={1.4} pointerEvents="none" /> : null;
          })}

          {parts.map(({ comp, def, place }) => {
            const moving = drag?.ids.has(comp.id);
            const b = worldBox(def, { ...place, x: place.x + (moving ? drag.dx : 0), y: place.y + (moving ? drag.dy : 0) });
            const sel = selectedParts.has(comp.id);
            const sev = issuesByPart?.get(comp.id);
            return (
              <g key={`o${comp.id}`} pointerEvents="none">
                {sel ? <rect x={b.x - 3} y={b.y - 3} width={b.w + 6} height={b.h + 6} rx={3} fill="none" stroke="#2563eb" strokeWidth={1.2} strokeDasharray="4 3" /> : null}
                {!def.breadboard ? (
                  <text x={b.x} y={b.y - 2.5} fontSize={4.4} fill={sel ? "rgb(var(--blue-700))" : "rgb(var(--slate-500))"} fontFamily="ui-monospace, monospace">
                    {comp.label ? `${comp.label} (${comp.id})` : comp.id}
                  </text>
                ) : null}
                {sev === "error" || sev === "warning" ? (
                  <g>
                    <circle cx={b.x + b.w} cy={b.y} r={4} fill={sev === "error" ? "#dc2626" : "#d97706"} stroke="#fff" strokeWidth={1} />
                    <text x={b.x + b.w} y={b.y + 1.9} fontSize={5.6} fill="#fff" textAnchor="middle" fontWeight={700}>!</text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {draft ? (
            (() => {
              const a = pinPos(draft.from);
              if (!a) return null;
              const end = hoverPin && hoverPin.ref !== draft.from ? pinPos(hoverPin.ref) || draft.cursor : { x: snap(draft.cursor.x), y: snap(draft.cursor.y) };
              const d = [a, ...draft.points, end].map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
              return (
                <g pointerEvents="none">
                  <path d={d} stroke={wirePrefs?.color && wirePrefs.color !== "auto" ? WIRE_HEX[wirePrefs.color] : "#2563eb"} strokeWidth={2} fill="none" strokeDasharray="5 3" strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx={a.x} cy={a.y} r={2.6} fill="#2563eb" />
                </g>
              );
            })()
          ) : null}

          {suggested.map((ref) => {
            const p = pinPos(ref);
            if (!p) return null;
            const few = suggested.length <= 4; // room to name them
            const name = few ? parsePinRef(ref).pin : "";
            return (
              <g key={`s${ref}`} data-suggested={ref} pointerEvents="none">
                <circle cx={p.x} cy={p.y} r={few ? 5 : 3.2} fill="rgba(0,207,250,0.4)" stroke="#00b4da" strokeWidth={1.4} />
                {few ? (
                  <g transform={`translate(${p.x} ${p.y - 8}) scale(${1 / k})`}>
                    <rect x={-(name.length * 7.4 + 12) / 2} y={-20} width={name.length * 7.4 + 12} height={20} rx={6} fill="#00cffa" />
                    <text y={-6} textAnchor="middle" fontSize={12} fontWeight={600} fill="#14213c">
                      {name}
                    </text>
                  </g>
                ) : null}
              </g>
            );
          })}

          {hoverPin ? (
            (() => {
              const p = pinPos(hoverPin.ref);
              return p ? <circle cx={p.x} cy={p.y} r={3.2} fill="rgba(37,99,235,0.15)" stroke="#2563eb" strokeWidth={1.2} pointerEvents="none" /> : null;
            })()
          ) : null}

          {marquee ? (
            <rect
              x={Math.min(marquee.x0, marquee.x1)}
              y={Math.min(marquee.y0, marquee.y1)}
              width={Math.abs(marquee.x1 - marquee.x0)}
              height={Math.abs(marquee.y1 - marquee.y0)}
              fill="rgba(37,99,235,0.06)"
              stroke="#2563eb"
              strokeWidth={1 / k}
              strokeDasharray={`${4 / k} ${3 / k}`}
              pointerEvents="none"
            />
          ) : null}
        </g>
      </svg>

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

      {status ? (
        <div className="pointer-events-none absolute" style={insets}>
          <p className="w-fit max-w-[min(100%,460px)] rounded-lg bg-surface/90 px-2.5 py-1 text-[12px] leading-snug text-slate-600" data-bench-status>
            {status}
          </p>
        </div>
      ) : null}
    </div>
  );
});

/**
 * What a hovered pin is (shared by the 2D and 3D views): name, what it does, the name to use in code,
 * its limits, cautions, and what it's wired to. Flips above the cursor near the bottom edge.
 */
/** What Simulate estimates at a pin, for the pin card (null when not simulating). */
export function liveAt(sim, ref) {
  if (!sim) return null;
  const p = sim.pins[ref];
  const volts = p?.volts ?? sim.voltage(ref);
  const parts = [];
  if (volts === null || volts === undefined) parts.push(p?.logic === "floating" ? "floating" : "not powered");
  else parts.push(formatVolts(volts));
  if (p?.kind === "gpio") {
    if (p.mode === "high" || p.mode === "low") parts.push(`${p.current >= 0 ? "out" : "in"} ${formatAmps(p.current)}`);
    else if (p.logic && p.logic !== "floating") parts.push(`reads ${p.logic}${p.analog !== null ? ` · analogRead ≈ ${p.analog}` : ""}`);
  } else if (p?.kind === "supply") parts.push(`supplying ${formatAmps(p.current)}`);
  return parts.join(" · ");
}

export function PinCard({ info, sx, sy, size, live = null }) {
  const below = sy < size.h - 200;
  return (
    <div
      data-pin-card={info.ref}
      className="pointer-events-none absolute z-10 w-64 rounded-md border border-slate-200 bg-surface px-2.5 py-2 text-[11.5px] leading-snug text-slate-700 shadow-sm"
      style={{ left: Math.max(4, Math.min(sx + 14, size.w - 264)), ...(below ? { top: sy + 14 } : { bottom: size.h - sy + 10 }) }}
    >
      <div className="font-medium text-slate-900">{info.title}</div>
      <div className="text-slate-500">
        {info.kind}
        {info.codeName ? (
          <>
            {" · in code: "}
            <span className="font-mono text-slate-800">{info.codeName}</span>
          </>
        ) : null}
      </div>
      {info.caps.length ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {info.caps.map((c) => (
            <span key={c} className="rounded bg-slate-100 px-1.5 py-px text-[10.5px] font-medium text-slate-600">
              {c}
            </span>
          ))}
        </div>
      ) : null}
      {info.limits ? <div className="mt-1 text-slate-600">{info.limits}</div> : null}
      {info.notes.map((n) => (
        <div key={n.text} className={`mt-1 ${n.warn ? "text-amber-800" : "text-slate-500"}`}>
          {n.text}
        </div>
      ))}
      {live ? (
        <div className="mt-1.5 border-t border-slate-100 pt-1 text-slate-800" data-pin-live>
          {live} <span className="text-slate-400">(estimate)</span>
        </div>
      ) : null}
      <div className="mt-1.5 border-t border-slate-100 pt-1 text-slate-500">
        {info.connections.length ? `Wired to ${info.connections.join(", ")}${info.moreConnections ? ` and ${info.moreConnections} more` : ""}` : "Not wired to another part yet"}
      </div>
    </div>
  );
}

/** Right-click menu for a part or a wire (shared by the 2D and 3D views). */
export function CanvasMenu({ menu, size, onClose, onRotate, onDuplicate, onDelete, onWireColor }) {
  return (
    <div
      className="absolute z-20 w-44 overflow-hidden rounded-lg border border-slate-200 bg-surface py-1 text-[13px] shadow-lg"
      style={{ left: Math.max(4, Math.min(menu.sx, size.w - 180)), top: Math.max(4, Math.min(menu.sy, size.h - 160)) }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.kind === "part" ? (
        <>
          <MenuItem label="Rotate" hint="R" onClick={() => { onRotate(menu.ids); onClose(); }} />
          <MenuItem label="Duplicate" hint="Ctrl D" onClick={() => { onDuplicate(menu.ids); onClose(); }} />
          <MenuItem label="Delete" hint="Del" danger onClick={() => { onDelete({ parts: menu.ids, wire: null }); onClose(); }} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-1 px-3 py-2">
            {WIRE_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                aria-label={`${c.label} wire`}
                className="h-5 w-5 rounded-full border border-slate-300"
                style={{ background: c.hex }}
                onClick={() => {
                  onWireColor(menu.id, c.id);
                  onClose();
                }}
              />
            ))}
          </div>
          <MenuItem label="Delete wire" hint="Del" danger onClick={() => { onDelete({ parts: [], wire: menu.id }); onClose(); }} />
        </>
      )}
    </div>
  );
}

function MenuItem({ label, hint, onClick, danger }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-slate-50 ${danger ? "text-rose-600" : "text-slate-700"}`}>
      <span>{label}</span>
      {hint ? <span className="text-[11px] text-slate-400">{hint}</span> : null}
    </button>
  );
}

export default CircuitCanvas;
