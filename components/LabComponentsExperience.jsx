"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LAB_BOARDS } from "../lib/boards";
import { COMPONENT_CATEGORIES, listComponentsByCategory } from "../lib/components";
import { partSupport } from "../lib/support";
import { PartPicture, ROLE_LABEL, useLabThumbs } from "./LabPanels";
import { BoardBand, SupportTag, btnLine, focusDark, focusLight } from "./boardUi";
import { LabIcon, hasWebGL } from "./labUi";

const pinCount = (d) => (d.breadboard ? `${d.pins.length} holes` : `${d.pins.length} pin${d.pins.length === 1 ? "" : "s"}`);
const supply = (d) => (d.power ? (d.power.min === d.power.max ? `${d.power.min} V` : `${d.power.min}–${d.power.max} V`) : null);

/** One part, opened from its tile: what it is, how it simulates, its pins and notes. */
function PartSheet({ def, category, thumbs, onClose }) {
  const closeRef = useRef(null);
  const support = partSupport(def.type);
  const pins = def.breadboard ? [] : def.pins;
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70]">
      <div className="absolute inset-0 bg-mask/45" onClick={onClose} aria-hidden />
      <aside role="dialog" aria-modal="true" aria-labelledby="wl-part-name" className="wl-sheet absolute inset-y-0 right-0 flex w-full max-w-[480px] flex-col overflow-y-auto bg-surface shadow-[-24px_0_48px_-24px_rgba(13,23,41,0.45)]">
        <div className="relative flex h-60 shrink-0 items-center justify-center bg-bench">
          <PartPicture def={def} thumbs={thumbs} size={184} />
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className={`absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-surface text-ink-body ring-1 ring-line transition-colors hover:text-ink ${focusLight}`}
            aria-label="Close"
          >
            <LabIcon name="close" />
          </button>
        </div>
        <div className="px-6 pb-10 pt-6">
          <p className="text-[13px] text-ink-muted">{category}</p>
          <h2 id="wl-part-name" className="mt-1 text-[24px] font-bold leading-tight tracking-[-0.01em] text-ink stretch-wide">
            {def.name}
          </h2>
          <p className="mt-2 text-[14.5px] leading-relaxed text-ink-body">{def.description}</p>

          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line text-[13px]">
            <div className="bg-surface px-4 py-3">
              <dt className="text-ink-muted">When you press Start</dt>
              <dd className="mt-1 font-semibold text-ink">
                <SupportTag support={support} />
              </dd>
            </div>
            <div className="bg-surface px-4 py-3">
              <dt className="text-ink-muted">{def.breadboard ? "Holes" : "Pins"}</dt>
              <dd className="mt-1 font-semibold tabular-nums text-ink">{def.pins.length}</dd>
            </div>
            {supply(def) ? (
              <div className="col-span-2 bg-surface px-4 py-3">
                <dt className="text-ink-muted">Supply</dt>
                <dd className="mt-1 font-semibold tabular-nums text-ink">{supply(def)}</dd>
              </div>
            ) : null}
          </dl>
          <p className="mt-3 text-[13px] leading-relaxed text-ink-muted">{support.detail}</p>

          {def.docs?.summary ? <p className="mt-6 text-[14px] leading-relaxed text-ink">{def.docs.summary}</p> : null}
          {def.docs?.notes?.length ? (
            <ul className="mt-3 space-y-2 text-[13.5px] leading-relaxed text-ink-body">
              {def.docs.notes.map((n) => (
                <li key={n} className="flex gap-2.5">
                  <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-trace-ink" aria-hidden />
                  {n}
                </li>
              ))}
            </ul>
          ) : null}

          {pins.length ? (
            <div className="mt-7">
              <h3 className="text-[15px] font-semibold text-ink">Pins</h3>
              <table className="mt-2 w-full text-left text-[13px]">
                <thead className="sr-only">
                  <tr>
                    <th>Pin</th>
                    <th>Role</th>
                  </tr>
                </thead>
                <tbody>
                  {pins.map((p) => (
                    <tr key={p.id} className="border-t border-line">
                      <td className="py-2 pr-3 font-medium text-ink">{p.label}</td>
                      <td className="py-2 text-right text-ink-muted">{ROLE_LABEL[p.role] || p.role}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {def.docs?.url ? (
            <a href={def.docs.url} target="_blank" rel="noreferrer noopener" className={`${btnLine} mt-7 h-10`}>
              Reference documentation
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : null}
        </div>
      </aside>
    </div>
  );
}

function PartTile({ def, thumbs, onOpen }) {
  return (
    <button
      type="button"
      onClick={(e) => onOpen(def, e.currentTarget)}
      aria-haspopup="dialog"
      className={`flex h-full flex-col rounded-2xl border border-line bg-surface p-2.5 text-left transition-colors hover:border-[#b9c5d6] ${focusLight}`}
    >
      <span className="flex aspect-[4/3] w-full items-center justify-center rounded-xl bg-bench">
        <PartPicture def={def} thumbs={thumbs} size={96} />
      </span>
      <span className="mt-3 line-clamp-2 px-1.5 text-[14px] font-semibold leading-snug text-ink">{def.name}</span>
      <span className="mt-1 line-clamp-2 px-1.5 text-[12.5px] leading-relaxed text-ink-body">{def.description}</span>
      <span className="mt-auto flex items-center justify-between gap-2 px-1.5 pb-1 pt-3 text-[12px] text-ink-muted">
        <SupportTag support={partSupport(def.type)} />
        <span className="tabular-nums">{pinCount(def)}</span>
      </span>
    </button>
  );
}

/** Reference for every part in WireLab: what it does, how it simulates, its pins and notes. */
export default function LabComponentsExperience() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [runsOnly, setRunsOnly] = useState(false);
  const [open, setOpen] = useState(null);
  const opener = useRef(null);
  const [webgl] = useState(hasWebGL);
  const thumbs = useLabThumbs(webgl);
  const cats = useMemo(() => listComponentsByCategory(), []);
  const all = useMemo(() => cats.flatMap((c) => c.items), [cats]);
  const runCount = useMemo(() => all.filter((d) => partSupport(d.type).id === "runs").length, [all]);
  const query = q.trim().toLowerCase();

  const shown = cats
    .filter((c) => cat === "all" || c.id === cat)
    .map((c) => ({
      ...c,
      items: c.items.filter((d) => (!query || `${d.name} ${d.description} ${d.type}`.toLowerCase().includes(query)) && (!runsOnly || partSupport(d.type).id === "runs"))
    }))
    .filter((c) => c.items.length);
  const shownCount = shown.reduce((n, c) => n + c.items.length, 0);

  const openPart = (def, el) => {
    opener.current = el;
    setOpen(def);
  };
  const closePart = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-bench font-brand text-ink stretch-normal">
      <BoardBand>
        <div className="grid gap-6 pb-7 pt-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-end lg:pt-12">
          <div>
            <h1 className="text-[36px] font-bold leading-[1.02] tracking-[-0.025em] text-silk stretch-expanded sm:text-[46px]">Parts library</h1>
            <p className="mt-4 max-w-[40rem] text-[15.5px] leading-[1.65] text-silk-muted">
              {all.length} parts you can place, wire and check. {runCount} of them work with your sketch when you press Start; the rest have their voltages and currents estimated.
            </p>
          </div>
          <div className="relative">
            <LabIcon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-silk-muted" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search parts, like servo or I²C"
              aria-label="Search parts"
              className="h-11 w-full rounded-xl border border-white/15 bg-white/[0.06] pl-10 pr-3 text-[14px] text-silk placeholder:text-silk-muted/80 focus:border-trace focus:outline-none focus:ring-1 focus:ring-trace"
            />
          </div>
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-6 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Category">
          {[{ id: "all", label: "All", count: all.length }, ...COMPONENT_CATEGORIES.map((c) => ({ ...c, count: cats.find((x) => x.id === c.id)?.items.length || 0 }))].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCat(c.id)}
              aria-pressed={cat === c.id}
              className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] transition-colors ${focusDark} ${cat === c.id ? "bg-trace font-semibold text-mask" : "border border-white/15 text-silk-muted hover:border-white/30 hover:text-silk"}`}
            >
              {c.label}
              <span className={`tabular-nums ${cat === c.id ? "text-mask/70" : "text-silk-muted/80"}`}>{c.count}</span>
            </button>
          ))}
        </div>
      </BoardBand>

      <main className="mx-auto w-full max-w-[1200px] px-4 pb-20 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line py-4 text-[13px] text-ink-body">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <SupportTag support={partSupport("led")} />
            <SupportTag support={partSupport("resistor")} />
            <SupportTag support={partSupport("breadboard-full")} />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2.5">
            <input type="checkbox" checked={runsOnly} onChange={(e) => setRunsOnly(e.target.checked)} className="peer sr-only" />
            <span className="relative h-5 w-9 rounded-full bg-line transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-trace-ink peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-trace-ink peer-focus-visible:ring-offset-2" aria-hidden />
            Only parts that run with your sketch
          </label>
        </div>

        {!shownCount ? (
          <div className="mx-auto max-w-md py-20 text-center">
            <p className="text-[16px] font-semibold text-ink">No parts match{query ? ` “${q.trim()}”` : ""}.</p>
            <p className="mt-1.5 text-[14px] text-ink-body">Try another name, or look in all categories.</p>
            <button
              type="button"
              onClick={() => {
                setQ("");
                setCat("all");
                setRunsOnly(false);
              }}
              className={`${btnLine} mt-5 h-9`}
            >
              Show all parts
            </button>
          </div>
        ) : null}

        {shown.map((c) => (
          <section key={c.id} className="pt-10" aria-labelledby={`wl-cat-${c.id}`}>
            <div className="flex items-baseline gap-3">
              <h2 id={`wl-cat-${c.id}`} className="text-[20px] font-bold leading-tight tracking-[-0.01em] text-ink stretch-wide">
                {c.label}
              </h2>
              <span className="text-[14px] tabular-nums text-ink-muted">{c.items.length}</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {c.items.map((d) => (
                <PartTile key={d.type} def={d} thumbs={thumbs} onOpen={openPart} />
              ))}
            </div>
          </section>
        ))}

        {(cat === "all" || cat === "microcontrollers") && !query && !runsOnly ? (
          <section className="pt-14" aria-labelledby="wl-boards">
            <h2 id="wl-boards" className="text-[20px] font-bold leading-tight tracking-[-0.01em] text-ink stretch-wide">
              Board profiles
            </h2>
            <p className="mt-1.5 text-[14px] text-ink-body">The limits WireLab checks your wiring against, and the board each sketch is compiled for.</p>
            <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-surface">
              <table className="w-full min-w-[640px] text-left text-[13.5px]">
                <thead className="border-b border-line bg-bench/70 text-[12.5px] text-ink-muted">
                  <tr>
                    <th className="px-5 py-3 font-medium">Board</th>
                    <th className="px-5 py-3 font-medium">Logic</th>
                    <th className="px-5 py-3 font-medium">Max on a pin</th>
                    <th className="px-5 py-3 font-medium">I²C (SDA / SCL)</th>
                    <th className="px-5 py-3 font-medium">Serial default</th>
                    <th className="px-5 py-3 font-medium">Arduino board id</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {LAB_BOARDS.map((b) => (
                    <tr key={b.id}>
                      <td className="px-5 py-3.5 font-semibold text-ink">{b.name}</td>
                      <td className="px-5 py-3.5 tabular-nums text-ink-body">{b.logicVoltage} V</td>
                      <td className="px-5 py-3.5 tabular-nums text-ink-body">{b.absoluteMaxInput} V</td>
                      <td className="px-5 py-3.5 text-ink-body">
                        {b.i2c.sda} / {b.i2c.scl}
                      </td>
                      <td className="px-5 py-3.5 tabular-nums text-ink-body">{b.serial.defaultBaud} baud</td>
                      <td className="px-5 py-3.5 font-mono text-[12.5px] text-ink-body">{b.build.fqbn}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </main>

      {open ? <PartSheet def={open} category={cats.find((c) => c.items.includes(open))?.label} thumbs={thumbs} onClose={closePart} /> : null}
    </div>
  );
}
