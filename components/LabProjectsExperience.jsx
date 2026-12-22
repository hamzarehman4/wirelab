"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_BOARD_ID, LAB_BOARDS, getBoardProfile, isPausedBoard } from "../lib/boards";
import { LAB_LIMITS } from "../lib/constants";
import { getComponentDef } from "../lib/components";
import { STARTERS, starterFits } from "../lib/templates";
import { TRACKS } from "../lib/learn/index";
import { LabMark, LabWordmark } from "./LabMark";
import { PartThumb } from "./PartArt";
import { labFetch } from "./labApi";
import { LabIcon, LabToast, Modal, Spinner, btn, btnPrimary, input, label as labelCls, timeAgo } from "./labUi";

/** The top bar: name, Projects | Parts library, the page's own action. */
export function LabSubnav({ action }) {
  const pathname = usePathname();
  const items = [
    { href: "/", label: "Projects" },
    { href: "/parts", label: "Parts library" }
  ];
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <Link href="/" className="flex shrink-0 items-center gap-2 py-2.5 sm:mr-2" aria-label="WireLab home">
        <LabMark size={22} />
        <LabWordmark className="hidden text-[15px] sm:inline" />
      </Link>
      <nav className="flex gap-1" aria-label="WireLab">
        {items.map((it) => {
          const active = pathname === it.href;
          return (
            <Link
              key={it.href}
              href={it.href}
              aria-current={active ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 px-2 py-3 text-[13px] ${active ? "border-slate-900 font-semibold text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
            >
              {it.label}
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-3">
        {action}
      </div>
    </div>
  );
}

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

  return (
    <Modal
      title="New project"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={`${btn} h-9`}>
            Cancel
          </button>
          <button type="submit" form="lab-new-project" disabled={busy} className={`${btnPrimary} h-9`}>
            {busy ? <Spinner className="h-3.5 w-3.5" /> : null}
            Create project
          </button>
        </>
      }
    >
      <form id="lab-new-project" onSubmit={create} className="space-y-4">
        <div>
          <label htmlFor="lab-name" className={labelCls}>
            Name
          </label>
          <input id="lab-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={LAB_LIMITS.nameLength} placeholder={STARTERS.find((s) => s.id === starter && s.id !== "empty")?.label || "Untitled project"} className={input} />
        </div>
        <fieldset>
          <legend className={labelCls}>Board</legend>
          <div className="space-y-1.5">
            {LAB_BOARDS.map((b) => (
              <label key={b.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${board === b.id ? "border-slate-900 bg-slate-50" : "border-slate-200 hover:border-slate-300"}`}>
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
                <BoardThumb boardId={b.id} size={30} />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-slate-900">{b.name}</span>
                  <span className="block text-[12px] text-slate-500">
                    {b.logicVoltage} V logic{b.family === "esp32" ? " · Wi‑Fi + Bluetooth" : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className={labelCls}>Start with</legend>
          <div className="grid max-h-[22rem] gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
            {STARTERS.map((s) => {
              const fits = starterFits(s.id, board);
              return (
                <label
                  key={s.id}
                  className={`block rounded-lg border px-3 py-2 ${!fits ? "cursor-not-allowed border-slate-100 opacity-60" : starter === s.id ? "cursor-pointer border-slate-900 bg-slate-50" : "cursor-pointer border-slate-200 hover:border-slate-300"}`}
                  title={fits ? undefined : "Written for the Arduino Uno and Nano"}
                >
                  <input type="radio" name="starter" value={s.id} checked={starter === s.id} disabled={!fits} onChange={() => setStarter(s.id)} className="sr-only" />
                  <span className="block text-[13px] font-medium text-slate-900">{s.label}</span>
                  <span className="block text-[12px] text-slate-500">{fits ? s.description : "Uno or Nano only, for now"}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {error ? <p className="rounded-md bg-rose-50 px-2.5 py-2 text-[12.5px] text-rose-800">{error}</p> : null}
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
  return (
    <div className="relative flex flex-col rounded-xl border border-slate-200 bg-white transition hover:border-slate-300">
      <Link href={`/projects/${project.id}`} className="flex flex-1 items-start gap-3 p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
          <BoardThumb boardId={project.board} size={38} />
        </span>
        <span className="min-w-0 flex-1 pr-6">
          <span className="block truncate text-[14px] font-semibold text-slate-900">{project.name}</span>
          <span className="mt-0.5 block text-[12px] text-slate-500">
            {board?.name || project.board}
            {isPausedBoard(project.board) ? " (paused)" : ""} · edited {timeAgo(project.updatedAt)}
          </span>
          {project.description ? <span className="mt-1.5 line-clamp-2 block text-[12.5px] leading-relaxed text-slate-600">{project.description}</span> : null}
        </span>
      </Link>
      <div ref={menuRef} className="absolute right-2 top-2">
        <button type="button" onClick={() => setMenu((v) => !v)} disabled={busy} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={`More actions for ${project.name}`} aria-expanded={menu}>
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <LabIcon name="dots" className="h-4 w-4" strokeWidth={3} />}
        </button>
        {menu ? (
          <div className="absolute right-0 top-9 z-20 w-40 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            <button type="button" onClick={() => { setMenu(false); onDuplicate(project); }} className="block w-full px-3 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              Duplicate
            </button>
            <a href={`/api/projects/${project.id}/export`} download onClick={() => setMenu(false)} className="block w-full px-3 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              Download
            </a>
            <button type="button" onClick={() => { setMenu(false); onDelete(project); }} className="block w-full px-3 py-1.5 text-left text-[13px] text-rose-600 hover:bg-rose-50">
              Delete
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Guided projects: pick one, it opens with the Guide tab, its steps checked as you build. */
function LearnSection({ projects, onToast }) {
  const router = useRouter();
  const [track, setTrack] = useState("beginner");
  const [board, setBoard] = useState("arduino-uno");
  const [busy, setBusy] = useState("");
  const list = TRACKS.find((t) => t.id === track)?.projects || [];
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
    <section className="mt-6" aria-label="Guided projects" data-learn>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-[14px] font-semibold text-slate-900">Guided projects</h2>
        <div className="flex overflow-hidden rounded-md border border-slate-200 text-[12px]" role="tablist" aria-label="Track">
          {TRACKS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={track === t.id} onClick={() => setTrack(t.id)} className={`h-7 px-2.5 ${track === t.id ? "bg-slate-900 font-semibold text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`} data-track={t.id}>
              {t.label} · {t.projects.length}
            </button>
          ))}
        </div>
        <span className="text-[12px] text-slate-500">{TRACKS.find((t) => t.id === track)?.hint}</span>
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-slate-500">
          Board
          <select value={board} onChange={(e) => setBoard(e.target.value)} className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-[12px] text-slate-700">
            <option value="arduino-uno">Arduino Uno</option>
            <option value="arduino-nano">Arduino Nano</option>
          </select>
        </label>
      </div>
      <ol className="mt-2.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((g) => {
          const own = mine.get(g.id);
          const parts = g.parts.reduce((n, p) => n + p[1], 0);
          return (
            <li key={g.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-3.5" data-guided-card={g.id}>
              <span className="flex items-baseline gap-2">
                <span className="text-[12px] font-semibold tabular-nums text-slate-400">{g.n}</span>
                <span className="min-w-0 flex-1 text-[13.5px] font-semibold text-slate-900">{g.title}</span>
                {own?.guide.completed ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-emerald-700">
                    <LabIcon name="check" className="h-3.5 w-3.5" strokeWidth={2.5} />
                    Done
                  </span>
                ) : null}
              </span>
              <span className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-slate-600">{g.goal}</span>
              <span className="mt-auto flex items-center gap-2 pt-2.5">
                <span className="text-[11.5px] text-slate-500">
                  about {g.minutes} min · {parts} part{parts === 1 ? "" : "s"}
                </span>
                <span className="ml-auto flex gap-1.5">
                  {own ? (
                    <Link href={`/projects/${own.id}`} className={`${own.guide.completed ? btn : btnPrimary} h-7`}>
                      {own.guide.completed ? "Open" : "Continue"}
                    </Link>
                  ) : null}
                  <button type="button" onClick={() => void start(g.id)} disabled={Boolean(busy)} className={`${own ? btn : btnPrimary} h-7`} title={own ? "Start this project again, in a new copy" : undefined}>
                    {busy === g.id ? <Spinner className="h-3.5 w-3.5" /> : null}
                    {own ? "Start again" : "Start"}
                  </button>
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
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
      <label className={`${btn} h-8 shrink-0 cursor-pointer whitespace-nowrap focus-within:ring-2 focus-within:ring-slate-400 ${projects ? "" : "pointer-events-none opacity-50"}`} title="Open a project file (.lab.json)">
        <LabIcon name="upload" className="h-3.5 w-3.5" />
        Import
        <input type="file" accept=".json,application/json" onChange={importFile} disabled={!projects} className="sr-only" data-import />
      </label>
      <button type="button" onClick={() => setCreating(true)} disabled={!projects} className={`${btnPrimary} h-8 shrink-0 whitespace-nowrap`}>
        <LabIcon name="plus" className="h-3.5 w-3.5" />
        New project
      </button>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-50">
      <LabSubnav action={actions} />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto w-full max-w-6xl">
          {error ? (
            <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-5 text-center">
              <p className="text-[14px] text-slate-800">{error.message}</p>
              <button type="button" onClick={() => void load()} className={`${btn} mt-3 h-9`}>
                Try again
              </button>
            </div>
          ) : !projects ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200/60" />
              ))}
            </div>
          ) : !projects.length ? (
            <div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-[16px] font-semibold text-slate-900">Build a circuit, write its code, and check it before you wire real parts</h2>
                <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-slate-600">
                  Place an Arduino Uno or Nano on a breadboard, add LEDs, buttons, sensors and motors, and draw the wires. The Lab checks the wiring for common mistakes and the code editor holds your sketch. Press Start to run an Uno or Nano sketch on screen with its sensors and displays.
                </p>
                <h3 className="mt-4 text-[12px] font-semibold text-slate-500">Start from an example</h3>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    ["arduino-uno", "blink"],
                    ["arduino-uno", "button-led"],
                    ["arduino-uno", "traffic-light"],
                    ["arduino-nano", "blink"]
                  ].map(([b, s]) => {
                    const key = `${b}:${s}`;
                    return (
                      <button key={key} type="button" disabled={Boolean(quickBusy)} onClick={() => quickStart(b, s)} className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-left hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60">
                        <BoardThumb boardId={b} size={30} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium text-slate-900">{STARTERS.find((x) => x.id === s)?.label}</span>
                          <span className="block text-[12px] text-slate-500">{getBoardProfile(b)?.name}</span>
                        </span>
                        {quickBusy === key ? <Spinner className="h-3.5 w-3.5" /> : null}
                      </button>
                    );
                  })}
                </div>
                <button type="button" onClick={() => setCreating(true)} className={`${btn} mt-3 h-9`}>
                  Or start an empty project
                </button>
              </div>
            </div>
          ) : (
            <section aria-label="Your projects">
              <h2 className="mb-2 text-[14px] font-semibold text-slate-900">
                Your projects <span className="font-normal text-slate-500">· {projects.length}</span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {projects.map((p) => (
                  <ProjectCard key={p.id} project={p} busy={busyId === p.id} onDuplicate={duplicate} onDelete={remove} />
                ))}
              </div>
            </section>
          )}

          {projects ? <LearnSection projects={projects} onToast={setToast} /> : null}

          {projects ? (
            <div className="mt-6">
              <button type="button" onClick={() => setShowDeleted((v) => !v)} className="text-[12.5px] font-medium text-slate-500 hover:text-slate-800" aria-expanded={showDeleted}>
                {showDeleted ? "Hide recently deleted" : "Recently deleted"}
              </button>
              {showDeleted ? (
                <div className="mt-2 rounded-xl border border-slate-200 bg-white">
                  <p className="border-b border-slate-100 px-4 py-2 text-[12px] text-slate-500">Deleted projects are removed for good after 30 days.</p>
                  {!deleted ? (
                    <p className="px-4 py-3 text-[13px] text-slate-500">Loading…</p>
                  ) : !deleted.length ? (
                    <p className="px-4 py-3 text-[13px] text-slate-500">Nothing here.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {deleted.map((p) => (
                        <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-medium text-slate-800">{p.name}</span>
                            <span className="block text-[12px] text-slate-500">Deleted {timeAgo(p.deletedAt)}</span>
                          </span>
                          <button type="button" onClick={() => void restore(p.id)} className={`${btn} h-8 shrink-0`}>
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
        </div>
      </div>
      {creating ? <NewProjectDialog onClose={() => setCreating(false)} onCreated={(p) => router.push(`/projects/${p.id}`)} /> : null}
      <LabToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
