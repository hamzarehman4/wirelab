"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_BOARD_ID, LAB_BOARDS, getBoardProfile, isPausedBoard } from "../lib/boards";
import { LAB_LIMITS } from "../lib/constants";
import { getComponentDef } from "../lib/components";
import { STARTERS, starterFits } from "../lib/templates";
import { TRACKS } from "../lib/learn/index";
import BlinkBoard from "./BlinkBoard";
import { BoardBand, btnCyan, btnGhost, btnInk, btnLine, focusDark, focusLight } from "./boardUi";
import { PartThumb } from "./PartArt";
import { labFetch } from "./labApi";
import { LabIcon, LabToast, Modal, Spinner, input, label as labelCls, timeAgo } from "./labUi";

export { LabSubnav } from "./boardUi";

/** The examples offered on the board band, one click each. */
const EXAMPLES = [
  ["arduino-uno", "blink"],
  ["arduino-uno", "button-led"],
  ["arduino-uno", "traffic-light"],
  ["arduino-nano", "blink"]
];

function BoardThumb({ boardId, size = 34 }) {
  const def = getComponentDef(getBoardProfile(boardId)?.componentType);
  return def ? <PartThumb def={def} size={size} /> : null;
}

function NewProjectDialog({ onClose, onCreated }) {
  const [name, setName] = useState("");
  const [board, setBoard] = useState(DEFAULT_BOARD_ID);
  const [starter, setStarter] = useState("empty");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { project } = await labFetch("/api/projects", { method: "POST", body: { name: name.trim(), board, starter } });
      onCreated(project);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const choice = (on) => (on ? "border-mask bg-bench ring-1 ring-mask" : "border-line hover:border-[#b9c5d6]");

  return (
    <Modal
      title="New project"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={`${btnLine} h-9`}>
            Cancel
          </button>
          <button type="submit" form="lab-new-project" disabled={busy} className={`${btnInk} h-9`}>
            {busy ? <Spinner className="h-3.5 w-3.5" /> : null}
            Create project
          </button>
        </>
      }
    >
      <form id="lab-new-project" onSubmit={create} className="space-y-5">
        <div>
          <label htmlFor="lab-name" className={labelCls}>
            Name
          </label>
          <input id="lab-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={LAB_LIMITS.nameLength} placeholder={STARTERS.find((s) => s.id === starter && s.id !== "empty")?.label || "Untitled project"} className={input} />
        </div>
        <fieldset>
          <legend className={labelCls}>Board</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {LAB_BOARDS.map((b) => (
              <label key={b.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-trace-ink ${choice(board === b.id)}`}>
                <input
                  type="radio"
                  name="board"
                  value={b.id}
                  checked={board === b.id}
                  onChange={() => {
                    setBoard(b.id);
                    if (!starterFits(starter, b.id)) setStarter("empty");
                  }}
                  className="sr-only"
                />
                <BoardThumb boardId={b.id} size={32} />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-ink">{b.name}</span>
                  <span className="block text-[12px] text-ink-muted">
                    {b.logicVoltage} V logic{b.family === "esp32" ? ", Wi‑Fi and Bluetooth" : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className={labelCls}>Start with</legend>
          <div className="grid max-h-[22rem] gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
            {STARTERS.map((s) => {
              const fits = starterFits(s.id, board);
              return (
                <label
                  key={s.id}
                  className={`block rounded-xl border px-3 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-trace-ink ${!fits ? "cursor-not-allowed border-line opacity-55" : `cursor-pointer ${choice(starter === s.id)}`}`}
                  title={fits ? undefined : "Written for the Arduino Uno and Nano"}
                >
                  <input type="radio" name="starter" value={s.id} checked={starter === s.id} disabled={!fits} onChange={() => setStarter(s.id)} className="sr-only" />
                  <span className="block text-[13.5px] font-semibold text-ink">{s.label}</span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-ink-muted">{fits ? s.description : "Uno or Nano only, for now"}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-800">{error}</p> : null}
      </form>
    </Modal>
  );
}

function ProjectCard({ project, onDuplicate, onDelete, busy }) {
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menu) return undefined;
    const close = (e) => !menuRef.current?.contains(e.target) && setMenu(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menu]);
  const board = getBoardProfile(project.board);
  const item = "block w-full px-3.5 py-2 text-left text-[13px] transition-colors focus-visible:bg-bench focus-visible:outline-none";
  return (
    <article className="relative flex rounded-2xl border border-line bg-surface transition-colors hover:border-[#b9c5d6]">
      <Link href={`/projects/${project.id}`} className={`flex flex-1 items-start gap-4 rounded-2xl p-4 pr-12 ${focusLight}`}>
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-bench ring-1 ring-inset ring-line">
          <BoardThumb boardId={project.board} size={46} />
        </span>
        <span className="min-w-0 flex-1 pt-0.5">
          <span className="block truncate text-[15.5px] font-semibold leading-snug text-ink">{project.name}</span>
          <span className="mt-0.5 block text-[13px] text-ink-body">
            {board?.name || project.board}
            {isPausedBoard(project.board) ? " (paused)" : ""}
          </span>
          {project.description ? <span className="mt-1.5 line-clamp-2 block text-[13px] leading-relaxed text-ink-body">{project.description}</span> : null}
          <span className="mt-1.5 block text-[12.5px] text-ink-muted">Edited {timeAgo(project.updatedAt)}</span>
        </span>
      </Link>
      <div ref={menuRef} className="absolute right-2.5 top-2.5">
        <button
          type="button"
          onClick={() => setMenu((v) => !v)}
          disabled={busy}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-bench hover:text-ink ${focusLight}`}
          aria-label={`More actions for ${project.name}`}
          aria-expanded={menu}
        >
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <LabIcon name="dots" className="h-4 w-4" strokeWidth={3} />}
        </button>
        {menu ? (
          <div className="absolute right-0 top-9 z-20 w-44 overflow-hidden rounded-xl border border-line bg-surface py-1.5 shadow-[0_12px_32px_-12px_rgba(20,33,60,0.35)]">
            <button type="button" onClick={() => { setMenu(false); onDuplicate(project); }} className={`${item} text-ink hover:bg-bench`}>
              Duplicate
            </button>
            <a href={`/api/projects/${project.id}/export`} download onClick={() => setMenu(false)} className={`${item} text-ink hover:bg-bench`}>
              Download
            </a>
            <div className="my-1.5 h-px bg-line" />
            <button type="button" onClick={() => { setMenu(false); onDelete(project); }} className={`${item} text-rose-700 hover:bg-rose-50`}>
              Delete
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

/** A guided project's place in its track: a via, filled once the project is done. */
function Via({ n, state }) {
  if (state === "done") {
    return (
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-trace-ink text-surface" title="Done">
        <LabIcon name="check" className="h-4 w-4" strokeWidth={2.6} />
        <span className="sr-only">Done</span>
      </span>
    );
  }
  return (
    <span
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums ${state === "started" ? "text-trace-ink ring-2 ring-inset ring-trace-ink" : "text-ink-muted ring-1 ring-inset ring-line"}`}
      title={state === "started" ? "Started" : undefined}
    >
      {n}
      {state === "started" ? <span className="sr-only">, started</span> : null}
    </span>
  );
}

/** Guided projects: pick one, it opens with the Guide tab, its steps checked as you build. */
function LearnSection({ projects, onToast }) {
  const router = useRouter();
  const [track, setTrack] = useState("beginner");
  const [board, setBoard] = useState("arduino-uno");
  const [busy, setBusy] = useState("");
  const current = TRACKS.find((t) => t.id === track);
  const list = current?.projects || [];
  // The latest project following each guide (the list comes newest first).
  const mine = new Map();
  for (const p of projects || []) if (p.guide?.id && !mine.has(p.guide.id)) mine.set(p.guide.id, p);

  const start = async (id) => {
    setBusy(id);
    try {
      const { project } = await labFetch("/api/projects", { method: "POST", body: { board, guide: id } });
      router.push(`/projects/${project.id}`);
    } catch (e) {
      onToast({ message: e.message, variant: "error" });
      setBusy("");
    }
  };

  return (
    <section className="pt-14" aria-labelledby="wl-guided" data-learn>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h2 id="wl-guided" className="text-[22px] font-bold leading-tight tracking-[-0.01em] text-ink stretch-wide">
            Guided projects
          </h2>
          <p className="mt-1.5 max-w-[52ch] text-[14px] leading-relaxed text-ink-body">{current?.hint}. Each project walks you through the build and checks every step as you go.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <div className="flex gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label="Track">
            {TRACKS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={track === t.id}
                onClick={() => setTrack(t.id)}
                data-track={t.id}
                className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] transition-colors ${focusLight} ${track === t.id ? "bg-mask font-semibold text-silk" : "text-ink-body hover:bg-bench hover:text-ink"}`}
              >
                {t.label}
                <span className={`tabular-nums ${track === t.id ? "text-silk-muted" : "text-ink-muted"}`}>{t.projects.length}</span>
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px] text-ink-body">
            Board
            <select value={board} onChange={(e) => setBoard(e.target.value)} className={`h-10 rounded-xl border border-line bg-surface px-2.5 text-[13px] font-medium text-ink ${focusLight}`}>
              <option value="arduino-uno">Arduino Uno</option>
              <option value="arduino-nano">Arduino Nano</option>
            </select>
          </label>
        </div>
      </div>
      <ol className="mt-6 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 xl:grid-cols-3">
        {list.map((g) => {
          const own = mine.get(g.id);
          const parts = g.parts.reduce((n, p) => n + p[1], 0);
          return (
            <li key={g.id} className="flex flex-col bg-surface p-5" data-guided-card={g.id}>
              <div className="flex items-start gap-3.5">
                <Via n={g.n} state={own?.guide.completed ? "done" : own ? "started" : "new"} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-[15px] font-semibold leading-snug text-ink">{g.title}</h3>
                  <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-ink-body">{g.goal}</p>
                </div>
              </div>
              <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-5 sm:pl-[46px]">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
                  <LabIcon name="clock" className="h-3.5 w-3.5" />
                  About {g.minutes} min
                </span>
                <span className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
                  <LabIcon name="resistor" className="h-3.5 w-3.5" />
                  {parts} part{parts === 1 ? "" : "s"}
                </span>
                <span className="ml-auto flex gap-2">
                  {own ? (
                    <Link href={`/projects/${own.id}`} className={`${own.guide.completed ? btnLine : btnInk} h-8`}>
                      {own.guide.completed ? "Open" : "Continue"}
                    </Link>
                  ) : null}
                  <button type="button" onClick={() => void start(g.id)} disabled={Boolean(busy)} className={`${own ? btnLine : btnInk} h-8`} title={own ? "Start this project again, in a new copy" : undefined}>
                    {busy === g.id ? <Spinner className="h-3.5 w-3.5" /> : null}
                    {own ? "Start again" : "Start"}
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The board band's examples: one click makes the project and opens it. */
function ExamplePads({ busy, onStart, onEmpty }) {
  return (
    <div className="pb-10 lg:pb-12">
      <h2 className="text-[13.5px] font-medium text-silk-muted">Start from an example</h2>
      <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        {EXAMPLES.map(([b, s]) => {
          const key = `${b}:${s}`;
          return (
            <button
              key={key}
              type="button"
              disabled={Boolean(busy)}
              onClick={() => onStart(b, s)}
              className={`flex items-center gap-3 rounded-xl border border-white/10 bg-mask-raised px-3 py-3 text-left transition-colors hover:border-trace/60 hover:bg-[#21345a] disabled:opacity-60 ${focusDark}`}
            >
              <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] sm:flex">
                <BoardThumb boardId={b} size={34} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-silk">{STARTERS.find((x) => x.id === s)?.label}</span>
                <span className="block truncate text-[12.5px] text-silk-muted">{getBoardProfile(b)?.name}</span>
              </span>
              {busy === key ? <Spinner className="h-4 w-4 text-trace" /> : null}
            </button>
          );
        })}
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={onEmpty}
          className={`flex items-center gap-3 rounded-xl border border-dashed border-white/20 px-3 py-3 text-left transition-colors hover:border-trace/60 disabled:opacity-60 ${focusDark}`}
        >
          <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/15 text-silk-muted sm:flex">
            <LabIcon name="plus" className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold text-silk">Empty project</span>
            <span className="block text-[12.5px] text-silk-muted">Your board, your parts</span>
          </span>
        </button>
      </div>
    </div>
  );
}

export default function LabProjectsExperience() {
  const router = useRouter();
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(null);
  const [creating, setCreating] = useState(false);
  const [quickBusy, setQuickBusy] = useState("");
  const [busyId, setBusyId] = useState("");
  const [toast, setToast] = useState(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [deleted, setDeleted] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await labFetch("/api/projects");
      setProjects(data.projects);
      setError(null);
    } catch (e) {
      setError({ message: e.message, status: e.status });
    }
  }, []);

  const loadDeleted = useCallback(async () => {
    try {
      const data = await labFetch("/api/projects?deleted=1");
      setDeleted(data.projects);
    } catch (e) {
      setToast({ message: e.message, variant: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (showDeleted) void loadDeleted();
  }, [showDeleted, loadDeleted]);

  const restore = useCallback(
    async (id) => {
      try {
        await labFetch("/api/projects", { method: "POST", body: { op: "restore", id } });
        setToast({ message: "Project restored." });
        await load();
        if (showDeleted) await loadDeleted();
      } catch (e) {
        setToast({ message: e.message, variant: "error" });
      }
    },
    [load, loadDeleted, showDeleted]
  );

  const remove = async (p) => {
    setBusyId(p.id);
    try {
      await labFetch(`/api/projects/${p.id}`, { method: "DELETE" });
      setProjects((list) => list.filter((x) => x.id !== p.id));
      setToast({ message: `Deleted "${p.name}". It stays in Recently deleted for 30 days.`, action: { label: "Undo", run: () => void restore(p.id) } });
      if (showDeleted) void loadDeleted();
    } catch (e) {
      setToast({ message: e.message, variant: "error" });
    } finally {
      setBusyId("");
    }
  };

  const duplicate = async (p) => {
    setBusyId(p.id);
    try {
      const { project } = await labFetch("/api/projects", { method: "POST", body: { op: "duplicate", id: p.id } });
      setProjects((list) => [project, ...list]);
      setToast({ message: `Made a copy: "${project.name}".` });
    } catch (e) {
      setToast({ message: e.message, variant: "error" });
    } finally {
      setBusyId("");
    }
  };

  /** Open a project file saved with Download. */
  const importFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      setToast({ message: "That isn't a WireLab project file.", variant: "error" });
      return;
    }
    try {
      const { project, dropped } = await labFetch("/api/projects", { method: "POST", body: { op: "import", file: data } });
      setProjects((list) => [project, ...list]);
      setToast({ message: dropped.length ? `Imported "${project.name}", without: ${dropped.join(" ")}` : `Imported "${project.name}".`, ...(dropped.length ? { variant: "warning" } : {}) });
    } catch (err) {
      setToast({ message: err.message, variant: "error" });
    }
  };

  const quickStart = async (board, starter) => {
    setQuickBusy(`${board}:${starter}`);
    try {
      const { project } = await labFetch("/api/projects", { method: "POST", body: { board, starter } });
      router.push(`/projects/${project.id}`);
    } catch (e) {
      setToast({ message: e.message, variant: "error" });
      setQuickBusy("");
    }
  };

  const actions = (
    <>
      <label className={`${btnGhost} h-9 shrink-0 cursor-pointer whitespace-nowrap focus-within:ring-2 focus-within:ring-trace ${projects ? "" : "pointer-events-none opacity-50"}`} title="Open a project file (.lab.json)">
        <LabIcon name="upload" className="h-4 w-4" />
        <span className="hidden sm:inline">Import</span>
        <input type="file" accept=".json,application/json" onChange={importFile} disabled={!projects} className="sr-only" aria-label="Import a project file" data-import />
      </label>
      <button type="button" onClick={() => setCreating(true)} disabled={!projects} className={`${btnCyan} h-9 shrink-0 whitespace-nowrap`} aria-label="New project">
        <LabIcon name="plus" className="h-4 w-4" strokeWidth={2.2} />
        <span className="hidden sm:inline">New project</span>
      </button>
    </>
  );

  const firstVisit = Boolean(projects && !projects.length);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-bench font-brand text-ink stretch-normal">
      <BoardBand action={actions}>
        <div className={`grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_440px] ${firstVisit ? "pb-10 pt-12 lg:pt-16" : "pb-8 pt-10 lg:pt-12"}`}>
          <div>
            <h1 className="text-[36px] font-bold leading-[1.02] tracking-[-0.025em] text-silk stretch-expanded sm:text-[48px] lg:text-[56px]">Wire it, code it, press Start.</h1>
            <p className="mt-5 max-w-[34rem] text-[15.5px] leading-[1.65] text-silk-muted">
              {firstVisit
                ? "Put an Arduino Uno or Nano on the breadboard, wire up LEDs, sensors and motors, and write the sketch. Press Start and it runs on an emulated chip while every part on the bench reacts. WireLab checks the wiring as you build."
                : "Your circuits run on an emulated chip, right here. When one works, upload the same sketch to the real board over USB."}
            </p>
          </div>
          <BlinkBoard className="hidden w-full lg:block" />
        </div>
        <ExamplePads busy={quickBusy} onStart={quickStart} onEmpty={() => setCreating(true)} />
      </BoardBand>

      <main className="mx-auto w-full max-w-[1200px] px-4 pb-20 sm:px-8">
        {error ? (
          <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-line bg-surface p-6 text-center">
            <p className="text-[14.5px] leading-relaxed text-ink">{error.message}</p>
            <button type="button" onClick={() => void load()} className={`${btnLine} mt-4 h-9`}>
              Try again
            </button>
          </div>
        ) : !projects ? (
          <div className="grid gap-3 pt-10 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[98px] animate-pulse rounded-2xl bg-line/60 motion-reduce:animate-none" />
            ))}
          </div>
        ) : projects.length ? (
          <section className="pt-10" aria-labelledby="wl-yours">
            <div className="flex items-baseline gap-3">
              <h2 id="wl-yours" className="text-[22px] font-bold leading-tight tracking-[-0.01em] text-ink stretch-wide">
                Your projects
              </h2>
              <span className="text-[14px] tabular-nums text-ink-muted">{projects.length}</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {projects.map((p) => (
                <ProjectCard key={p.id} project={p} busy={busyId === p.id} onDuplicate={duplicate} onDelete={remove} />
              ))}
            </div>
          </section>
        ) : null}

        {projects ? <LearnSection projects={projects} onToast={setToast} /> : null}

        {projects ? (
          <div className="mt-12 border-t border-line pt-6">
            <button type="button" onClick={() => setShowDeleted((v) => !v)} className={`inline-flex items-center gap-1.5 rounded-md text-[13px] font-medium text-ink-body hover:text-ink ${focusLight}`} aria-expanded={showDeleted}>
              <LabIcon name="chevronDown" className={`h-4 w-4 transition-transform ${showDeleted ? "rotate-180" : ""}`} />
              {showDeleted ? "Hide recently deleted" : "Recently deleted"}
            </button>
            {showDeleted ? (
              <div className="mt-3 overflow-hidden rounded-2xl border border-line bg-surface">
                <p className="border-b border-line bg-bench/60 px-5 py-2.5 text-[12.5px] text-ink-muted">Deleted projects are removed for good after 30 days.</p>
                {!deleted ? (
                  <p className="px-5 py-4 text-[13.5px] text-ink-muted">Loading…</p>
                ) : !deleted.length ? (
                  <p className="px-5 py-4 text-[13.5px] text-ink-muted">Nothing here.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {deleted.map((p) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <span className="min-w-0">
                          <span className="block truncate text-[13.5px] font-semibold text-ink">{p.name}</span>
                          <span className="block text-[12.5px] text-ink-muted">Deleted {timeAgo(p.deletedAt)}</span>
                        </span>
                        <button type="button" onClick={() => void restore(p.id)} className={`${btnLine} h-8 shrink-0`}>
                          Restore
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </main>
      {creating ? <NewProjectDialog onClose={() => setCreating(false)} onCreated={(p) => router.push(`/projects/${p.id}`)} /> : null}
      <LabToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
