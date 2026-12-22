"use client";

import { useEffect, useState } from "react";
import { WIRE_COLORS, WIRE_STYLES } from "../lib/constants";
import { LabIcon } from "./labUi";
import { useDismiss } from "./WorkspaceBar";

/** A card floating on the bench. */
export const benchCard = "rounded-xl border border-slate-200 bg-surface shadow-[0_6px_20px_-6px_rgba(8,18,40,0.35)]";
export const benchIcon = "inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

/**
 * Wire colour and type, and zoom. With a wire selected the colours edit that wire; otherwise they set
 * what the next wires will be ("Auto" colours by what they join: black ground, red supply).
 */
export default function BenchControls({ prefs, onPrefs, wire, onEditWire, onZoom, onFit, showWires }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open && !wire, () => setOpen(false));
  useEffect(() => {
    if (wire?.id) setOpen(false); // the selected wire has its own row
  }, [wire?.id]);
  const color = wire ? wire.color : prefs.color;
  const style = wire ? wire.style || "jumper" : prefs.style;
  const set = (patch) => (wire ? onEditWire(wire.id, patch) : onPrefs(patch));
  const hex = WIRE_COLORS.find((c) => c.id === color)?.hex;

  const choices = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="flex items-center gap-1.5">
        {!wire ? (
          <button
            type="button"
            aria-pressed={color === "auto"}
            onClick={() => set({ color: "auto" })}
            title="Pick colours for me: black for ground, red for supply, others for signals"
            className={`h-6 rounded-full px-2.5 text-[12px] ${color === "auto" ? "bg-slate-900 font-medium text-surface" : "bg-slate-100 text-slate-600 hover:text-slate-900"}`}
          >
            Auto
          </button>
        ) : null}
        {WIRE_COLORS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-label={`${c.label} wire`}
            aria-pressed={color === c.id}
            title={c.label}
            onClick={() => set({ color: c.id })}
            className={`h-5 w-5 rounded-full ${color === c.id ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : "ring-1 ring-slate-300 hover:ring-slate-500"}`}
            style={{ background: c.hex }}
          />
        ))}
      </span>
      <span className="flex rounded-lg bg-slate-100 p-0.5">
        {WIRE_STYLES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={style === t.id}
            title={t.hint}
            onClick={() => set({ style: t.id })}
            className={`rounded-md px-2 py-0.5 text-[12px] ${style === t.id ? "bg-surface font-medium text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
          >
            {t.label}
          </button>
        ))}
      </span>
    </div>
  );

  return (
    <div ref={ref} className="pointer-events-auto relative w-fit max-w-full" data-bench-ui>
      {wire || open ? (
        <div className={`mb-1.5 w-fit max-w-full px-3 py-2 ${benchCard}`} role="group" aria-label={wire ? "Selected wire" : "New wires"}>
          <div className="mb-1.5 text-[12px] text-slate-500">{wire ? "This wire" : "New wires"}</div>
          {choices}
        </div>
      ) : null}
      <div className={`flex w-fit items-center p-1 ${benchCard}`}>
        {showWires ? (
          <>
            <button type="button" onClick={() => setOpen((o) => !o)} disabled={Boolean(wire)} aria-expanded={open || Boolean(wire)} title="Colour and type of new wires" className={`${benchIcon} w-auto gap-2 px-2.5 text-[12.5px]`}>
              <span
                className="h-3.5 w-3.5 rounded-full ring-1 ring-slate-300"
                style={{ background: hex || "conic-gradient(#dc2626 0 33%, #1f2937 0 66%, #16a34a 0)" }}
              />
              Wires
            </button>
            <span className="mx-0.5 h-5 w-px bg-slate-200" />
          </>
        ) : null}
        <button type="button" className={benchIcon} onClick={() => onZoom(1 / 1.2)} title="Zoom out (−)" aria-label="Zoom out">
          <LabIcon name="minus" />
        </button>
        <button type="button" className={benchIcon} onClick={() => onZoom(1.2)} title="Zoom in (+)" aria-label="Zoom in">
          <LabIcon name="plus" />
        </button>
        <button type="button" className={benchIcon} onClick={onFit} title="Fit everything in view (0)" aria-label="Fit everything in view">
          <LabIcon name="fit" />
        </button>
      </div>
    </div>
  );
}
