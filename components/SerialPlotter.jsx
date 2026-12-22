"use client";

/**
 * Serial Plotter: draws the numbers a sketch prints, like the Arduino IDE's plotter.
 *
 * Each line is split on spaces, tabs and commas. A token "label:value" names its series; plain numbers
 * become "value 1", "value 2"… by position. Lines without numbers are skipped. Works for the virtual
 * board and a real board on USB (it reads the same lines as the Serial Monitor).
 *
 * Colours are the validated categorical palette in fixed order (slot follows the series, never its
 * rank). Up to 8 series; the legend shows each one's latest value as text, so colour never carries
 * identity alone.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { btn } from "./labUi";
import { parsePlotLine } from "../lib/plot";

export const PLOT_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const MAX_SERIES = PLOT_COLORS.length;
const KEEP = 2000;
const WINDOWS = [100, 250, 500, 1000];

/** Round, readable tick values covering [lo, hi]. */
function niceTicks(lo, hi, count = 5) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) || 10 * mag;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return ticks;
}

const fmt = (v) => (Math.abs(v) >= 1000 || Number.isInteger(v) ? String(Math.round(v * 100) / 100) : String(Math.round(v * 1000) / 1000));

/**
 * @param {{ feed: { subscribe: (fn: (lines: string[]) => void) => () => void } }} props
 */
export default function SerialPlotter({ feed }) {
  const data = useRef({ order: [], series: new Map(), count: 0, extra: false }); // label → { slot, values: number[] (NaN = gap) }
  const [tick, setTick] = useState(0);
  const [paused, setPaused] = useState(false);
  const [win, setWin] = useState(250);
  const [hidden, setHidden] = useState(() => new Set());
  const [hover, setHover] = useState(null);
  const [size, setSize] = useState({ w: 600, h: 200 });
  const wrapRef = useRef(null);
  const pausedRef = useRef(false);
  const frame = useRef(0);
  pausedRef.current = paused;

  const redraw = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      setTick((t) => t + 1);
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(
    () =>
      feed.subscribe((lines) => {
        if (pausedRef.current) return;
        const d = data.current;
        let changed = false;
        for (const line of lines) {
          const pairs = parsePlotLine(line);
          if (!pairs) continue;
          const seen = new Set();
          for (const [label, value] of pairs) {
            let s = d.series.get(label);
            if (!s) {
              if (d.series.size >= MAX_SERIES) {
                d.extra = true;
                continue;
              }
              s = { slot: d.series.size, values: new Array(d.count).fill(NaN) };
              d.series.set(label, s);
              d.order.push(label);
            }
            s.values.push(value);
            seen.add(label);
          }
          for (const [label, s] of d.series) if (!seen.has(label)) s.values.push(NaN);
          d.count += 1;
          if (d.count > KEEP) {
            const cut = d.count - KEEP;
            for (const s of d.series.values()) s.values.splice(0, cut);
            d.count = KEEP;
          }
          changed = true;
        }
        if (changed) redraw();
      }),
    [feed, redraw]
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(200, e.contentRect.width), h: Math.max(120, e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const clear = () => {
    data.current = { order: [], series: new Map(), count: 0, extra: false };
    setHidden(new Set());
    setHover(null);
    redraw();
  };

  const d = data.current;
  const view = useMemo(() => {
    const n = Math.min(win, d.count);
    const start = d.count - n;
    const shown = d.order.filter((l) => !hidden.has(l));
    let lo = Infinity;
    let hi = -Infinity;
    for (const l of shown) {
      const vals = d.series.get(l).values;
      for (let i = start; i < d.count; i += 1) {
        const v = vals[i];
        if (Number.isNaN(v)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    if (lo === Infinity) {
      lo = 0;
      hi = 1;
    } else if (hi - lo < 1e-9) {
      lo -= 1;
      hi += 1;
    } else {
      const pad = (hi - lo) * 0.08;
      lo -= pad;
      hi += pad;
    }
    return { n, start, shown, lo, hi };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, win, hidden, d]);

  const pad = { l: 44, r: 10, t: 8, b: 20 };
  const W = size.w;
  const H = size.h;
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const xOf = (i) => pad.l + (view.n <= 1 ? pw : ((i - view.start) / (win - 1)) * pw);
  const yOf = (v) => pad.t + (1 - (v - view.lo) / (view.hi - view.lo)) * ph;
  const ticks = niceTicks(view.lo, view.hi);

  const path = (label) => {
    const vals = d.series.get(label).values;
    let s = "";
    let pen = false;
    for (let i = view.start; i < d.count; i += 1) {
      const v = vals[i];
      if (Number.isNaN(v)) {
        pen = false;
        continue;
      }
      s += `${pen ? "L" : "M"}${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`;
      pen = true;
    }
    return s;
  };

  const onMove = (e) => {
    if (!view.n) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const i = Math.round(((x - pad.l) / pw) * (win - 1)) + view.start;
    setHover(i >= view.start && i < d.count ? i : null);
  };

  const latest = (label) => {
    const vals = d.series.get(label).values;
    for (let i = d.count - 1; i >= 0; i -= 1) if (!Number.isNaN(vals[i])) return vals[i];
    return null;
  };

  return (
    <div className="flex h-full flex-col" data-serial-plotter>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-3 py-1.5">
        {d.order.length ? (
          <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1" aria-label="Series">
            {d.order.map((label) => {
              const s = d.series.get(label);
              const off = hidden.has(label);
              const v = latest(label);
              return (
                <li key={label}>
                  <button
                    type="button"
                    aria-pressed={!off}
                    onClick={() =>
                      setHidden((h) => {
                        const next = new Set(h);
                        if (next.has(label)) next.delete(label);
                        else next.add(label);
                        return next;
                      })
                    }
                    className={`flex items-center gap-1.5 text-[12px] ${off ? "text-slate-400" : "text-slate-700"}`}
                    title={off ? `Show ${label}` : `Hide ${label}`}
                    data-plot-series={label}
                  >
                    <span className="h-0.5 w-3.5 rounded-full" style={{ background: off ? "rgb(var(--slate-300))" : PLOT_COLORS[s.slot] }} />
                    <span>{label}</span>
                    <span className="tabular-nums text-slate-500">{v === null ? "—" : fmt(v)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <span className="flex-1 text-[12px] text-slate-500">Waiting for numbers…</span>
        )}
        <label className="flex items-center gap-1 text-[12px] text-slate-500">
          Points
          <select value={win} onChange={(e) => setWin(Number(e.target.value))} className="h-6 rounded border border-slate-200 bg-surface px-1 text-[12px] text-slate-700" aria-label="Points shown">
            {WINDOWS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => setPaused((p) => !p)} className={`${btn} h-6 px-2 text-[12px]`} aria-pressed={paused} data-plot-pause>
          {paused ? "Resume" : "Pause"}
        </button>
        <button type="button" onClick={clear} className={`${btn} h-6 px-2 text-[12px]`}>
          Clear
        </button>
      </div>
      <div ref={wrapRef} className="relative min-h-0 flex-1">
        {view.n ? (
          <svg width={W} height={H} className="absolute inset-0" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`Serial plot of ${d.order.join(", ")}`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={W - pad.r} y1={yOf(t)} y2={yOf(t)} stroke="rgb(var(--slate-100))" strokeWidth={1} />
                <text x={pad.l - 6} y={yOf(t)} fontSize={10.5} fill="rgb(var(--slate-500))" textAnchor="end" dominantBaseline="middle" className="tabular-nums">
                  {fmt(t)}
                </text>
              </g>
            ))}
            <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="rgb(var(--slate-300))" strokeWidth={1} />
            <text x={W - pad.r} y={H - 5} fontSize={10.5} fill="rgb(var(--slate-500))" textAnchor="end">
              last {view.n} readings
            </text>
            {view.shown.map((label) => (
              <path key={label} d={path(label)} fill="none" stroke={PLOT_COLORS[d.series.get(label).slot]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {hover !== null ? (
              <g pointerEvents="none">
                <line x1={xOf(hover)} x2={xOf(hover)} y1={pad.t} y2={H - pad.b} stroke="rgb(var(--slate-400))" strokeWidth={1} strokeDasharray="3 3" />
                {view.shown.map((label) => {
                  const v = d.series.get(label).values[hover];
                  return Number.isNaN(v) ? null : <circle key={label} cx={xOf(hover)} cy={yOf(v)} r={4} fill={PLOT_COLORS[d.series.get(label).slot]} stroke="rgb(var(--surface))" strokeWidth={2} />;
                })}
              </g>
            ) : null}
          </svg>
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center text-[12.5px] leading-relaxed text-slate-500">
            <p>
              Print numbers and they appear here. One value: <code className="font-mono text-slate-700">Serial.println(value);</code>
              <br />
              Several, with names: <code className="font-mono text-slate-700">Serial.print(&quot;temp:&quot;); Serial.print(t); Serial.print(&quot;,hum:&quot;); Serial.println(h);</code>
            </p>
          </div>
        )}
        {hover !== null && view.n ? (
          <div className="pointer-events-none absolute top-2 z-10 rounded-md border border-slate-200 bg-surface px-2 py-1.5 text-[11.5px] shadow-sm" style={{ left: Math.min(xOf(hover) + 10, W - 150) }} role="status">
            {view.shown.map((label) => {
              const v = d.series.get(label).values[hover];
              return (
                <div key={label} className="flex items-center gap-1.5 text-slate-700">
                  <span className="h-0.5 w-3 rounded-full" style={{ background: PLOT_COLORS[d.series.get(label).slot] }} />
                  <span>{label}</span>
                  <span className="ml-auto pl-3 tabular-nums">{Number.isNaN(v) ? "—" : fmt(v)}</span>
                </div>
              );
            })}
          </div>
        ) : null}
        {d.extra ? <p className="absolute bottom-6 right-3 text-[11px] text-slate-500">Only the first 8 series are plotted.</p> : null}
      </div>
    </div>
  );
}
