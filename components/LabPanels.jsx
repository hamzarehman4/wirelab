"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { conceptFor } from "../lib/learn/concepts";
import { LearnWhy } from "./GuidePanel";
import { getBoardProfile, codePinName } from "../lib/boards";
import { WIRE_COLORS, WIRE_STYLES } from "../lib/constants";
import { COMPONENT_CATEGORIES, getComponentDef, listComponentsByCategory } from "../lib/components";
import { describeNets } from "../lib/netlist";
import { parsePinRef } from "../lib/schema";
import { VALIDATION_DISCLAIMER } from "../lib/validate";
import { partName } from "../lib/names";
import { partSupport } from "../lib/support";
import { InfoLine } from "./SimPanel";
import { PART_MIME } from "./CircuitCanvas";
import { PartThumb } from "./PartArt";
import { LabIcon, btn, btnPrimary, iconBtn, input, label as labelCls } from "./labUi";

export const ROLE_LABEL = {
  gpio: "GPIO",
  "power-out": "Supply out",
  ground: "Ground",
  "power-in": "Supply in",
  "signal-in": "Signal in",
  "signal-out": "Signal out",
  "analog-out": "Analog out",
  "i2c-sda": "I²C SDA",
  "i2c-scl": "I²C SCL",
  passive: "Terminal",
  load: "Switched contact",
  "load-terminal": "Terminal",
  control: "Control",
  nc: "Not connected",
  hole: "Hole"
};

const pinText = (circuit, ref) => {
  const r = parsePinRef(ref);
  const comp = circuit.components.find((c) => c.id === r?.inst);
  const pin = getComponentDef(comp?.type)?.pinById.get(r?.pin);
  return `${comp ? partName(circuit, comp) : r?.inst} · ${pin ? pin.label.split(" (")[0] : r?.pin}`;
};

/* ───────────── Library ───────────── */

const CATEGORY_SHORT = { microcontrollers: "Boards", basic: "Basic", sensors: "Sensors", outputs: "Outputs", power: "Power", prototyping: "Breadboards" };
const RECENT_KEY = "electronic-lab-recent-parts";

function readRecent() {
  try {
    const list = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((t) => typeof t === "string" && getComponentDef(t)).slice(0, 6) : [];
  } catch {
    return [];
  }
}

/**
 * Pictures of every part rendered from the 3D models (when WebGL is available). Until they're ready —
 * or without WebGL — the 2D drawings are used.
 */
export function useLabThumbs(enabled) {
  const [thumbs, setThumbs] = useState({});
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    let idle = null;
    import("./three/thumbs")
      .then((mod) => {
        if (!alive) return;
        setThumbs(mod.cachedThumbs());
        const defs = listComponentsByCategory().flatMap((c) => c.items);
        const start = () => mod.renderThumbs(defs, (type, url) => alive && setThumbs((m) => ({ ...m, [type]: url }))).catch(() => {});
        idle = window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 1500 }) : setTimeout(start, 400);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (idle && window.cancelIdleCallback) window.cancelIdleCallback(idle);
    };
  }, [enabled]);
  return thumbs;
}

/** A part's picture: the 3D render when there is one, otherwise the 2D drawing. */
export function PartPicture({ def, thumbs, size = 46 }) {
  const url = thumbs?.[def.type];
  return url ? <img src={url} alt="" width={size} height={size} draggable={false} className="object-contain" style={{ width: size, height: size }} /> : <PartThumb def={def} size={size - 6} />;
}

function partMeta(def) {
  if (def.breadboard) return `${def.pins.length} holes`;
  if (def.power) return `${def.power.min === def.power.max ? def.power.min : `${def.power.min}–${def.power.max}`} V`;
  return `${def.pins.length} pin${def.pins.length === 1 ? "" : "s"}`;
}

export function LibraryPanel({ onAdd, readOnly, thumbs, onClose = null }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [recent, setRecent] = useState([]);
  const [peek, setPeek] = useState(null); // { def, top, left }
  const peekTimer = useRef(null);
  const cats = useMemo(() => listComponentsByCategory(), []);
  const query = q.trim().toLowerCase();
  useEffect(() => setRecent(readRecent()), []);
  const hidePeek = () => {
    clearTimeout(peekTimer.current);
    setPeek(null);
  };
  const showPeek = (def, el) => {
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => {
      const r = el.getBoundingClientRect();
      setPeek({ def, left: r.right + 8, top: Math.max(8, Math.min(r.top - 6, window.innerHeight - 210)) });
    }, 350);
  };
  useEffect(() => () => clearTimeout(peekTimer.current), []);
  const remember = (type) => {
    const next = [type, ...readRecent().filter((t) => t !== type)].slice(0, 6);
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    setRecent(next);
  };

  const card = (def) => (
    <li key={def.type}>
      <button
        type="button"
        draggable={!readOnly}
        disabled={readOnly}
        onDragStart={(e) => {
          hidePeek();
          e.dataTransfer.setData(PART_MIME, def.type);
          e.dataTransfer.effectAllowed = "copy";
        }}
        onDragEnd={(e) => {
          // Only after the drag: changing the list while a drag starts moves the card under the pointer.
          if (e.dataTransfer.dropEffect !== "none") remember(def.type);
        }}
        onClick={() => {
          hidePeek();
          remember(def.type);
          onAdd(def.type);
        }}
        onMouseEnter={(e) => showPeek(def, e.currentTarget)}
        onMouseLeave={hidePeek}
        onFocus={(e) => showPeek(def, e.currentTarget)}
        onBlur={hidePeek}
        aria-description={def.description}
        className="group flex h-full w-full cursor-grab flex-col rounded-lg border border-slate-200 bg-surface p-1.5 text-left transition-colors hover:border-slate-400 active:cursor-grabbing disabled:cursor-default disabled:opacity-60"
      >
        <span className="flex h-16 w-full items-center justify-center rounded-md bg-slate-50 group-hover:bg-slate-100">
          <PartPicture def={def} thumbs={thumbs} size={56} />
        </span>
        <span className="mt-1.5 line-clamp-2 text-[12px] font-medium leading-tight text-slate-800">{def.name}</span>
        <span className="mt-0.5 text-[11px] text-slate-400" data-support={partSupport(def.type).id}>
          {partMeta(def)} · {partSupport(def.type).label}
        </span>
      </button>
    </li>
  );

  const showRecent = !query && cat === "all" && recent.length > 0;
  const sections = cats
    .filter((c) => cat === "all" || c.id === cat)
    .map((c) => ({ ...c, items: c.items.filter((d) => !query || `${d.name} ${d.description} ${d.type}`.toLowerCase().includes(query)) }))
    .filter((c) => c.items.length);
  const grid = { gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))" };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 space-y-2 border-b border-slate-200 p-2.5">
        {onClose ? (
          <div className="flex h-6 items-center justify-between pl-0.5">
            <h2 className="text-[13.5px] font-semibold text-slate-900">Parts</h2>
            <button type="button" onClick={onClose} className={`${iconBtn} !h-7 !w-7`} title="Hide the parts library" aria-label="Hide the parts library">
              <LabIcon name="close" className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
        <div className="relative">
          <LabIcon name="search" className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parts" className={`${input} h-8 pl-8 pr-7`} aria-label="Search parts" />
          {q ? (
            <button type="button" onClick={() => setQ("")} className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Clear search">
              <LabIcon name="close" className="h-3 w-3" />
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Part categories">
          {[{ id: "all", label: "All" }, ...COMPONENT_CATEGORIES.map((c) => ({ id: c.id, label: CATEGORY_SHORT[c.id] || c.label }))].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCat(c.id)}
              aria-pressed={cat === c.id}
              className={`rounded-full px-2.5 py-0.5 text-[11.5px] ${cat === c.id ? "bg-slate-900 font-medium text-surface" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2" onScroll={hidePeek}>
        {showRecent ? (
          <section className="mb-3">
            <h3 className="px-0.5 pb-1.5 text-[11.5px] font-semibold text-slate-500">Recently used</h3>
            <ul className="grid gap-1.5" style={grid}>
              {recent.map((t) => card(getComponentDef(t)))}
            </ul>
          </section>
        ) : null}
        {sections.map((c) => (
          <section key={c.id} className="mb-3">
            <h3 className="flex items-baseline justify-between px-0.5 pb-1.5 text-[11.5px] font-semibold text-slate-500">
              {c.label}
              <span className="font-normal text-slate-400">{c.items.length}</span>
            </h3>
            <ul className="grid gap-1.5" style={grid}>
              {c.items.map(card)}
            </ul>
          </section>
        ))}
        {!sections.length ? <p className="px-1 py-6 text-center text-[12.5px] text-slate-500">No parts match “{q}”.</p> : null}
      </div>
      {peek ? (
        <div role="tooltip" className="pointer-events-none fixed z-50 w-64 rounded-lg border border-slate-200 bg-surface p-3 shadow-lg" style={{ left: peek.left, top: peek.top }}>
          <div className="flex items-start gap-3">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-slate-50">
              <PartPicture def={peek.def} thumbs={thumbs} size={60} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-slate-900">{peek.def.name}</span>
              <span className="mt-0.5 block text-[11.5px] text-slate-500">
                {peek.def.breadboard ? `${peek.def.pins.length} holes` : `${peek.def.pins.length} pins`}
                {peek.def.power ? ` · ${peek.def.power.min}–${peek.def.power.max} V` : ""}
              </span>
            </span>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-600">{peek.def.description}</p>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-500">
            <span className="font-medium text-slate-700">{partSupport(peek.def.type).label}:</span> {partSupport(peek.def.type).detail}
          </p>
          <p className="mt-2 border-t border-slate-100 pt-2 text-[11.5px] text-slate-500">Drag onto the bench, or click to add it in the middle of the view.</p>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────── Properties ───────────── */

/** Text / number field that commits on Enter or blur (one undo step per edit, not per key). */
function CommitField({ value, onCommit, type = "text", min, max, step, ariaLabel, maxLength }) {
  const [draft, setDraft] = useState(String(value ?? ""));
  useEffect(() => setDraft(String(value ?? "")), [value]);
  const commit = () => {
    if (draft === String(value ?? "")) return;
    if (type === "number") {
      const n = Number(draft);
      if (!Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
        setDraft(String(value ?? ""));
        return;
      }
      onCommit(n);
    } else onCommit(draft);
  };
  return (
    <input
      type={type}
      value={draft}
      min={min}
      max={max}
      step={step}
      maxLength={maxLength}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(String(value ?? ""));
          e.currentTarget.blur();
        }
      }}
      className={`${input} h-8`}
    />
  );
}

function Section({ title, children }) {
  return (
    <section className="border-b border-slate-100 px-3 py-3">
      {title ? <h3 className="mb-2 text-[12px] font-semibold text-slate-500">{title}</h3> : null}
      {children}
    </section>
  );
}

export function PropertiesPanel({ circuit, netlist, selection, boardId, issues, project, level = "intermediate", highlighted = null, onHighlight, onUpdatePart, onUpdateWire, onDelete, onRotate, onDescription, onBuildSheet = null }) {
  const board = getBoardProfile(boardId);

  if (selection.wire) {
    const k = circuit.connections.find((c) => c.id === selection.wire);
    const look = circuit.layout.wires[selection.wire];
    if (!k || !look) return <Empty text="That wire no longer exists." />;
    return (
      <div>
        <Section title="Wire">
          <p className="text-[13px] text-slate-800">{pinText(circuit, k.from)}</p>
          <p className="py-0.5 text-[12px] text-slate-400">to</p>
          <p className="text-[13px] text-slate-800">{pinText(circuit, k.to)}</p>
        </Section>
        <Section title="Colour">
          <div className="flex flex-wrap gap-1.5">
            {WIRE_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                aria-label={`${c.label}${look.color === c.id ? " (current)" : ""}`}
                aria-pressed={look.color === c.id}
                onClick={() => onUpdateWire(k.id, { color: c.id })}
                className={`h-7 w-7 rounded-full border-2 ${look.color === c.id ? "border-slate-900" : "border-white ring-1 ring-slate-300"}`}
                style={{ background: c.hex }}
              />
            ))}
          </div>
          <p className="mt-2 text-[12px] text-slate-500">Colour is only for you — it doesn't change how the circuit works. Double-click the wire to add a bend; double-click a bend to remove it.</p>
        </Section>
        <Section title="Type">
          <div className="grid grid-cols-2 gap-1.5">
            {WIRE_STYLES.map((t) => {
              const on = (look.style || "jumper") === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onUpdateWire(k.id, { style: t.id })}
                  className={`rounded-md border px-2 py-1.5 text-left ${on ? "border-slate-900 bg-slate-900 text-surface" : "border-slate-200 bg-surface text-slate-700 hover:border-slate-300"}`}
                >
                  <span className="block text-[12.5px] font-medium">{t.label}</span>
                  <span className={`block text-[11px] leading-snug ${on ? "text-slate-300" : "text-slate-500"}`}>{t.hint}</span>
                </button>
              );
            })}
          </div>
        </Section>
        <Section>
          <button type="button" onClick={() => onDelete({ parts: [], wire: k.id })} className={`${btn} h-8 text-rose-600`}>
            <LabIcon name="trash" className="h-3.5 w-3.5" />
            Delete wire
          </button>
        </Section>
      </div>
    );
  }

  if (selection.parts.length > 1) {
    return (
      <div>
        <Section title={`${selection.parts.length} parts selected`}>
          <p className="mb-3 text-[12.5px] text-slate-600">{selection.parts.map((id) => partName(circuit, id)).join(", ")}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => onRotate(selection.parts)} className={`${btn} h-8`}>
              <LabIcon name="rotate" className="h-3.5 w-3.5" />
              Rotate
            </button>
            <button type="button" onClick={() => onDelete({ parts: selection.parts, wire: null })} className={`${btn} h-8 text-rose-600`}>
              <LabIcon name="trash" className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        </Section>
      </div>
    );
  }

  if (selection.parts.length === 1) {
    const comp = circuit.components.find((c) => c.id === selection.parts[0]);
    const def = getComponentDef(comp?.type);
    if (!comp || !def) return <Empty text="That part no longer exists." />;
    const partBoard = def.board ? getBoardProfile(def.board) : null;
    const partIssues = issues.filter((i) => i.components.includes(comp.id));
    const pins = def.breadboard ? [] : def.pins;
    return (
      <div>
        <Section>
          <div className="flex items-start gap-2.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded border border-slate-200 bg-surface">
              <PartThumb def={def} size={38} />
            </span>
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-slate-900" data-inspector-name>{partName(circuit, comp)}</p>
              <p className="text-[11.5px] text-slate-500">
                {def.name}
                {level === "advanced" ? <span className="font-mono"> · {comp.id}</span> : null}
              </p>
            </div>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-slate-600">{def.description}</p>
          <div className="mt-3">
            <label className={labelCls}>Label</label>
            <CommitField value={comp.label} maxLength={60} ariaLabel="Label" onCommit={(v) => onUpdatePart(comp.id, { label: v })} />
          </div>
        </Section>

        {def.properties.length ? (
          <Section title="Properties">
            <div className="space-y-2.5">
              {def.properties.map((p) => (
                <div key={p.key}>
                  {p.kind === "boolean" ? (
                    <label className="flex items-center gap-2 text-[12.5px] text-slate-700">
                      <input type="checkbox" checked={Boolean(comp.properties[p.key])} onChange={(e) => onUpdatePart(comp.id, { properties: { [p.key]: e.target.checked } })} />
                      {p.label}
                    </label>
                  ) : (
                    <>
                      <label className={labelCls}>
                        {p.label}
                        {p.unit ? <span className="text-slate-400"> ({p.unit})</span> : null}
                      </label>
                      {p.kind === "select" ? (
                        <select
                          value={String(comp.properties[p.key])}
                          onChange={(e) => onUpdatePart(comp.id, { properties: { [p.key]: e.target.value } })}
                          className={`${input} h-8`}
                          aria-label={p.label}
                        >
                          {p.options.map((o) => (
                            <option key={o} value={o}>
                              {p.optionLabels?.[o] ?? o}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <>
                          <CommitField type="number" value={comp.properties[p.key]} min={p.min} max={p.max} step={p.step || "any"} ariaLabel={p.label} onCommit={(v) => onUpdatePart(comp.id, { properties: { [p.key]: v } })} />
                          {p.presets?.length ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {p.presets.map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  onClick={() => onUpdatePart(comp.id, { properties: { [p.key]: v } })}
                                  className={`rounded border px-1.5 py-0.5 text-[11.5px] ${comp.properties[p.key] === v ? "border-slate-900 bg-slate-900 text-surface" : "border-slate-200 text-slate-600 hover:border-slate-400"}`}
                                >
                                  {v}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        {partIssues.length ? (
          <Section title="Checks">
            <ul className="space-y-1.5">
              {partIssues.map((i) => (
                <li key={i.id} className={`rounded-md px-2 py-1.5 text-[12.5px] ${i.severity === "error" ? "bg-rose-50 text-rose-900" : i.severity === "warning" ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-700"}`}>
                  {i.title}
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {pins.length ? (
          <Section title="Pins">
            <details open={pins.length <= 8}>
              <summary className="mb-1 cursor-pointer text-[12px] text-slate-500">{pins.length} pins</summary>
              <ul className="divide-y divide-slate-100">
                {pins.map((pin) => {
                  const ref = `${comp.id}.${pin.id}`;
                  const root = netlist?.netOf(ref);
                  const others = root ? netlist.partPins(root).filter((r) => parsePinRef(r).inst !== comp.id) : [];
                  const codeName = partBoard && pin.role === "gpio" ? codePinName(partBoard, pin.id) : null;
                  return (
                    <li key={pin.id} className="py-1.5 text-[12px]">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-slate-800">{pin.label}</span>
                        <span className="shrink-0 text-slate-400">{ROLE_LABEL[pin.role] || pin.role}</span>
                      </div>
                      {codeName ? <div className="text-slate-500">In code: {codeName}</div> : null}
                      <div className="text-slate-500">{others.length ? `→ ${others.slice(0, 4).map((r) => pinText(circuit, r)).join(", ")}${others.length > 4 ? ` +${others.length - 4}` : ""}` : "Not connected"}</div>
                    </li>
                  );
                })}
              </ul>
            </details>
          </Section>
        ) : null}

        {partBoard ? (
          <Section title="Board">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-slate-500">Logic level</dt>
              <dd className="text-slate-800">{partBoard.logicVoltage} V</dd>
              <dt className="text-slate-500">Max on a pin</dt>
              <dd className="text-slate-800">{partBoard.absoluteMaxInput} V</dd>
              <dt className="text-slate-500">Pin current</dt>
              <dd className="text-slate-800">{partBoard.pinCurrentmA.recommended} mA</dd>
              <dt className="text-slate-500">Serial default</dt>
              <dd className="text-slate-800">{partBoard.serial.defaultBaud} baud</dd>
            </dl>
            {def.board !== boardId ? <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-[12px] text-amber-900">The project's target board is {board?.name}. Change it in the toolbar if this is the board you're using.</p> : null}
          </Section>
        ) : null}

        <Section title="About this part">
          <p className="text-[12.5px] leading-relaxed text-slate-700">{def.docs?.summary}</p>
          {def.docs?.notes?.length ? (
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-slate-600">
              {def.docs.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
          {def.docs?.url ? (
            <a href={def.docs.url} target="_blank" rel="noreferrer noopener" className="mt-2 inline-block text-[12px] font-medium text-slate-900 underline underline-offset-2">
              Reference documentation
            </a>
          ) : null}
          <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500" data-inspector-support={partSupport(def.type).id}>
            <span className="font-medium text-slate-700">{partSupport(def.type).label}:</span> {partSupport(def.type).detail}
          </p>
        </Section>

        <Section>
          <div className="flex gap-2">
            {!def.breadboard ? (
              <button type="button" onClick={() => onRotate([comp.id])} className={`${btn} h-8`}>
                <LabIcon name="rotate" className="h-3.5 w-3.5" />
                Rotate
              </button>
            ) : null}
            <button type="button" onClick={() => onDelete({ parts: [comp.id], wire: null })} className={`${btn} h-8 text-rose-600`}>
              <LabIcon name="trash" className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        </Section>
      </div>
    );
  }

  const wires = circuit.connections.filter((k) => k.kind === "wire").length;
  return (
    <div>
      <Section title="Project">
        <label className={labelCls}>Description</label>
        <DescriptionField value={project.description} onCommit={onDescription} />
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-slate-500">Target board</dt>
          <dd className="text-slate-800">{board?.name}</dd>
          <dt className="text-slate-500">Parts</dt>
          <dd className="text-slate-800">{circuit.components.length}</dd>
          <dt className="text-slate-500">Wires</dt>
          <dd className="text-slate-800">{wires}</dd>
        </dl>
        {onBuildSheet && circuit.components.length > 1 ? (
          <button type="button" onClick={onBuildSheet} className={`${btn} mt-3 h-8`} data-open-build-sheet>
            <LabIcon name="print" className="h-3.5 w-3.5" />
            Build it for real
          </button>
        ) : null}
      </Section>
      <Section title="Connections">
        <ConnectionsList circuit={circuit} netlist={netlist} highlighted={highlighted} onHighlight={onHighlight} />
      </Section>
    </div>
  );
}

/** How to wire and the keyboard shortcuts (opened from the More menu). */
export function HelpGuides() {
  return (
    <div>
      <Section title="How to wire">
        <ul className="list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-slate-600">
          <li>Drag a part onto the breadboard — its legs plug into the holes they land on.</li>
          <li>Click a pin or hole, then click another to run a wire. Click empty space on the way to add bends.</li>
          <li>While you draw a wire, the pins it most likely belongs in light up.</li>
          <li>Holes in the same column (a–e, f–j) are joined; the long rails are joined along the board.</li>
          <li>Hover a pin to see everything it's connected to.</li>
          <li>In 3D, select a wire and drag one of its blue ends to plug it into another pin.</li>
          <li>The Multimeter (3D) checks whether two pins are connected, and reads resistors.</li>
        </ul>
      </Section>
      <Section title="Shortcuts">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
          {[
            ["Ctrl K", "Find a part or an action"],
            ["Ctrl Enter", "Start / stop"],
            ["R", "Rotate"],
            ["Del", "Delete"],
            ["Ctrl Z / Ctrl Y", "Undo / redo"],
            ["Ctrl C / V / D", "Copy, paste, duplicate"],
            ["Ctrl A", "Select all"],
            ["Arrows", "Nudge (Shift: 5×). 3D, nothing selected: turn the view"],
            ["+ / − / 0", "Zoom in, out, fit"],
            ["F", "3D: frame the selection"],
            ["M", "3D: multimeter on / off"],
            ["Esc", "Cancel wire / clear selection"]
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-slate-700">{k}</dt>
              <dd className="text-slate-500">{v}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </div>
  );
}

function DescriptionField({ value, onCommit }) {
  const [draft, setDraft] = useState(value || "");
  useEffect(() => setDraft(value || ""), [value]);
  return (
    <textarea
      value={draft}
      maxLength={500}
      rows={3}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== (value || "") && onCommit(draft)}
      placeholder="What does this project do?"
      className="w-full resize-none rounded-lg border border-slate-200 bg-surface px-2.5 py-2 text-[13px] text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
      aria-label="Project description"
    />
  );
}

function Empty({ text }) {
  return <p className="p-4 text-[13px] text-slate-500">{text}</p>;
}

/* ───────────── Checks ───────────── */

const SEV = {
  error: { label: "Problems", dot: "bg-rose-600", row: "border-rose-200 bg-rose-50/60" },
  warning: { label: "Warnings", dot: "bg-amber-500", row: "border-amber-200 bg-amber-50/60" },
  info: { label: "Tips", dot: "bg-slate-400", row: "border-slate-200 bg-surface" }
};

export function ChecksPanel({ issues, onFocusIssue, hasParts, code, onConcept = null }) {
  return (
    <div className="p-3">
      <InfoLine className="mb-2.5" text="Catches common wiring mistakes; it can't prove a circuit is safe" detail={VALIDATION_DISCLAIMER} />
      {!hasParts ? (
        <p className="text-[13px] text-slate-500">Add parts to check the wiring.</p>
      ) : !issues.length ? (
        <p className="flex items-center gap-2 text-[13px] text-slate-700">
          <LabIcon name="check" className="h-4 w-4 text-emerald-600" />
          These checks found nothing to fix.
        </p>
      ) : (
        ["error", "warning", "info"].map((sev) => {
          const list = issues.filter((i) => i.severity === sev);
          if (!list.length) return null;
          return (
            <section key={sev} className="mb-3">
              <h3 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-slate-600">
                <span className={`h-2 w-2 rounded-full ${SEV[sev].dot}`} />
                {SEV[sev].label} ({list.length})
              </h3>
              <ul className="space-y-1.5">
                {list.map((i) => (
                  <li key={i.id}>
                    <button type="button" onClick={() => onFocusIssue(i)} className={`w-full rounded-md border px-2.5 py-2 text-left ${SEV[sev].row} hover:border-slate-400`}>
                      <p className="text-[12.5px] font-medium text-slate-900">{i.title}</p>
                      {i.detail ? <p className="mt-0.5 text-[12px] leading-relaxed text-slate-600">{i.detail}</p> : null}
                      {i.fix ? <p className="mt-1 text-[12px] leading-relaxed text-slate-800">Fix: {i.fix}</p> : null}
                    </button>
                    <LearnWhy concept={conceptFor(i.code)} onOpen={onConcept} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}
      {code && hasParts ? <CodeChecks code={code} onFocusIssue={onFocusIssue} onConcept={onConcept} /> : null}
    </div>
  );
}

/** Sketch vs wiring: pins the code uses that aren't wired, wired parts the code ignores, and so on. */
function CodeChecks({ code, onFocusIssue, onConcept }) {
  return (
    <section className="mt-4 border-t border-slate-200 pt-3" aria-label="Code and circuit">
      <h3 className="mb-1.5 text-[12px] font-semibold text-slate-600">Code ↔ circuit</h3>
      {!code.hasBoard ? (
        <p className="text-[12.5px] text-slate-500">Add the {code.boardName || "board"} to the circuit to compare it with the sketch.</p>
      ) : !code.issues.length ? (
        <p className="flex items-center gap-2 text-[12.5px] text-slate-700">
          <LabIcon name="check" className="h-4 w-4 text-emerald-600" />
          The pins in the sketch match the wiring.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {code.issues.map((i) => (
            <li key={i.id} className={`rounded-md border px-2.5 py-2 ${SEV[i.severity].row}`} data-code-issue={i.code}>
              <button type="button" onClick={() => onFocusIssue(i)} className="w-full text-left">
                <p className="text-[12.5px] font-medium text-slate-900">{i.title}</p>
                {i.detail ? <p className="mt-0.5 text-[12px] leading-relaxed text-slate-600">{i.detail}</p> : null}
              </button>
              <LearnWhy concept={conceptFor(i.code)} onOpen={onConcept} />
              {i.at || i.fix ? (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {i.fix ? (
                    <button type="button" onClick={() => code.onFix(i)} className={`${btnPrimary} h-7`}>
                      {i.fix.label}…
                    </button>
                  ) : null}
                  {i.at ? (
                    <button type="button" onClick={() => code.onShow(i.at)} className={`${btn} h-7`}>
                      Show in code ({i.at.file}:{i.at.line})
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
        Read from the sketch, not run. Pins set from variables or arrays at run time aren&apos;t checked. Fixes open as a change you review first.
      </p>
    </section>
  );
}

/* ───────────── Connections ───────────── */

/** Every electrical node in the circuit; clicking one highlights it on the bench. */
export function ConnectionsList({ circuit, netlist, onHighlight, highlighted }) {
  const nets = useMemo(() => (netlist ? describeNets(circuit, netlist) : []), [circuit, netlist]);
  if (!nets.length) return <p className="text-[12px] text-slate-500">No connections yet. Plug parts into the same breadboard column or draw a wire.</p>;
  return (
    <div data-connections>
      <p className="mb-2 text-[12px] text-slate-500">Each group is joined together. Click one to highlight it on the bench.</p>
      <ul className="space-y-1.5">
        {nets.map((pins, n) => {
          const active = highlighted && pins.every((p) => highlighted.includes(p));
          return (
            <li key={pins.join("|")}>
              <button
                type="button"
                onClick={() => onHighlight?.(active ? null : pins)}
                className={`w-full rounded-md border px-2.5 py-2 text-left text-[12px] ${active ? "border-amber-400 bg-amber-50" : "border-slate-200 bg-surface hover:border-slate-300"}`}
              >
                <span className="mb-0.5 block text-[11px] font-semibold text-slate-400">Group {n + 1}</span>
                {[...new Set(pins.map((p) => pinText(circuit, p)))].map((t) => (
                  <span key={t} className="block text-slate-700">
                    {t}
                  </span>
                ))}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
