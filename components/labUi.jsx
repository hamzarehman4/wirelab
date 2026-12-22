"use client";

import { useEffect, useRef } from "react";

/** Small shared pieces for the WireLab screens. Colours come from the theme (app/globals.css). */

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export const btn =
  `inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-surface px-3 text-[13px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;
export const btnPrimary =
  `inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 text-[13px] font-semibold text-surface transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;
export const btnDanger =
  `inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 text-[13px] font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;
export const iconBtn =
  `inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${focus}`;
export const input =
  "h-9 w-full rounded-lg border border-slate-200 bg-surface px-2.5 text-[13px] text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent";
export const label = "mb-1 block text-[12px] font-medium text-slate-600";

const PATHS = {
  back: "M15 18l-6-6 6-6",
  undo: "M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11",
  redo: "M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13",
  rotate: "M21 12a9 9 0 11-3-6.7L21 8M21 3v5h-5",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  history: "M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 3",
  close: "M18 6L6 18M6 6l12 12",
  copy: "M8 8h12v12H8zM4 16V4h12",
  download: "M12 3v12M7 10l5 5 5-5M5 21h14",
  upload: "M12 16V4M7 9l5-5 5 5M5 21h14",
  panelLeft: "M3 4h18v16H3zM9 4v16",
  panelRight: "M3 4h18v16H3zM15 4v16",
  panelBottom: "M3 4h18v16H3zM3 15h18",
  send: "M4 12l16-8-6 16-2-7-8-1z",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.3-4.3",
  check: "M5 13l4 4L19 7",
  alert: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  info: "M12 16v-4M12 8h.01M12 22a10 10 0 100-20 10 10 0 000 20z",
  plug: "M9 2v6M15 2v6M6 8h12v4a6 6 0 01-12 0zM12 18v4",
  file: "M14 3H6v18h12V7zM14 3v4h4",
  stop: "M6 6h12v12H6z",
  play: "M7 4l13 8-13 8z",
  chevronDown: "M6 9l6 6 6-6",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  sparkle: "M10 4l1.8 5.2L17 11l-5.2 1.8L10 18l-1.8-5.2L3 11l5.2-1.8zM18.5 3v4M16.5 5h4M19 17v4M17 19h4",
  meter: "M7 3h10a1 1 0 011 1v16a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM9 6h6v4H9zM12 18a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3 3 0 100-6 3 3 0 000 6z",
  hand: "M5 3l14 8-6 1.5L10 19z",
  book: "M4 19V5a2 2 0 012-2h14v14H6a2 2 0 00-2 2zm0 0a2 2 0 002 2h14v-4",
  print: "M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z",
  clock: "M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  sun: "M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  chat: "M4 5h16v11H9l-5 4z",
  target: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 15a3 3 0 100-6 3 3 0 000 6z",
  chevronUp: "M6 15l6-6 6 6",
  resistor: "M2 12h4l2-4 3 8 3-8 3 8 2-4h3"
};

export function LabIcon({ name, className = "h-4 w-4", strokeWidth = 1.8 }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

export function Spinner({ className = "h-4 w-4" }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** A centred dialog. Esc and the backdrop close it unless `busy`. */
export function Modal({ title, onClose, children, footer, size = "max-w-md", busy = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    ref.current?.querySelector("input, textarea, select, button")?.focus();
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, busy]);
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0d1729]/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[90vh] w-full flex-col rounded-xl border border-slate-200 bg-surface shadow-xl ${size}`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} className={iconBtn} aria-label="Close">
            <LabIcon name="close" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer ? <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

/** Bottom toast with an optional action (e.g. Undo). */
export function LabToast({ toast, onDismiss, style = undefined }) {
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(onDismiss, toast.action ? 7000 : 4500);
    return () => clearTimeout(t);
  }, [toast, onDismiss]);
  if (!toast) return null;
  const tone =
    toast.variant === "error" ? "border-rose-200 bg-rose-50 text-rose-950" : toast.variant === "warning" ? "border-amber-200 bg-amber-50 text-amber-950" : "border-slate-200 bg-surface text-slate-800";
  return (
    <div role="status" aria-live="polite" style={style} className={`fixed bottom-5 right-5 z-[80] flex max-w-[min(92vw,26rem)] items-center gap-3 rounded-xl border px-4 py-2.5 shadow-lg ${tone}`}>
      <p className="text-[13px] leading-snug">{toast.message}</p>
      {toast.action ? (
        <button
          type="button"
          onClick={() => {
            toast.action.run();
            onDismiss();
          }}
          className="shrink-0 rounded-md px-2 py-1 text-[13px] font-semibold text-slate-900 underline underline-offset-2 hover:bg-slate-100"
        >
          {toast.action.label}
        </button>
      ) : null}
      <button type="button" onClick={onDismiss} className="shrink-0 text-slate-400 hover:text-slate-700" aria-label="Dismiss">
        <LabIcon name="close" className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** "5 min ago" style time. */
export function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return new Date(t).toLocaleDateString();
}

/** True when this browser can draw WebGL (the 3D bench needs it). */
export function hasWebGL() {
  if (typeof window === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    const gl = window.WebGLRenderingContext ? c.getContext("webgl2") || c.getContext("webgl") : null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); // only checking; give the context back
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** The key shortcuts use on this computer. */
export const modKey = () => (typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘" : "Ctrl");
