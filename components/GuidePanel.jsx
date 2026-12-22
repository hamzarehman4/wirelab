"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CONCEPTS } from "../lib/learn/concepts";
import { TRACKS, evaluateGuide, guidedCode } from "../lib/learn/index";
import { makeQuery } from "../lib/learn/query";
import { RunLog } from "../lib/learn/watch";
import { getComponentDef } from "../lib/components";
import { LabIcon, Modal, Spinner, btn, btnPrimary } from "./labUi";

/** A concept card ("Why an LED needs a resistor"), with links to related cards. */
export function ConceptCard({ id, onClose }) {
  const [cur, setCur] = useState(id);
  useEffect(() => setCur(id), [id]);
  const c = CONCEPTS[cur];
  if (!c) return null;
  return (
    <Modal
      title={c.title}
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className={`${btn} h-9`}>
          Close
        </button>
      }
    >
      <div className="space-y-3 text-[13px] leading-relaxed text-slate-700" data-concept={cur}>
        <p className="font-medium text-slate-900">{c.summary}</p>
        {c.body.map((t, i) => (
          <p key={i}>{t}</p>
        ))}
        {c.formula ? <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[12.5px] text-slate-900">{c.formula}</p> : null}
        {c.example ? (
          <p>
            <span className="font-medium text-slate-900">Example: </span>
            {c.example}
          </p>
        ) : null}
        {c.related?.length ? (
          <div className="border-t border-slate-100 pt-3">
            <p className="mb-1.5 text-[12px] font-semibold text-slate-500">Related</p>
            <ConceptChips ids={c.related} onOpen={setCur} />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/** Small buttons that open concept cards. */
export function ConceptChips({ ids, onOpen }) {
  const list = (ids || []).filter((id) => CONCEPTS[id]);
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {list.map((id) => (
        <button key={id} type="button" onClick={() => onOpen(id)} className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 bg-surface px-2 text-[11.5px] text-slate-700 hover:border-slate-400" data-concept-chip={id}>
          <LabIcon name="book" className="h-3 w-3 text-slate-400" />
          {CONCEPTS[id].title}
        </button>
      ))}
    </div>
  );
}

/** "Learn why" under a wiring / code warning that has a concept card. */
export function LearnWhy({ concept, onOpen }) {
  if (!concept || !CONCEPTS[concept] || !onOpen) return null;
  return (
    <button type="button" onClick={() => onOpen(concept)} className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline" data-learn-why={concept}>
      <LabIcon name="book" className="h-3 w-3" />
      Learn why: {CONCEPTS[concept].title}
    </button>
  );
}

function StepMark({ status, n }) {
  if (status === "done")
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
        <LabIcon name="check" className="h-3 w-3" strokeWidth={3} />
      </span>
    );
  return <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${status === "current" ? "border-slate-900 bg-slate-900 text-surface" : "border-slate-300 text-slate-500"}`}>{n}</span>;
}

const KIND = { build: "Build", code: "Code", run: "Try it" };

/**
 * The Guide side tab: one guided project, its steps checked live against the bench and the sketch.
 * @param {{
 *   project: any; board: any; ev: { steps: any[]; current: number; complete: boolean };
 *   run: { status: string; canRun: boolean; why?: string | null; onStart: () => void };
 *   next: any; onUseCode: () => void; onShowMe: (result: any) => void; onConcept: (id: string) => void;
 *   onBuildSheet: () => void; onNext: () => void; nextBusy?: boolean; completedAt?: string | null;
 * }} props
 */
export default function GuidePanel({ project, board, ev, run, next, onUseCode, onShowMe, onConcept, onBuildSheet, onNext, nextBusy = false }) {
  const [open, setOpen] = useState(null);
  const current = ev.complete ? -1 : ev.current;
  // Follow the student: when the current step moves on, show it.
  useEffect(() => setOpen(null), [current]);
  const openIdx = open ?? current;
  const track = TRACKS.find((t) => t.id === project.track);
  const doneCount = ev.steps.filter((s) => s.result.ok).length;

  return (
    <div className="p-3" data-guide={project.id}>
      <p className="text-[11.5px] font-medium text-slate-500">
        {track?.label} · project {project.n} of {track?.projects.length} · about {project.minutes} min
      </p>
      <h2 className="mt-0.5 text-[15px] font-semibold text-slate-900">{project.title}</h2>
      <p className="mt-1 text-[12.5px] leading-relaxed text-slate-600">{project.goal}</p>

      <div className="mt-2.5 flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${(doneCount / ev.steps.length) * 100}%` }} />
        </div>
        <span className="text-[11.5px] tabular-nums text-slate-500" data-guide-progress={`${doneCount}/${ev.steps.length}`}>
          {doneCount} of {ev.steps.length} steps
        </span>
      </div>

      <details className="mt-3 rounded-md border border-slate-200">
        <summary className="cursor-pointer select-none px-2.5 py-1.5 text-[12.5px] font-medium text-slate-700">You need ({project.parts.reduce((n, p) => n + p[1], 0)} parts, plus the {board.name})</summary>
        <ul className="border-t border-slate-100 px-2.5 py-1.5 text-[12px] text-slate-600">
          {project.parts.map(([type, n, label]) => (
            <li key={`${type}-${label}`} className="flex gap-2 py-0.5">
              <span className="w-6 shrink-0 tabular-nums text-slate-400">{n}×</span>
              <span>{label || getComponentDef(type)?.name || type}</span>
            </li>
          ))}
        </ul>
      </details>

      <ol className="mt-3 space-y-1.5">
        {ev.steps.map((s, i) => {
          const status = s.result.ok ? "done" : i === current ? "current" : "todo";
          const expanded = i === openIdx;
          return (
            <li key={s.id} className={`rounded-md border ${expanded ? "border-slate-300 bg-surface" : "border-slate-200 bg-surface"}`} data-guide-step={s.id} data-status={status}>
              <button type="button" onClick={() => setOpen(expanded ? -2 : i)} className="flex w-full items-center gap-2 px-2.5 py-2 text-left" aria-expanded={expanded}>
                <StepMark status={status} n={i + 1} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[10.5px] font-medium text-slate-400">{KIND[s.kind]}</span>
                  <span className={`block text-[12.5px] leading-snug ${status === "todo" ? "text-slate-500" : "font-medium text-slate-900"}`}>{s.title}</span>
                </span>
              </button>
              {expanded ? <StepBody step={s} status={status} run={run} onUseCode={onUseCode} onShowMe={onShowMe} onConcept={onConcept} /> : null}
            </li>
          );
        })}
      </ol>

      {ev.complete ? (
        <section className="mt-3 rounded-md border border-emerald-200 bg-emerald-50/60 p-3" data-guide-complete>
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-emerald-900">
            <LabIcon name="check" className="h-4 w-4" strokeWidth={2.5} />
            Project complete
          </p>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-700">
            <span className="font-medium text-slate-900">Try next: </span>
            {project.challenge}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" onClick={onBuildSheet} className={`${btn} h-8`}>
              <LabIcon name="print" className="h-3.5 w-3.5" />
              Build it for real
            </button>
            {next ? (
              <button type="button" onClick={onNext} disabled={nextBusy} className={`${btnPrimary} h-8`}>
                {nextBusy ? <Spinner className="h-3.5 w-3.5" /> : null}
                Next: {next.title}
              </button>
            ) : null}
          </div>
        </section>
      ) : (
        <button type="button" onClick={onBuildSheet} className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-medium text-slate-600 hover:text-slate-900">
          <LabIcon name="print" className="h-3.5 w-3.5" />
          Build it for real: parts, wiring table and schematic
        </button>
      )}

      {project.concepts?.length ? (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <p className="mb-1.5 text-[12px] font-semibold text-slate-500">Ideas in this project</p>
          <ConceptChips ids={project.concepts} onOpen={onConcept} />
        </div>
      ) : null}
    </div>
  );
}

function StepBody({ step, status, run, onUseCode, onShowMe, onConcept }) {
  const r = step.result;
  const canShow = !r.ok && (r.parts?.length || r.pins?.length);
  return (
    <div className="space-y-2 border-t border-slate-100 px-2.5 pb-2.5 pt-2">
      {step.text?.map((t, i) => (
        <p key={i} className="text-[12.5px] leading-relaxed text-slate-700">
          {t}
        </p>
      ))}
      {step.table?.length ? (
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="text-left text-[11px] text-slate-500">
              <th className="border-b border-slate-200 py-1 pr-2 font-medium">From</th>
              <th className="border-b border-slate-200 py-1 font-medium">To</th>
            </tr>
          </thead>
          <tbody>
            {step.table.map(([a, b], i) => (
              <tr key={i} className="align-top">
                <td className="border-b border-slate-100 py-1 pr-2 text-slate-800">{a}</td>
                <td className="border-b border-slate-100 py-1 text-slate-800">{b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {step.kind === "code" ? (
        <div>
          <button type="button" onClick={onUseCode} className={`${r.ok ? btn : btnPrimary} h-8`} data-guide-use-code>
            Use this code…
          </button>
          <p className="mt-1 text-[11.5px] text-slate-500">Written for the pins you wired. It opens as a change you review before anything in your sketch is replaced.</p>
        </div>
      ) : null}

      {step.kind === "run" && !r.ok && r.idle ? (
        run.status === "compiling" ? (
          <p className="flex items-center gap-2 text-[12px] text-slate-600">
            <Spinner className="h-3.5 w-3.5" />
            Compiling your sketch…
          </p>
        ) : run.canRun ? (
          <button type="button" onClick={run.onStart} className={`${btnPrimary} h-8`} data-guide-start>
            <LabIcon name="play" className="h-3.5 w-3.5" />
            Start
          </button>
        ) : (
          <p className="text-[12px] text-slate-500">{run.why}</p>
        )
      ) : null}

      {r.ok ? (
        <p className="flex items-center gap-1.5 text-[12px] font-medium text-emerald-700" data-guide-result="ok">
          <LabIcon name="check" className="h-3.5 w-3.5" strokeWidth={2.5} />
          {step.kind === "run" ? "Seen on the virtual board." : "Checked: this step is right."}
        </p>
      ) : r.hint && !(step.kind === "run" && r.idle) ? (
        <div className={`rounded-md border px-2.5 py-2 ${status === "current" ? "border-amber-200 bg-amber-50/60" : "border-slate-200 bg-slate-50"}`} data-guide-result="hint">
          <p className="text-[12.5px] leading-relaxed text-slate-800">{r.hint}</p>
          {r.progress ? <p className="mt-0.5 text-[11.5px] tabular-nums text-slate-500">{r.progress}</p> : null}
          {canShow || r.concept ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {canShow ? (
                <button type="button" onClick={() => onShowMe(r)} className={`${btn} h-7`} data-guide-show>
                  Show me
                </button>
              ) : null}
              {r.concept && CONCEPTS[r.concept] ? (
                <button type="button" onClick={() => onConcept(r.concept)} className={`${btn} h-7`}>
                  <LabIcon name="book" className="h-3.5 w-3.5" />
                  Why?
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {step.kind === "run" ? <p className="text-[11px] text-slate-400">Checked on the emulated board — real parts can behave a little differently.</p> : null}
      {step.concepts?.length ? <ConceptChips ids={step.concepts} onOpen={onConcept} /> : null}
    </div>
  );
}

/**
 * The Guide tab with its live checks: reads the bench and the sketch on every change, and while the
 * sketch runs, records what the virtual board does (a few times a second) for the "Try it" steps.
 * Passed "Try it" steps are kept in the project (`guide.done`), so they stay ticked after Stop.
 */
export function GuideTab({ project, guide, onGuide, board, circuit, netlist, codeLink, files, dc, controls, running, runLaunch, serialSubscribe, run, next, onUseCode, onShowMe, onConcept, onBuildSheet, onNext, nextBusy }) {
  const logRef = useRef(null);
  if (!logRef.current) logRef.current = new RunLog();
  const log = logRef.current;
  const [tick, setTick] = useState(0);
  const latest = useRef({ dc, controls });
  latest.current = { dc, controls };

  // A new run starts a fresh record.
  useEffect(() => {
    if (runLaunch != null) log.reset();
    setTick((t) => t + 1);
  }, [runLaunch, log]);

  // Every reading while running…
  useEffect(() => {
    if (running) log.frame(performance.now(), dc, controls);
  }, [running, dc, controls, log]);

  // …and a few times a second anyway, so "quiet for a while" can be seen, and the checks re-run.
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => {
      log.frame(performance.now(), latest.current.dc, latest.current.controls);
      setTick((n) => n + 1);
    }, 250);
    return () => {
      clearInterval(t);
      setTick((n) => n + 1);
    };
  }, [running, log]);

  useEffect(() => {
    if (!serialSubscribe) return undefined;
    return serialSubscribe((text) => log.serial(performance.now(), text));
  }, [serialSubscribe, log]);

  const q = useMemo(() => makeQuery({ circuit, netlist, board, codeLink, files }), [circuit, netlist, board, codeLink, files]);
  const done = guide?.done;
  // `tick` re-reads the run record (it changes in place).
  const ev = useMemo(() => evaluateGuide(project, q, { log, running, done: done || [] }), [project, q, log, running, done, tick]);

  // Keep passed "Try it" steps; note when every step has passed once.
  const passedRuns = ev.steps.filter((s) => s.kind === "run" && s.result.ok && !(done || []).includes(s.id)).map((s) => s.id);
  const newlyComplete = ev.complete && !guide?.completedAt;
  useEffect(() => {
    if (!passedRuns.length && !newlyComplete) return;
    onGuide((g) => {
      if (!g || g.id !== project.id) return g;
      const nextDone = [...new Set([...(g.done || []), ...passedRuns])];
      return { ...g, done: nextDone, ...(newlyComplete && !g.completedAt ? { completedAt: new Date().toISOString() } : {}) };
    });
  }, [passedRuns.join(","), newlyComplete, onGuide, project.id]);

  return (
    <GuidePanel
      project={project}
      board={board}
      ev={ev}
      run={run}
      next={next}
      onUseCode={() => onUseCode(guidedCode(project, { board, facts: ev.facts, q }))}
      onShowMe={onShowMe}
      onConcept={onConcept}
      onBuildSheet={onBuildSheet}
      onNext={onNext}
      nextBusy={nextBusy}
    />
  );
}
