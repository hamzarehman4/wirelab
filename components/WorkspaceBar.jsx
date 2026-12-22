"use client";

import { useEffect, useRef, useState } from "react";
import { LAB_LIMITS } from "../lib/constants";
import { LAB_BOARDS, getBoardProfile, isPausedBoard } from "../lib/boards";
import { LabMark } from "./LabMark";
import { btnCyan, btnGhost, focusDark } from "./boardUi";
import { LabIcon, Spinner, modKey } from "./labUi";
import { LEVELS } from "./useLevel";
import { THEMES, setTheme, useTheme } from "./useTheme";

/**
 * The project's top bar: the same navy board band as the Projects and Parts pages, in one line.
 * What you do all the time is a button; the rest is under "More".
 */

const barIcon = `inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-silk-muted transition-colors hover:bg-white/10 hover:text-silk disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent ${focusDark}`;

/** Close a popover on a click elsewhere or Esc. */
export function useDismiss(open, onClose) {
  const ref = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const down = (e) => !ref.current?.contains(e.target) && close.current();
    const key = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return ref;
}

function SaveStatus({ state, error, onRetry }) {
  const text = {
    saved: "Saved",
    dirty: "Unsaved changes",
    saving: "Saving…",
    offline: "Offline, will retry",
    error: "Not saved",
    conflict: "Not saved: changed elsewhere"
  }[state] || "Saved";
  const bad = state === "error" || state === "conflict";
  return (
    <span className={`flex shrink-0 items-center gap-1.5 text-[12px] ${bad ? "text-[#ff9fb0]" : state === "offline" ? "text-[#fccb58]" : "text-silk-muted"}`} title={error || undefined} aria-live="polite">
      {state === "saving" ? <Spinner className="h-3 w-3" /> : state === "saved" ? <LabIcon name="check" className="hidden h-3.5 w-3.5 sm:block" /> : null}
      <span className={state === "saved" ? "hidden min-[1180px]:inline" : bad || state === "offline" ? "" : "hidden sm:inline"}>{text}</span>
      {state === "error" ? (
        <button type="button" onClick={onRetry} className={`rounded font-semibold text-silk underline underline-offset-2 ${focusDark}`}>
          Retry
        </button>
      ) : null}
    </span>
  );
}

function MenuItem({ icon, label, hint, onClick, ...rest }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40" {...rest}>
      <LabIcon name={icon} className="h-4 w-4 text-slate-500" />
      <span className="flex-1">{label}</span>
      {hint ? <span className="text-[11.5px] text-slate-500">{hint}</span> : null}
    </button>
  );
}

function Choice({ label, options, value, onChange, ...rest }) {
  return (
    <div className="px-2.5 py-1.5" {...rest}>
      <div className="mb-1 text-[12px] text-slate-500">{label}</div>
      <div className="flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label={label}>
        {options.map(([id, text, title]) => (
          <button
            key={id}
            type="button"
            title={title}
            aria-pressed={value === id}
            onClick={() => onChange(id)}
            className={`flex-1 rounded-md px-1.5 py-1 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${value === id ? "bg-surface font-semibold text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function MoreMenu({ history, onVersions, onSearch, onBuildSheet, onAi, onHelp, level, onLevel }) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const { choice } = useTheme();
  const pick = (fn) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="relative" ref={ref}>
      <button type="button" className={barIcon} onClick={() => setOpen((o) => !o)} aria-label="More" title="More" aria-expanded={open} data-more-menu>
        <LabIcon name="dots" strokeWidth={3} />
      </button>
      {open ? (
        <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-slate-200 bg-surface p-1.5 shadow-xl">
          {/* On a phone these have no room in the bar. */}
          <div className="sm:hidden">
            <MenuItem icon="undo" label="Undo" onClick={history.undo} disabled={!history.past} />
            <MenuItem icon="redo" label="Redo" onClick={history.redo} disabled={!history.future} />
            <MenuItem icon="history" label="Versions" onClick={pick(onVersions)} />
          </div>
          <MenuItem icon="search" label="Search parts and actions" hint={`${modKey()} K`} onClick={pick(onSearch)} />
          <MenuItem icon="print" label="Build it for real" onClick={pick(onBuildSheet)} />
          <MenuItem icon="sparkle" label="AI settings" onClick={pick(onAi)} data-ai-open />
          <MenuItem icon="book" label="How to wire, and shortcuts" onClick={pick(onHelp)} data-help-button />
          <div className="my-1 h-px bg-slate-200" />
          <Choice label="Theme" options={THEMES} value={choice} onChange={setTheme} data-theme-choice />
          <Choice label="Show me" options={LEVELS.map((l) => [l.id, l.label, l.hint])} value={level} onChange={onLevel} data-level-select />
        </div>
      ) : null}
    </div>
  );
}

function StartButton({ run }) {
  const [menu, setMenu] = useState(false);
  const ref = useDismiss(menu, () => setMenu(false));
  if (run.uploading)
    return (
      <button type="button" onClick={run.onCancelUpload} className={`${btnCyan} h-9`} data-upload-button="uploading" title={`${run.uploadDetail || "Uploading"}. Click to cancel.`}>
        <Spinner className="h-3.5 w-3.5" />
        Uploading {run.uploadPercent || 0}%
      </button>
    );
  if (run.busy || run.simOn) {
    const compiling = run.busy && !run.running;
    return (
      <button
        type="button"
        onClick={run.onStop}
        className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-silk px-3.5 text-[13.5px] font-semibold text-mask transition-colors hover:bg-white ${focusDark}`}
        data-run-button={compiling ? "compiling" : "stop"}
        title={run.running ? "Stop the sketch" : compiling ? "Cancel" : "Stop checking the circuit"}
      >
        {compiling ? <Spinner className="h-3.5 w-3.5" /> : <LabIcon name="stop" className="h-3.5 w-3.5" />}
        {compiling ? "Compiling…" : "Stop"}
      </button>
    );
  }
  const item = "block w-full rounded-lg px-2.5 py-2 text-left hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <div className="relative flex" ref={ref}>
      <button
        type="button"
        onClick={run.onStart}
        disabled={!run.canRun && !run.hasParts}
        className={`${btnCyan} h-9 rounded-r-none`}
        data-run-button={run.canRun ? "run" : "check"}
        title={run.canRun ? "Compile your sketch and run it on a virtual board: LEDs light, buttons work, Serial prints" : `Check the circuit: which LEDs light, what each pin reads. ${run.why}`}
      >
        <LabIcon name="play" className="h-3.5 w-3.5" />
        Start
      </button>
      <button type="button" onClick={() => setMenu((o) => !o)} className={`${btnCyan} h-9 rounded-l-none border-l border-mask/20 !px-1.5`} aria-label="More ways to start" aria-expanded={menu} data-start-more>
        <LabIcon name="chevronDown" className="h-3.5 w-3.5" />
      </button>
      {menu ? (
        <div className="absolute right-0 top-11 z-50 w-64 rounded-xl border border-slate-200 bg-surface p-1.5 shadow-xl">
          <button type="button" disabled={!run.canRun} onClick={() => { setMenu(false); run.onRun(); }} className={item} data-start-option="run">
            <span className="block text-[13px] font-medium text-slate-900">Run the sketch</span>
            <span className="block text-[12px] leading-snug text-slate-500">{run.canRun ? `On a virtual ${run.boardName}, with the circuit` : run.why}</span>
          </button>
          <button type="button" disabled={!run.hasParts} onClick={() => { setMenu(false); run.onCheck(); }} className={item} data-start-option="check">
            <span className="block text-[13px] font-medium text-slate-900">Check circuit only</span>
            <span className="block text-[12px] leading-snug text-slate-500">Estimate voltages without running the code</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

const VIEWS = [
  ["3d", "3D", "3D bench: real parts you can look around"],
  ["2d", "2D", "2D breadboard view"],
  ["schematic", "Schematic", "Schematic: the circuit as a diagram, drawn from your wiring (read-only)"]
];

export default function WorkspaceBar({ name, nameDraft, onNameDraft, onCommitName, onLeave, board, onBoard, save, checks, view, webgl, onView, history, onVersions, onSearch, onBuildSheet, onAi, onHelp, level, onLevel, run, upload }) {
  return (
    <header className="relative z-40 flex h-[52px] shrink-0 items-center gap-1 bg-mask px-2 text-silk sm:gap-2 sm:px-2.5" data-workspace-bar>
      <a href="/" onClick={onLeave} className={`flex h-9 shrink-0 items-center gap-1 rounded-lg pl-1 pr-1.5 text-silk-muted transition-colors hover:bg-white/10 hover:text-silk ${focusDark}`} title="All projects" aria-label="Back to all projects">
        <LabIcon name="back" />
        <LabMark size={24} tone="dark" />
      </a>
      <input
        value={nameDraft}
        onChange={(e) => onNameDraft(e.target.value)}
        onBlur={onCommitName}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            onNameDraft(name);
            e.currentTarget.blur();
          }
        }}
        maxLength={LAB_LIMITS.nameLength}
        className="hidden h-8 w-36 min-w-0 shrink truncate rounded-lg bg-transparent px-2 text-[14.5px] font-semibold text-silk hover:bg-white/[0.07] focus:bg-white/10 focus:outline-none focus:ring-2 focus:ring-trace sm:block xl:w-52"
        aria-label="Project name"
      />
      <select
        value={board}
        onChange={(e) => onBoard(e.target.value)}
        className="hidden h-8 shrink-0 rounded-lg border border-white/15 bg-mask px-2 text-[12.5px] text-silk hover:border-white/30 focus:outline-none focus:ring-2 focus:ring-trace md:block"
        aria-label="Target board"
        title="The board your code is written for"
      >
        {LAB_BOARDS.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
        {isPausedBoard(board) ? (
          <option value={board} disabled>
            {getBoardProfile(board)?.name} (paused)
          </option>
        ) : null}
      </select>
      <SaveStatus {...save} />

      <div className="mx-auto flex shrink-0 rounded-lg bg-mask-deep p-0.5 text-[12.5px]" role="group" aria-label="Bench view">
        {VIEWS.map(([id, label, title]) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            disabled={id === "3d" && !webgl}
            title={id === "3d" && !webgl ? "3D needs WebGL, which this browser has turned off" : title}
            onClick={() => onView(id)}
            className={`h-8 rounded-md px-2 transition-colors sm:px-3 disabled:cursor-not-allowed disabled:opacity-40 ${focusDark} ${view === id ? "bg-[#2b4170] font-semibold text-silk" : "text-silk-muted hover:text-silk"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={checks.onOpen}
        className={`hidden h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] transition-colors hover:bg-white/10 lg:flex ${focusDark} ${checks.errors ? "text-[#ff9fb0]" : checks.warnings ? "text-[#fccb58]" : "text-silk-muted hover:text-silk"}`}
        title="Open the wiring checks"
      >
        <LabIcon name={checks.errors || checks.warnings ? "alert" : "check"} className="h-3.5 w-3.5" />
        {checks.errors ? `${checks.errors} problem${checks.errors === 1 ? "" : "s"}` : checks.warnings ? `${checks.warnings} warning${checks.warnings === 1 ? "" : "s"}` : "Wiring looks OK"}
      </button>
      <div className="flex shrink-0 items-center">
        <button type="button" className={`${barIcon} max-sm:hidden`} onClick={history.undo} disabled={!history.past} title={history.past ? `Undo ${history.past} (Ctrl Z)` : "Undo (Ctrl Z)"} aria-label="Undo">
          <LabIcon name="undo" />
        </button>
        <button type="button" className={`${barIcon} max-sm:hidden`} onClick={history.redo} disabled={!history.future} title="Redo (Ctrl Y)" aria-label="Redo">
          <LabIcon name="redo" />
        </button>
        <button type="button" className={`${barIcon} max-sm:hidden`} onClick={onVersions} title="Saved versions" aria-label="Versions">
          <LabIcon name="history" />
        </button>
        <button type="button" className={`${barIcon} max-sm:hidden`} onClick={onSearch} title="Search parts and actions (Ctrl K or ⌘ K)" aria-label="Search parts and actions" data-search-button>
          <LabIcon name="search" />
        </button>
        <MoreMenu history={history} onVersions={onVersions} onSearch={onSearch} onBuildSheet={onBuildSheet} onAi={onAi} onHelp={onHelp} level={level} onLevel={onLevel} />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {!run.uploading ? (
          <button type="button" onClick={upload.onStart} disabled={upload.disabled} className={`${btnGhost} hidden h-9 sm:inline-flex`} data-upload-button="upload" title={upload.title}>
            <LabIcon name="upload" className="h-3.5 w-3.5" />
            Upload
          </button>
        ) : null}
        <StartButton run={run} />
      </div>
    </header>
  );
}
