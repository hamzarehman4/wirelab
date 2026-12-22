"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Component, Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BOARD_ID, LAB_BOARDS, getBoardProfile, isPausedBoard } from "../lib/boards";
import { LAB_LIMITS, PITCH, WIRE_COLORS, WIRE_COLOR_IDS, WIRE_STYLES, WIRE_STYLE_IDS } from "../lib/constants";
import { getComponentDef } from "../lib/components";
import { worldBox } from "../lib/geometry";
import { buildNetlist } from "../lib/netlist";
import {
  addComponent,
  applyCircuitPatch,
  copyFragment,
  deleteItems,
  moveComponents,
  pasteFragment,
  rotateComponents,
  updateComponent,
  updateWire
} from "../lib/ops";
import { checkPatch } from "../lib/assistantParse";
import { applyEdits, checkCodeLink, pinStatesFromCode } from "../lib/codeLink";
import { generateSketch } from "../lib/codegen";
import { defaultControl, solveDC } from "../lib/dc";
import { SENSOR_CONTROLS } from "../lib/sensorControls";
import { applyRun, withScreens } from "../lib/avr/link";
import { cleanProjectName, emptyCircuit, sanitizeCircuit } from "../lib/schema";
import { validateCircuit } from "../lib/validate";
import AssistantPanel from "./AssistantPanel";
import CircuitCanvas from "./CircuitCanvas";
import CodeEditor, { CodeDiffModal } from "./CodeEditor";
import { ChecksPanel, HelpGuides, LibraryPanel, PropertiesPanel, useLabThumbs } from "./LabPanels";
import { LEVELS, useLevel } from "./useLevel";
import { partName } from "../lib/names";
import SerialMonitor from "./SerialMonitor";
import SerialPlotter from "./SerialPlotter";
import SimPanel, { CompileProblems, Control as PartControl } from "./SimPanel";
import { useRun } from "./useRun";
import { useUpload } from "./useUpload";
import { ConceptCard, GuideTab } from "./GuidePanel";
import BuildSheet from "./BuildSheet";
import SchematicView from "./SchematicView";
import LabTour from "./LabTour";
import { LabMark } from "./LabMark";
import { getGuided, nextGuided } from "../lib/learn/index";
import { runDevices } from "../lib/avr/devices/wiring";
import { labFetch } from "./labApi";
import { LabIcon, LabToast, Modal, Spinner, btn, btnPrimary, hasWebGL, iconBtn, input, timeAgo } from "./labUi";

// The 3D bench (three.js) is only downloaded when it's shown.
const Scene3D = lazy(() => import("./three/Scene3D"));

/** If the 3D bench fails to start (driver, lost context), fall back to the 2D view. */
class BenchBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    this.props.onFail?.(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const HISTORY_LIMIT = 100;
const SAVE_DELAY_MS = 1200;
const LAYOUT_KEY = "electronic-lab-layout";
let clipboard = null; // copied parts, shared between projects in this tab

const typingTarget = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.(".monaco-editor"));

function Splitter({ direction, onDrag, label }) {
  const start = useRef(null);
  return (
    <div
      role="separator"
      aria-orientation={direction === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      className={`shrink-0 bg-slate-200 transition-colors hover:bg-slate-400 ${direction === "x" ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize"}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const d = direction === "x" ? e.clientX - start.current.x : e.clientY - start.current.y;
        start.current = { x: e.clientX, y: e.clientY };
        onDrag(d);
      }}
      onPointerUp={() => {
        start.current = null;
      }}
    />
  );
}

function SaveStatus({ state, error, onRetry }) {
  const map = {
    saved: { text: "Saved", cls: "text-slate-500" },
    dirty: { text: "Unsaved changes", cls: "text-slate-500" },
    saving: { text: "Saving…", cls: "text-slate-500" },
    offline: { text: "Offline — will retry", cls: "text-amber-700" },
    error: { text: "Not saved", cls: "text-rose-700" },
    conflict: { text: "Not saved — changed elsewhere", cls: "text-rose-700" }
  };
  const s = map[state] || map.saved;
  return (
    <span className={`flex shrink-0 items-center gap-1.5 text-[12px] ${s.cls}`} title={error || undefined} aria-live="polite">
      {state === "saving" ? <Spinner className="h-3 w-3" /> : state === "saved" ? <LabIcon name="check" className="h-3.5 w-3.5 text-emerald-600" /> : null}
      {s.text}
      {state === "error" ? (
        <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-2">
          Retry
        </button>
      ) : null}
    </span>
  );
}

function VersionsDialog({ projectId, flushSave, getRevision, onRestored, onClose }) {
  const [versions, setVersions] = useState(null);
  const [error, setError] = useState("");
  const [labelText, setLabelText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await labFetch(`/api/projects/${projectId}/versions`);
      setVersions(data.versions);
    } catch (e) {
      setError(e.message);
    }
  }, [projectId]);

  useEffect(() => {
    void (async () => {
      await flushSave();
      await load();
    })();
  }, [flushSave, load]);

  const saveNamed = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!(await flushSave())) throw new Error("Save your latest changes first (see the save status).");
      await labFetch(`/api/projects/${projectId}/versions`, { method: "POST", body: { op: "save", label: labelText.trim() || "Saved version" } });
      setLabelText("");
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const restore = async (v) => {
    if (!window.confirm(`Restore "${v.label || reasonLabel(v.reason)}" from ${new Date(v.createdAt).toLocaleString()}? What you have now is kept as a version first.`)) return;
    setBusy(true);
    setError("");
    try {
      if (!(await flushSave())) throw new Error("Save your latest changes first (see the save status).");
      const data = await labFetch(`/api/projects/${projectId}/versions`, { method: "POST", body: { op: "restore", versionId: v.id, revision: getRevision() } });
      onRestored(data.project);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Versions" onClose={onClose} busy={busy}>
      <form onSubmit={saveNamed} className="mb-3 flex gap-2">
        <input value={labelText} onChange={(e) => setLabelText(e.target.value)} maxLength={80} placeholder="Name this version (optional)" className={input} aria-label="Version name" />
        <button type="submit" disabled={busy} className={`${btnPrimary} h-9 shrink-0`}>
          Save version
        </button>
      </form>
      <p className="mb-2 text-[12px] text-slate-500">A version is also kept automatically every {LAB_LIMITS.autoVersionEveryMs / 60000} minutes while you work. The newest {LAB_LIMITS.versionsKept} are kept.</p>
      {error ? <p className="mb-2 rounded-md bg-rose-50 px-2.5 py-2 text-[12.5px] text-rose-800">{error}</p> : null}
      {!versions ? (
        <p className="flex items-center gap-2 py-4 text-[13px] text-slate-500">
          <Spinner className="h-3.5 w-3.5" /> Loading…
        </p>
      ) : !versions.length ? (
        <p className="py-4 text-[13px] text-slate-500">No versions yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {versions.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-slate-800">{v.label || reasonLabel(v.reason)}</p>
                <p className="text-[12px] text-slate-500">
                  {new Date(v.createdAt).toLocaleString()} · {timeAgo(v.createdAt)}
                </p>
              </div>
              <button type="button" disabled={busy} onClick={() => restore(v)} className={`${btn} h-8 shrink-0`}>
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/**
 * Wire colour and type on the bench. With a wire selected it edits that wire; otherwise it sets what
 * the next wires will be ("Auto" colours by what they join: black ground, red supply).
 */
function WireTray({ prefs, onPrefs, wire, onEditWire }) {
  const color = wire ? wire.color : prefs.color;
  const style = wire ? wire.style || "jumper" : prefs.style;
  const set = (patch) => (wire ? onEditWire(wire.id, patch) : onPrefs(patch));
  return (
    <div className="absolute bottom-8 left-2 z-10 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[12px]" role="group" aria-label={wire ? "Selected wire" : "New wires"}>
      <span className="font-medium text-slate-700">{wire ? "Selected wire" : "New wires"}</span>
      <span className="flex items-center gap-1">
        {!wire ? (
          <button
            type="button"
            aria-pressed={color === "auto"}
            onClick={() => set({ color: "auto" })}
            title="Pick colours for me: black for ground, red for supply, others for signals"
            className={`h-6 rounded-full px-2 text-[11.5px] ${color === "auto" ? "bg-slate-900 font-medium text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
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
            className={`h-5 w-5 rounded-full ${color === c.id ? "ring-2 ring-slate-900 ring-offset-1" : "ring-1 ring-slate-300 hover:ring-slate-500"}`}
            style={{ background: c.hex }}
          />
        ))}
      </span>
      <span className="h-4 w-px bg-slate-200" />
      <span className="flex overflow-hidden rounded-md border border-slate-200">
        {WIRE_STYLES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={style === t.id}
            title={t.hint}
            onClick={() => set({ style: t.id })}
            className={`px-2 py-0.5 ${style === t.id ? "bg-slate-900 font-medium text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
          >
            {t.label}
          </button>
        ))}
      </span>
    </div>
  );
}

const reasonLabel = (r) => (r === "auto" ? "Automatic" : r === "before-restore" ? "Before restoring" : "Saved version");

function loadLayout() {
  const base = { library: true, libraryW: 264, right: 340, dock: true, dockH: 260, rightTab: "inspect", dockTab: "code", view: "3d", wire: { color: "auto", style: "jumper" } };
  if (typeof window === "undefined") return base;
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) || "{}");
    const merged = { ...base, ...saved };
    if (!merged.wire || typeof merged.wire !== "object") merged.wire = base.wire;
    if (!WIRE_COLOR_IDS.includes(merged.wire.color) && merged.wire.color !== "auto") merged.wire = { ...merged.wire, color: "auto" };
    if (!WIRE_STYLE_IDS.includes(merged.wire.style)) merged.wire = { ...merged.wire, style: "jumper" };
    if (!(merged.libraryW >= 200 && merged.libraryW <= 460)) merged.libraryW = base.libraryW;
    // Side tabs before the 3-tab panel: Properties/Connections → Inspector, Checks/Simulate → Run, Assistant → Help.
    merged.rightTab = { properties: "inspect", connections: "inspect", checks: "run", simulate: "run", assistant: "help" }[merged.rightTab] || merged.rightTab;
    if (!["guide", "inspect", "run", "help"].includes(merged.rightTab)) merged.rightTab = "inspect";
    // The schematic is read-only: reopen on the bench.
    if (merged.view === "schematic") merged.view = "3d";
    if (window.innerWidth < 1100 && saved.library === undefined) merged.library = false;
    return merged;
  } catch {
    return base;
  }
}

export default function LabWorkspace({ projectId }) {
  const router = useRouter();
  const [load, setLoad] = useState({ status: "loading" });
  const [name, setName] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [description, setDescription] = useState("");
  const [board, setBoard] = useState(DEFAULT_BOARD_ID);
  const [circuit, setCircuit] = useState(emptyCircuit);
  const [files, setFiles] = useState([]);
  const [activeFile, setActiveFile] = useState("");
  const [externalVersion, setExternalVersion] = useState(0);
  const [selection, setSelection] = useState({ parts: [], wire: null });
  const [highlight, setHighlight] = useState(null);
  const [toast, setToast] = useState(null);
  const [saveState, setSaveState] = useState("saved");
  const [saveError, setSaveError] = useState("");
  const [conflictRevision, setConflictRevision] = useState(null);
  const [layout, setLayout] = useState(loadLayout);
  const [level, setLevel] = useLevel();
  const [startMenu, setStartMenu] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [webgl] = useState(hasWebGL);
  const schematic = layout.view === "schematic";
  const view3d = !schematic && layout.view !== "2d" && webgl;
  const thumbs = useLabThumbs(webgl && load.status === "ready");
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [diff, setDiff] = useState(null);
  const [, setHistoryTick] = useState(0);
  // Simulate (DC estimate): not saved with the project.
  const [sim, setSim] = useState({ on: false, pins: {}, parts: {}, fromCode: false });
  const [reveal, setReveal] = useState(null);
  // A guided project's progress (circuit.guide): kept apart from the circuit so undo / redo don't
  // touch it, and merged back into the circuit when saving.
  const [guide, setGuide] = useState(null);
  const [concept, setConcept] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [nextBusy, setNextBusy] = useState(false);

  const canvasRef = useRef(null);
  const serialBufferRef = useRef([]);
  // Serial lines fan out to the plotter (and anything else that wants them).
  const serialFeed = useMemo(() => {
    const subs = new Set();
    return {
      emit: (lines) => subs.forEach((fn) => fn(lines)),
      subscribe: (fn) => {
        subs.add(fn);
        return () => subs.delete(fn);
      }
    };
  }, []);
  const historyRef = useRef({ past: [], future: [] });
  const live = useRef({ name: "", description: "", board: DEFAULT_BOARD_ID, circuit: emptyCircuit(), files: [], guide: null });
  live.current = { name, description, board, circuit, files, guide };
  const savedRef = useRef(null);
  const revisionRef = useRef(1);
  const inflightRef = useRef(null);
  const timerRef = useRef(null);
  const conflictRef = useRef(false);
  const pasteCount = useRef(0);

  const notice = useCallback((message, variant = "info", action = null) => setToast({ message, variant, action }), []);

  /* ── load ── */
  const initFrom = useCallback((project) => {
    const { circuit: sanitized } = sanitizeCircuit(project.circuit);
    const { guide: savedGuide = null, ...clean } = sanitized;
    const fileList = Array.isArray(project.files) ? project.files : [];
    setName(project.name);
    setNameDraft(project.name);
    setDescription(project.description || "");
    setBoard(project.board);
    setCircuit(clean);
    setGuide(savedGuide);
    if (savedGuide) setLayout((l) => ({ ...l, rightOpen: true, rightTab: "guide" }));
    setFiles(fileList);
    setActiveFile((cur) => (fileList.some((f) => f.name === cur) ? cur : fileList.find((f) => /\.ino$/i.test(f.name))?.name || fileList[0]?.name || ""));
    setExternalVersion((v) => v + 1);
    setSelection({ parts: [], wire: null });
    setHighlight(null);
    savedRef.current = { name: project.name, description: project.description || "", board: project.board, circuit: clean, files: fileList, guide: savedGuide };
    revisionRef.current = project.revision;
    conflictRef.current = false;
    setConflictRevision(null);
    setSaveState("saved");
    historyRef.current = { past: [], future: [] };
    setHistoryTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: "loading" });
    labFetch(`/api/projects/${projectId}`)
      .then(({ project }) => {
        if (cancelled) return;
        try {
          initFrom(project);
          setLoad({ status: "ready" });
        } catch (e) {
          setLoad({ status: "error", message: e.message || "This project couldn't be opened.", code: e.status || 500 });
        }
      })
      .catch((e) => !cancelled && setLoad({ status: "error", message: e.message, code: e.status }));
    return () => {
      cancelled = true;
    };
  }, [projectId, initFrom]);

  /* ── saving ── */
  const pendingPatch = useCallback(() => {
    const s = savedRef.current;
    const l = live.current;
    if (!s) return {};
    const patch = {};
    if (l.name !== s.name) patch.name = l.name;
    if (l.description !== s.description) patch.description = l.description;
    if (l.board !== s.board) patch.board = l.board;
    if (l.circuit !== s.circuit || l.guide !== s.guide) patch.circuit = l.guide ? { ...l.circuit, guide: l.guide } : l.circuit;
    if (l.files !== s.files) patch.files = l.files;
    return patch;
  }, []);

  const saveNow = useCallback(async () => {
    clearTimeout(timerRef.current);
    if (conflictRef.current) return false;
    while (inflightRef.current) await inflightRef.current;
    const patch = pendingPatch();
    // What `patch.circuit` was made from (it carries the guide, so it never equals the live circuit).
    const sent = { circuit: live.current.circuit, guide: live.current.guide };
    if (!Object.keys(patch).length) {
      setSaveState("saved");
      return true;
    }
    setSaveState("saving");
    const run = (async () => {
      try {
        const data = await labFetch(`/api/projects/${projectId}`, { method: "PATCH", body: { revision: revisionRef.current, ...patch } });
        revisionRef.current = data.revision;
        savedRef.current = { ...savedRef.current, ...patch, ...(patch.circuit ? sent : {}) };
        setSaveError("");
        if (data.dropped?.length) notice(`Some things couldn't be saved: ${data.dropped.slice(0, 3).join("; ")}`, "warning");
        const more = Object.keys(pendingPatch()).length > 0;
        setSaveState(more ? "dirty" : "saved");
        if (more) timerRef.current = setTimeout(() => void saveNowRef.current(), SAVE_DELAY_MS);
        return true;
      } catch (e) {
        if (e.status === 409 && e.body?.revision) {
          conflictRef.current = true;
          setConflictRevision(e.body.revision);
          setSaveState("conflict");
        } else if (e.status === 0) {
          setSaveState("offline");
          timerRef.current = setTimeout(() => void saveNowRef.current(), 5000);
        } else {
          setSaveState("error");
          setSaveError(e.message);
        }
        return false;
      }
    })();
    inflightRef.current = run;
    try {
      return await run;
    } finally {
      if (inflightRef.current === run) inflightRef.current = null;
    }
  }, [projectId, pendingPatch, notice]);
  const saveNowRef = useRef(saveNow);
  saveNowRef.current = saveNow;

  // Autosave shortly after each change.
  useEffect(() => {
    if (load.status !== "ready" || conflictRef.current) return;
    if (!Object.keys(pendingPatch()).length) return;
    setSaveState((s) => (s === "saving" ? s : "dirty"));
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void saveNowRef.current(), SAVE_DELAY_MS);
  }, [name, description, board, circuit, files, guide, load.status, pendingPatch]);

  // Warn before closing the tab with unsaved work; save when leaving inside the app.
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (Object.keys(pendingPatch()).length || inflightRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      clearTimeout(timerRef.current);
      void saveNowRef.current();
    };
  }, [pendingPatch]);

  /* ── history ── */
  const applySnap = useCallback((snap) => {
    if (snap.circuit) setCircuit(snap.circuit);
    if (snap.board) setBoard(snap.board);
    if (snap.file) {
      const { name: fname, content } = snap.file;
      setFiles((list) => {
        if (content === null) return list.filter((f) => f.name !== fname);
        return list.some((f) => f.name === fname) ? list.map((f) => (f.name === fname ? { ...f, content } : f)) : [...list, { name: fname, content }];
      });
      if (content !== null) setActiveFile(fname);
      setExternalVersion((v) => v + 1);
    }
  }, []);

  const record = useCallback((label, before, after) => {
    const h = historyRef.current;
    h.past.push({ label, before, after });
    if (h.past.length > HISTORY_LIMIT) h.past.shift();
    h.future = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const commit = useCallback(
    (next, label) => {
      const prev = live.current.circuit;
      if (!next || next === prev) return;
      record(label, { circuit: prev }, { circuit: next });
      live.current = { ...live.current, circuit: next };
      setCircuit(next);
    },
    [record]
  );

  const undo = useCallback(() => {
    const h = historyRef.current;
    const entry = h.past.pop();
    if (!entry) return;
    h.future.push(entry);
    applySnap(entry.before);
    setHistoryTick((t) => t + 1);
    notice(`Undid: ${entry.label}`);
  }, [applySnap, notice]);

  const redo = useCallback(() => {
    const h = historyRef.current;
    const entry = h.future.pop();
    if (!entry) return;
    h.past.push(entry);
    applySnap(entry.after);
    setHistoryTick((t) => t + 1);
    notice(`Redid: ${entry.label}`);
  }, [applySnap, notice]);

  /* ── derived ── */
  const netlist = useMemo(() => buildNetlist(circuit), [circuit]);
  const issues = useMemo(() => validateCircuit(circuit, { board }).issues, [circuit, board]);
  const codeFiles = useDeferredValue(files);
  const codeLink = useMemo(() => checkCodeLink({ circuit, netlist, board: getBoardProfile(board), files: codeFiles }), [circuit, netlist, board, codeFiles]);
  // Run: the compiled sketch on the virtual board drives its pins; the estimate feeds inputs back.
  const getFiles = useCallback(() => live.current.files, []);
  const onRunFailed = useCallback((errors) => {
    // Room for the code and the error list together.
    setLayout((l) => ({ ...l, dock: true, dockTab: "code", dockH: Math.max(l.dockH, Math.min(360, Math.round(window.innerHeight * 0.45))) }));
    const first = errors.find((e) => e.inSketch && e.line);
    if (first) {
      setActiveFile(first.file);
      // After the error list has taken its space, so the line stays in view.
      setTimeout(() => setReveal({ file: first.file, line: first.line, n: Date.now() }), 150);
    }
  }, []);
  const runApi = useRun({ projectId, board, boardInst: codeLink.boardInst, boardName: getBoardProfile(board)?.name || "board", getFiles, notice, onFailed: onRunFailed });
  const running = runApi.run.status === "running";
  const runBusy = running || runApi.run.status === "compiling";
  // Upload: the same compiled sketch, written to an Uno / Nano on USB.
  const monitorRef = useRef(null);
  const uploadApi = useUpload({ board, runApi, notice, monitorRef });
  const uploading = uploadApi.state.status === "uploading";
  // While running, every chip pin has a mode. A plain input the sketch never uses isn't "set" by
  // anyone, so it isn't flagged as floating (only pins the code uses, or drives, count).
  const usedPins = useMemo(() => new Set([...codeLink.usage.values()].map((u) => u.pin).filter(Boolean)), [codeLink]);
  const runModes = useMemo(() => {
    const out = {};
    for (const [ref, mode] of Object.entries(runApi.modes)) if (mode !== "input" || usedPins.has(ref.slice(ref.indexOf(".") + 1))) out[ref] = mode;
    return out;
  }, [runApi.modes, usedPins]);
  // While running, a 74HC595's latched outputs (from the sketch) drive whatever is wired to them.
  const simInputs = useMemo(() => {
    if (!running) return sim;
    let parts = sim.parts;
    for (const [id, sc] of Object.entries(runApi.screens)) if (sc?.kind === "shift") parts = { ...parts, [id]: { q: sc.q, qh2: sc.qh2 } };
    return { ...sim, pins: { ...sim.pins, ...runModes }, parts };
  }, [sim, running, runModes, runApi.screens]);
  const dcRaw = useMemo(() => (sim.on ? solveDC(circuit, { netlist, inputs: simInputs }) : null), [sim.on, simInputs, circuit, netlist]);
  // Modules the sketch talks to (I²C / SPI screens and sensors, one-wire, keypads, encoders, IR, shift registers, stepper drivers…) — only when powered and wired right.
  const runDevs = useMemo(
    () => (running && dcRaw ? runDevices({ circuit, netlist, boardInst: codeLink.boardInst, profile: getBoardProfile(board), dc: dcRaw, controls: sim.parts }) : null),
    [running, dcRaw, circuit, netlist, codeLink.boardInst, board, sim.parts]
  );
  const sendDevices = runApi.devices;
  useEffect(() => {
    if (runDevs) sendDevices(runDevs.devices);
  }, [runDevs, sendDevices, runApi.run.launch]);
  const dc = useMemo(() => {
    if (!running) return dcRaw;
    const out = applyRun(dcRaw, { circuit, netlist, waves: runApi.waves });
    return withScreens(out, runApi.screens);
  }, [dcRaw, running, circuit, netlist, runApi.waves, runApi.screens]);
  const feedRun = runApi.feed;
  useEffect(() => {
    if (running) feedRun(dcRaw);
  }, [running, dcRaw, feedRun]);
  const issuesByPart = useMemo(() => {
    const rank = { error: 3, warning: 2, info: 1 };
    const map = new Map();
    for (const i of [...issues, ...(dc?.issues || [])]) for (const id of i.components) if ((rank[i.severity] || 0) > (rank[map.get(id)] || 0)) map.set(id, i.severity);
    return map;
  }, [issues, dc]);
  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warnCount = issues.filter((i) => i.severity === "warning").length;

  // Drop selection entries that no longer exist (after undo, delete, restore).
  useEffect(() => {
    setSelection((sel) => {
      const parts = sel.parts.filter((id) => circuit.components.some((c) => c.id === id));
      const wire = sel.wire && circuit.connections.some((k) => k.id === sel.wire) ? sel.wire : null;
      return parts.length === sel.parts.length && wire === sel.wire ? sel : { parts, wire };
    });
  }, [circuit]);

  /* ── edits ── */
  const addPart = useCallback(
    (type, at) => {
      const def = getComponentDef(type);
      if (!def) return;
      const point = at || canvasRef.current?.centerWorld() || { x: 0, y: 0 };
      const probe = worldBox(def, { x: 0, y: 0, rotation: 0 });
      const res = addComponent(live.current.circuit, type, { x: point.x - (probe.x + probe.w / 2), y: point.y - (probe.y + probe.h / 2), rotation: 0 });
      if (!res.id) {
        notice(res.error || "Couldn't add that part.", "warning");
        return;
      }
      commit(res.circuit, `Add ${def.name}`);
      setSelection({ parts: [res.id], wire: null });
      setLayout((l) => ({ ...l, rightTab: "inspect" }));
    },
    [commit, notice]
  );

  const rotate = useCallback((ids) => ids.length && commit(rotateComponents(live.current.circuit, ids, 90), "Rotate"), [commit]);

  const remove = useCallback(
    (sel) => {
      const parts = sel.parts || [];
      const wires = sel.wire ? [sel.wire] : [];
      if (!parts.length && !wires.length) return;
      commit(deleteItems(live.current.circuit, { components: parts, connections: wires }), parts.length ? `Delete ${parts.length === 1 ? parts[0] : `${parts.length} parts`}` : "Delete wire");
      setSelection({ parts: [], wire: null });
      notice(parts.length ? `Deleted ${parts.length === 1 ? parts[0] : `${parts.length} parts`}.` : "Wire deleted.", "info", { label: "Undo", run: () => undoRef.current() });
    },
    [commit, notice]
  );
  const undoRef = useRef(undo);
  undoRef.current = undo;

  const duplicate = useCallback(
    (ids) => {
      if (!ids.length) return;
      const res = pasteFragment(live.current.circuit, copyFragment(live.current.circuit, ids), 4 * PITCH, 4 * PITCH);
      if (!res.ids.length) return notice(`A project can hold up to ${LAB_LIMITS.components} parts.`, "warning");
      commit(res.circuit, "Duplicate");
      setSelection({ parts: res.ids, wire: null });
    },
    [commit, notice]
  );

  const copySel = useCallback(() => {
    if (!selection.parts.length) return;
    clipboard = copyFragment(live.current.circuit, selection.parts);
    pasteCount.current = 0;
    notice(`Copied ${selection.parts.length} part${selection.parts.length === 1 ? "" : "s"}.`);
  }, [selection.parts, notice]);

  const paste = useCallback(() => {
    if (!clipboard?.components?.length) return;
    pasteCount.current += 1;
    const off = 4 * PITCH * pasteCount.current;
    const res = pasteFragment(live.current.circuit, clipboard, off, off);
    if (!res.ids.length) return notice(`A project can hold up to ${LAB_LIMITS.components} parts.`, "warning");
    commit(res.circuit, "Paste");
    setSelection({ parts: res.ids, wire: null });
  }, [commit, notice]);

  const changeBoard = useCallback(
    (next) => {
      const prev = live.current.board;
      if (next === prev || !getBoardProfile(next)) return;
      record("Change board", { board: prev }, { board: next });
      setBoard(next);
      notice(`Target board is now ${getBoardProfile(next).name}. Check the pin numbers in your sketch.`);
    },
    [record, notice]
  );

  const applyAssistantCircuit = useCallback(
    (proposal) => {
      const cur = live.current.circuit;
      // Re-check against the circuit as it is now (it may have changed since the question).
      const checked = checkPatch(proposal, cur);
      if (!checked.add.length && !checked.connect.length && !checked.remove.length) {
        notice("That change no longer fits the circuit (parts or pins changed).", "warning");
        return null;
      }
      const res = applyCircuitPatch(cur, checked);
      commit(res.circuit, "Assistant circuit change");
      if (res.added.length) {
        setSelection({ parts: res.added, wire: null });
        // New parts go to the right of the design — bring everything into view.
        setTimeout(() => canvasRef.current?.fitView(), 60);
      }
      return { added: res.added, wires: res.wires, skipped: [...checked.problems, ...res.skipped] };
    },
    [commit, notice]
  );

  const reviewCode = useCallback(
    (proposal, onApplied) => {
      const existing = live.current.files.find((f) => f.name === proposal.file);
      if (!existing && live.current.files.length >= LAB_LIMITS.files) {
        notice(`A project can hold up to ${LAB_LIMITS.files} files.`, "warning");
        return;
      }
      setDiff({ file: proposal.file, original: existing?.content || "", modified: proposal.content, isNew: !existing, onApplied });
    },
    [notice]
  );

  const applyDiff = () => {
    if (!diff) return;
    const existing = live.current.files.find((f) => f.name === diff.file);
    record(diff.label || `Assistant code for ${diff.file}`, { file: { name: diff.file, content: existing ? existing.content : null } }, { file: { name: diff.file, content: diff.modified } });
    applySnap({ file: { name: diff.file, content: diff.modified } });
    diff.onApplied?.();
    setDiff(null);
    setLayout((l) => ({ ...l, dock: true, dockTab: "code" }));
    notice(`Updated ${diff.file}. Use Undo in the toolbar to take it back.`);
  };

  /* ── Simulate ── */
  const seedPins = () => {
    const profile = getBoardProfile(live.current.board);
    return pinStatesFromCode(codeLink.scan, profile, codeLink.boardInst);
  };
  const startSim = () => {
    const pins = seedPins();
    setSim((s) => ({ ...s, on: true, pins, fromCode: Object.keys(pins).length > 0 }));
    setLayout((l) => ({ ...l, rightOpen: true, rightTab: l.rightTab === "guide" && live.current.guide ? "guide" : "run" }));
  };
  const pressPart = useCallback((id, down) => setSim((s) => ({ ...s, parts: { ...s.parts, [id]: down } })), []);
  const stopSim = () => {
    runApi.stop();
    setSim((s) => ({ ...s, on: false }));
  };
  // One Start: run the sketch where the board can (Uno, Nano); otherwise check the circuit.
  const canRun = !runApi.unavailable;
  const startMain = () => (canRun ? void runApi.start() : startSim());
  useEffect(() => {
    if (!startMenu) return;
    const close = (e) => !e.target.closest?.("[data-start-group]") && setStartMenu(false);
    const esc = (e) => e.key === "Escape" && setStartMenu(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [startMenu]);
  // The Checks pill opens the Run panel at the wiring checks.
  const openChecks = () => {
    setLayout((l) => ({ ...l, rightOpen: true, rightTab: "run" }));
    requestAnimationFrame(() => document.querySelector("[data-wiring-checks]")?.scrollIntoView({ block: "start" }));
  };
  // A sketch started running → show it working: Simulate on, its tab open, Serial if the sketch uses it.
  useEffect(() => {
    if (!running) return;
    setSim((s) => (s.on ? s : { ...s, on: true, pins: seedPins(), fromCode: true }));
    // A guided project keeps the Guide open: its "Try it" step is watching the run.
    setLayout((l) => ({ ...l, rightOpen: true, rightTab: l.rightTab === "guide" && guide ? "guide" : "run", ...(codeLink.scan?.serial ? { dock: true, dockTab: l.dockTab === "plot" ? "plot" : "serial" } : {}) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  /* ── code ↔ circuit ── */
  const showInCode = (at) => {
    if (!at?.file) return;
    setLayout((l) => ({ ...l, dock: true, dockTab: "code" }));
    setActiveFile(at.file);
    setReveal({ file: at.file, line: at.line, n: Date.now() });
  };
  const fixCode = (issue) => {
    const edits = issue.fix?.edits || [];
    const fileNames = [...new Set(edits.map((e) => e.file))];
    if (fileNames.length !== 1) {
      notice("That change touches more than one file — edit it by hand.", "warning");
      return;
    }
    const f = live.current.files.find((x) => x.name === fileNames[0]);
    if (!f) return;
    setDiff({ file: f.name, original: f.content, modified: applyEdits(f.content, edits), isNew: false, label: issue.fix.label, source: "the suggested change" });
  };
  const writeFromCircuit = () => {
    const profile = getBoardProfile(live.current.board);
    const res = generateSketch(live.current.circuit, buildNetlist(live.current.circuit), profile);
    if (!res.ok) {
      notice(res.reason, "warning");
      return;
    }
    const target = live.current.files.find((f) => f.name === activeFile && /\.ino$/i.test(f.name)) || live.current.files.find((f) => /\.ino$/i.test(f.name));
    if (!target && live.current.files.length >= LAB_LIMITS.files) {
      notice(`A project can hold up to ${LAB_LIMITS.files} files.`, "warning");
      return;
    }
    setDiff({
      file: target?.name || "sketch.ino",
      original: target?.content || "",
      modified: res.content,
      isNew: !target,
      label: "Sketch from circuit",
      source: "a starting sketch written from your circuit",
      note: res.libraries.length ? `Needs these Arduino libraries: ${res.libraries.map((l) => l.replace(/\.h$/, "")).join(", ")}.` : null
    });
  };

  /* ── guided project ── */
  const guided = useMemo(() => getGuided(guide?.id), [guide?.id]);
  const nextProject = guided ? nextGuided(guided.id) : null;
  const applyGuidedCode = (code) => {
    const target = live.current.files.find((f) => f.name === activeFile && /\.ino$/i.test(f.name)) || live.current.files.find((f) => /\.ino$/i.test(f.name));
    if (!target && live.current.files.length >= LAB_LIMITS.files) {
      notice(`A project can hold up to ${LAB_LIMITS.files} files.`, "warning");
      return;
    }
    setDiff({
      file: target?.name || "sketch.ino",
      original: target?.content || "",
      modified: code,
      isNew: !target,
      label: "Guided project sketch",
      source: "the guided project's sketch, written for the pins you wired"
    });
  };
  const showGuideHint = (r) => {
    setSelection({ parts: (r.parts || []).filter((id) => live.current.circuit.components.some((c) => c.id === id)), wire: null });
    setHighlight(r.pins?.length ? r.pins : null);
  };
  const startNext = async () => {
    if (!nextProject || nextBusy) return;
    setNextBusy(true);
    try {
      await saveNow();
      const { project } = await labFetch("/api/projects", { method: "POST", body: { board: live.current.board, guide: nextProject.id } });
      router.push(`/projects/${project.id}`);
    } catch (e) {
      notice(e.message, "error");
      setNextBusy(false);
    }
  };

  const onFocusIssue = (issue) => {
    setSelection({ parts: issue.components.filter((id) => live.current.circuit.components.some((c) => c.id === id)), wire: null });
    setHighlight(issue.pins?.length ? issue.pins : null);
  };

  /* ── keyboard ── */
  useEffect(() => {
    if (load.status !== "ready") return undefined;
    const onKey = (e) => {
      if (typingTarget(e.target) || document.querySelector("[role=dialog]")) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key;
      if (mod && (k === "z" || k === "Z")) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && (k === "y" || k === "Y")) {
        e.preventDefault();
        redo();
      } else if (mod && (k === "s" || k === "S")) {
        e.preventDefault();
        void saveNow();
      } else if (mod && (k === "c" || k === "C")) {
        if (selection.parts.length) {
          e.preventDefault();
          copySel();
        }
      } else if (mod && (k === "v" || k === "V")) {
        if (clipboard) {
          e.preventDefault();
          paste();
        }
      } else if (mod && (k === "d" || k === "D")) {
        e.preventDefault();
        duplicate(selection.parts);
      } else if (mod && (k === "a" || k === "A")) {
        e.preventDefault();
        setSelection({ parts: live.current.circuit.components.map((c) => c.id), wire: null });
      } else if (k === "Delete" || k === "Backspace") {
        if (selection.parts.length || selection.wire) {
          e.preventDefault();
          remove(selection);
        }
      } else if (!mod && (k === "r" || k === "R")) {
        rotate(selection.parts);
      } else if (k === "Escape") {
        if (!canvasRef.current?.cancelDraft()) {
          setSelection({ parts: [], wire: null });
          setHighlight(null);
        }
      } else if (k.startsWith("Arrow") && selection.parts.length) {
        e.preventDefault();
        const step = (e.shiftKey ? 5 : 1) * PITCH;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[k];
        if (d) commit(moveComponents(live.current.circuit, selection.parts, d[0], d[1]), "Nudge");
      } else if (!mod && (k === "+" || k === "=")) {
        canvasRef.current?.zoomBy(1.2);
      } else if (!mod && (k === "-" || k === "_")) {
        canvasRef.current?.zoomBy(1 / 1.2);
      } else if (!mod && k === "0") {
        canvasRef.current?.fitView();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [load.status, selection, undo, redo, saveNow, copySel, paste, duplicate, remove, rotate, commit]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      /* ignore */
    }
  }, [layout]);

  const leave = async (e) => {
    e.preventDefault();
    const ok = await saveNow();
    if (!ok && !window.confirm("Your latest changes aren't saved. Leave anyway?")) return;
    router.push("/");
  };

  const commitName = () => {
    const clean = cleanProjectName(nameDraft);
    if (!clean) {
      setNameDraft(name);
      return;
    }
    setNameDraft(clean);
    if (clean !== name) setName(clean);
  };

  /* ── render ── */
  if (load.status === "loading") {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-slate-500">
        <Spinner /> Opening project…
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="max-w-md text-[14px] text-slate-700">{load.code === 404 ? "This project doesn't exist or was deleted." : load.message}</p>
        <Link href="/" className={`${btn} h-9`}>
          Back to projects
        </Link>
      </div>
    );
  }

  const h = historyRef.current;
  const boardProfile = getBoardProfile(board);
  const canvasProps = {
    circuit,
    netlist,
    selection,
    onSelectionChange: setSelection,
    onCommit: commit,
    onAddPart: addPart,
    onNotice: notice,
    issuesByPart,
    highlightPins: highlight,
    onRotate: rotate,
    onDelete: remove,
    onDuplicate: duplicate,
    wirePrefs: layout.wire,
    sim: dc,
    onPress: sim.on ? pressPart : null
  };
  // One selected part with an input (switch, pot, sensor…) gets its control on the bench while simulating.
  const benchControl = (() => {
    if (!sim.on || selection.parts.length !== 1) return null;
    const comp = circuit.components.find((c) => c.id === selection.parts[0]);
    const def = comp && getComponentDef(comp.type);
    if (!def || (defaultControl(def.type) === undefined && !SENSOR_CONTROLS[def.type])) return null;
    return { comp, def };
  })();
  const codeErr = codeLink.issues.filter((i) => i.severity === "error").length;
  const codeWarn = codeLink.issues.filter((i) => i.severity === "warning").length;
  const simErr = dc ? dc.issues.filter((i) => i.severity === "error").length : 0;
  const simWarn = dc ? dc.issues.filter((i) => i.severity === "warning").length : 0;
  const runErr = errorCount + codeErr + simErr;
  const runWarn = warnCount + codeWarn + simWarn;
  const rightTab = layout.rightTab === "guide" && !guided ? "inspect" : layout.rightTab;
  const tabs = [
    ...(guided ? [{ id: "guide", label: "Guide" }] : []),
    { id: "inspect", label: "Inspector" },
    { id: "run", label: "Run", badge: runErr || runWarn, tone: runErr ? "bg-rose-600" : "bg-amber-500" },
    { id: "help", label: "Help" }
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white">
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-200 px-2 py-1.5">
        <a
          href="/"
          onClick={leave}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg pl-1 pr-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          title="All projects"
          aria-label="Back to all projects"
        >
          <LabIcon name="back" />
          <LabMark size={20} />
        </a>
        <input
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setNameDraft(name);
              e.currentTarget.blur();
            }
          }}
          maxLength={LAB_LIMITS.nameLength}
          className="h-8 w-48 min-w-0 rounded-md border border-transparent bg-white px-2 text-[14px] font-semibold text-slate-900 hover:border-slate-200 focus:border-slate-400 focus:outline-none lg:w-64"
          aria-label="Project name"
        />
        <select value={board} onChange={(e) => changeBoard(e.target.value)} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-[12.5px] text-slate-700" aria-label="Target board" title="The board your code is written for">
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
        <SaveStatus state={saveState} error={saveError} onRetry={() => void saveNow()} />
        <button
          type="button"
          onClick={openChecks}
          className={`flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium ring-1 ${
            errorCount ? "bg-rose-50 text-rose-700 ring-rose-200" : warnCount ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-emerald-50 text-emerald-700 ring-emerald-200"
          }`}
          title="Open the wiring checks in the Run panel"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${errorCount ? "bg-rose-600" : warnCount ? "bg-amber-500" : "bg-emerald-600"}`} />
          {errorCount
            ? `${errorCount} problem${errorCount === 1 ? "" : "s"}`
            : warnCount
              ? `${warnCount} warning${warnCount === 1 ? "" : "s"}`
              : "Wiring looks OK"}
        </button>

        <div className="ml-auto flex items-center gap-0.5">
          <button type="button" className={iconBtn} onClick={undo} disabled={!h.past.length} title={h.past.length ? `Undo ${h.past[h.past.length - 1].label} (Ctrl Z)` : "Undo (Ctrl Z)"} aria-label="Undo">
            <LabIcon name="undo" />
          </button>
          <button type="button" className={iconBtn} onClick={redo} disabled={!h.future.length} title="Redo (Ctrl Y)" aria-label="Redo">
            <LabIcon name="redo" />
          </button>
          {/* Rotate / delete / zoom have shortcuts (R, Del, + − 0) and the part's own buttons; on narrow screens they step aside. */}
          <span className="hidden items-center gap-0.5 xl:flex">
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <button type="button" className={iconBtn} onClick={() => rotate(selection.parts)} disabled={!selection.parts.length} title="Rotate (R)" aria-label="Rotate selection">
            <LabIcon name="rotate" />
          </button>
          <button type="button" className={iconBtn} onClick={() => remove(selection)} disabled={!selection.parts.length && !selection.wire} title="Delete (Del)" aria-label="Delete selection">
            <LabIcon name="trash" />
          </button>
          </span>
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <div className="mr-1 flex overflow-hidden rounded-md border border-slate-200 text-[12px]" role="group" aria-label="Bench view">
            {[
              ["3d", "3D"],
              ["2d", "2D"],
              ["schematic", "Schematic"]
            ].map(([id, label]) => {
              const on = id === "schematic" ? schematic : id === "3d" ? view3d : !view3d && !schematic;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  disabled={id === "3d" && !webgl}
                  title={id === "3d" ? (webgl ? "3D bench: real parts you can look around" : "3D needs WebGL, which this browser has turned off") : id === "2d" ? "2D breadboard view" : "Schematic: the circuit as a diagram, drawn from your wiring (read-only)"}
                  onClick={() => setLayout((l) => ({ ...l, view: id }))}
                  className={`h-7 px-2.5 ${on ? "bg-slate-900 font-semibold text-white" : "bg-white text-slate-600 hover:bg-slate-50"} disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <span className="hidden items-center gap-0.5 lg:flex">
          <button type="button" className={iconBtn} onClick={() => canvasRef.current?.zoomBy(1 / 1.2)} title="Zoom out (−)" aria-label="Zoom out">
            <LabIcon name="minus" />
          </button>
          <button type="button" className={iconBtn} onClick={() => canvasRef.current?.zoomBy(1.2)} title="Zoom in (+)" aria-label="Zoom in">
            <LabIcon name="plus" />
          </button>
          <button type="button" className={iconBtn} onClick={() => canvasRef.current?.fitView()} title="Fit to screen (0)" aria-label="Fit to screen">
            <LabIcon name="fit" />
          </button>
          </span>
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <button type="button" className={`${btn} h-8`} onClick={() => setVersionsOpen(true)} title="Saved versions" aria-label="Versions">
            <LabIcon name="history" className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Versions</span>
          </button>
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <button type="button" className={`${iconBtn} ${layout.library ? "text-slate-900" : ""}`} onClick={() => setLayout((l) => ({ ...l, library: !l.library }))} title="Parts library" aria-label="Toggle parts library" aria-pressed={layout.library}>
            <LabIcon name="panelLeft" />
          </button>
          <button type="button" className={`${iconBtn} ${layout.dock ? "text-slate-900" : ""}`} onClick={() => setLayout((l) => ({ ...l, dock: !l.dock }))} title="Code and Serial Monitor" aria-label="Toggle code panel" aria-pressed={layout.dock}>
            <LabIcon name="panelBottom" />
          </button>
          <button type="button" className={`${iconBtn} ${layout.rightOpen !== false ? "text-slate-900" : ""}`} onClick={() => setLayout((l) => ({ ...l, rightOpen: l.rightOpen === false }))} title="Side panel" aria-label="Toggle side panel" aria-pressed={layout.rightOpen !== false}>
            <LabIcon name="panelRight" />
          </button>
          <button type="button" className={`${iconBtn} text-[13px] font-semibold`} onClick={() => setHelpOpen(true)} title="How to wire and keyboard shortcuts" aria-label="How to wire and keyboard shortcuts" data-help-button>
            ?
          </button>
          <span className="mx-1 h-5 w-px bg-slate-200" />
          {uploading ? (
            <button type="button" onClick={uploadApi.cancel} className={`${btnPrimary} h-8`} data-upload-button="uploading" title={`${uploadApi.state.detail || "Uploading"} — click to cancel`}>
              <Spinner className="h-3.5 w-3.5" />
              Uploading {uploadApi.state.percent || 0}%
            </button>
          ) : runBusy || sim.on ? (
            <button type="button" onClick={stopSim} className={`${btnPrimary} h-8`} data-run-button={runBusy && !running ? "compiling" : "stop"} title={running ? "Stop the sketch" : runBusy ? "Cancel" : "Stop checking the circuit"}>
              {runBusy && !running ? <Spinner className="h-3.5 w-3.5" /> : <LabIcon name="stop" className="h-3.5 w-3.5" />}
              {runBusy && !running ? "Compiling…" : "Stop"}
            </button>
          ) : (
            <div className="relative flex" data-start-group>
              <button
                type="button"
                onClick={startMain}
                disabled={!canRun && !circuit.components.length}
                className={`${btnPrimary} h-8 rounded-r-none`}
                data-run-button={canRun ? "run" : "check"}
                title={canRun ? "Compile your sketch and run it on a virtual board: LEDs light, buttons work, Serial prints" : `Check the circuit: which LEDs light, what each pin reads. ${runApi.unavailable}`}
              >
                <LabIcon name="play" className="h-3.5 w-3.5" />
                Start
              </button>
              <button type="button" onClick={() => setStartMenu((o) => !o)} className={`${btnPrimary} h-8 rounded-l-none border-l border-slate-700 px-1.5`} aria-label="More ways to start" aria-expanded={startMenu} aria-haspopup="menu" data-start-more>
                <LabIcon name="chevronDown" className="h-3.5 w-3.5" />
              </button>
              {startMenu ? (
                <div role="menu" className="absolute right-0 top-9 z-40 w-64 rounded-lg border border-slate-200 bg-white p-1 shadow-lg" onKeyDown={(e) => e.key === "Escape" && setStartMenu(false)}>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canRun}
                    onClick={() => {
                      setStartMenu(false);
                      void runApi.start();
                    }}
                    className="block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    data-start-option="run"
                  >
                    <span className="block text-[12.5px] font-medium text-slate-900">Run the sketch</span>
                    <span className="block text-[11.5px] leading-snug text-slate-500">{canRun ? `On a virtual ${runApi.boardName || "board"}, with the circuit` : runApi.unavailable}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!circuit.components.length}
                    onClick={() => {
                      setStartMenu(false);
                      startSim();
                    }}
                    className="block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    data-start-option="check"
                  >
                    <span className="block text-[12.5px] font-medium text-slate-900">Check circuit only</span>
                    <span className="block text-[11.5px] leading-snug text-slate-500">Estimate voltages without running the code</span>
                  </button>
                </div>
              ) : null}
            </div>
          )}
          {!uploading ? (
            <button
              type="button"
              onClick={() => void uploadApi.start()}
              disabled={Boolean(uploadApi.unavailable) || runBusy}
              className={`${btn} ml-1 h-8`}
              data-upload-button="upload"
              title={uploadApi.unavailable || `Compile your sketch and write it to an ${uploadApi.boardName} plugged into this computer with USB`}
            >
              <LabIcon name="upload" className="h-3.5 w-3.5" />
              Upload
            </button>
          ) : null}
        </div>
      </div>

      {isPausedBoard(board) ? (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[13px] text-slate-700" data-paused-board>
          <span>
            {getBoardProfile(board)?.name} projects are on hold in this version of the Lab. You can still open and edit this one. To run it on screen, switch to the Arduino Uno and put an Uno on the bench in place of the ESP32.
          </span>
          <button type="button" onClick={() => changeBoard("arduino-uno")} className={`${btn} ml-auto h-8`}>
            Switch to Arduino Uno
          </button>
        </div>
      ) : null}
            {saveState === "conflict" ? (
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-900">
          <span>This project was changed in another tab or window, so your recent changes here aren't saved yet.</span>
          <span className="ml-auto flex gap-2">
            <button
              type="button"
              className={`${btn} h-8`}
              onClick={async () => {
                if (!window.confirm("Load the other version? Your unsaved changes in this tab will be lost.")) return;
                try {
                  const { project } = await labFetch(`/api/projects/${projectId}`);
                  initFrom(project);
                } catch (e) {
                  notice(e.message, "error");
                }
              }}
            >
              Load the other version
            </button>
            <button
              type="button"
              className={`${btnPrimary} h-8`}
              onClick={() => {
                if (!window.confirm("Save this tab's version over the other one? The other tab's latest edits will be replaced (Versions may still have an earlier copy).")) return;
                revisionRef.current = conflictRevision;
                // Send every field so the stored project becomes exactly this tab's version.
                savedRef.current = { name: null, description: null, board: null, circuit: null, files: null, guide: undefined };
                conflictRef.current = false;
                setConflictRevision(null);
                void saveNow();
              }}
            >
              Keep this version
            </button>
          </span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {layout.library ? (
          <>
            <aside className="flex shrink-0 flex-col bg-white" style={{ width: layout.libraryW }} aria-label="Parts library">
              <LibraryPanel onAdd={(type) => addPart(type)} thumbs={thumbs} />
            </aside>
            <Splitter direction="x" label="Resize parts library" onDrag={(d) => setLayout((l) => ({ ...l, libraryW: Math.min(Math.max(l.libraryW + d, 200), 460) }))} />
          </>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1" data-bench-area>
            {schematic ? (
              <SchematicView
                ref={canvasRef}
                circuit={circuit}
                netlist={netlist}
                selection={selection}
                onSelect={(id, add) => setSelection((sel) => (!id ? { parts: [], wire: null } : { parts: add ? (sel.parts.includes(id) ? sel.parts.filter((x) => x !== id) : [...sel.parts, id]) : [id], wire: null }))}
              />
            ) : view3d ? (
              <BenchBoundary
                key="3d"
                onFail={() => {
                  setLayout((l) => ({ ...l, view: "2d" }));
                  notice("The 3D bench couldn't start in this browser, so the 2D view is shown.", "warning");
                }}
              >
                <Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center gap-2 bg-[#e9edf2] text-[13px] text-slate-500">
                      <Spinner /> Loading 3D bench…
                    </div>
                  }
                >
                  <Scene3D ref={canvasRef} {...canvasProps} />
                </Suspense>
              </BenchBoundary>
            ) : (
              <CircuitCanvas ref={canvasRef} {...canvasProps} />
            )}
            {benchControl ? (
              <div className="absolute bottom-3 right-3 z-20 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-sm" data-bench-control={benchControl.comp.id}>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <span className="truncate text-[12.5px] font-semibold text-slate-900">{partName(circuit, benchControl.comp)}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">{running ? "the sketch reads it live" : "set it here"}</span>
                </div>
                <PartControl
                  name={partName(circuit, benchControl.comp)}
                  comp={benchControl.comp}
                  def={benchControl.def}
                  value={sim.parts[benchControl.comp.id] ?? defaultControl(benchControl.def.type)}
                  onChange={(v) => setSim((s) => ({ ...s, parts: { ...s.parts, [benchControl.comp.id]: v } }))}
                />
              </div>
            ) : null}
            {schematic ? null : <WireTray
              prefs={layout.wire}
              onPrefs={(patch) => setLayout((l) => ({ ...l, wire: { ...l.wire, ...patch } }))}
              wire={selection.wire && circuit.layout.wires[selection.wire] ? { id: selection.wire, ...circuit.layout.wires[selection.wire] } : null}
              onEditWire={(id, patch) => commit(updateWire(live.current.circuit, id, patch), patch.style ? "Wire type" : "Wire colour")}
            />}
          </div>
          {layout.dock ? (
            <Splitter direction="y" label="Resize code panel" onDrag={(d) => setLayout((l) => ({ ...l, dockH: Math.min(Math.max(l.dockH - d, 140), Math.round(window.innerHeight * 0.7)) }))} />
          ) : null}
          <div className={`${layout.dock ? "flex" : "hidden"} shrink-0 flex-col border-t border-slate-200`} style={{ height: layout.dockH }}>
            <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-slate-50 px-2" role="tablist">
              {[
                ["code", "Code"],
                ["serial", "Serial Monitor"],
                ["plot", "Serial Plotter"]
              ].map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={layout.dockTab === id}
                  onClick={() => setLayout((l) => ({ ...l, dockTab: id }))}
                  className={`border-b-2 px-2.5 py-1.5 text-[12.5px] ${layout.dockTab === id ? "border-slate-900 font-semibold text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                >
                  {text}
                </button>
              ))}
              <button
                type="button"
                onClick={writeFromCircuit}
                className="ml-auto flex h-6 items-center gap-1 rounded px-2 text-[12px] text-slate-600 hover:bg-white hover:text-slate-900"
                title="Write a starting sketch from the wired pins (you review it before anything changes)"
              >
                <LabIcon name="file" className="h-3.5 w-3.5" />
                From circuit
              </button>
              <span className="text-[11.5px] text-slate-400">{boardProfile?.name}</span>
            </div>
            <div className="relative min-h-0 flex-1">
              <div className={`absolute inset-0 flex flex-col ${layout.dockTab === "code" ? "" : "invisible"}`}>
                <div className="relative min-h-0 flex-1">
                <CodeEditor
                  projectId={projectId}
                  files={files}
                  activeFile={activeFile}
                  onActiveFileChange={setActiveFile}
                  onChange={(fname, content) => setFiles((list) => list.map((f) => (f.name === fname ? { ...f, content } : f)))}
                  onFilesChange={setFiles}
                  externalVersion={externalVersion}
                  onNotice={notice}
                  reveal={reveal}
                  markers={runApi.markers}
                />
                </div>
                {runApi.run.status === "failed" ? <CompileProblems run={runApi.run} onShow={showInCode} onClose={runApi.dismiss} /> : null}
              </div>
              <div className={`absolute inset-0 ${layout.dockTab === "serial" ? "" : "invisible"}`}>
                <SerialMonitor
                  defaultBaud={boardProfile?.serial.defaultBaud}
                  bufferRef={serialBufferRef}
                  visible={layout.dock && layout.dockTab === "serial"}
                  onNotice={notice}
                  virtual={{ active: running, baud: runApi.run.baud ?? null, boardName: boardProfile?.name || "board", subscribe: runApi.serial.subscribe, send: runApi.serial.send }}
                  controlRef={monitorRef}
                  onLines={serialFeed.emit}
                />
              </div>
              <div className={`absolute inset-0 ${layout.dockTab === "plot" ? "" : "invisible"}`}>
                <SerialPlotter feed={serialFeed} />
              </div>
            </div>
          </div>
        </div>

        {layout.rightOpen !== false ? (
          <>
            <Splitter direction="x" label="Resize side panel" onDrag={(d) => setLayout((l) => ({ ...l, right: Math.min(Math.max(l.right - d, 280), 620) }))} />
            <aside className="flex shrink-0 flex-col bg-white" style={{ width: layout.right }} aria-label="Side panel">
              <div className="flex shrink-0 items-center border-b border-slate-200 px-1" role="tablist">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={rightTab === t.id}
                    onClick={() => setLayout((l) => ({ ...l, rightTab: t.id }))}
                    className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-[12.5px] ${rightTab === t.id ? "border-slate-900 font-semibold text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
                  >
                    {t.label}
                    {t.badge ? <span className={`rounded-full px-1.5 text-[10.5px] font-semibold text-white ${t.tone}`}>{t.badge}</span> : null}
                  </button>
                ))}
                <select value={level} onChange={(e) => setLevel(e.target.value)} className="ml-auto mr-1 h-7 rounded-md border border-slate-200 bg-white px-1.5 text-[12px] text-slate-600" aria-label="Your level" title={LEVELS.find((l) => l.id === level)?.hint} data-level-select>
                  {LEVELS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative min-h-0 flex-1">
                {guided ? (
                  <div className={`absolute inset-0 overflow-y-auto ${rightTab === "guide" ? "" : "hidden"}`} data-pane="guide">
                    <GuideTab
                      project={guided}
                      guide={guide}
                      onGuide={setGuide}
                      board={boardProfile}
                      circuit={circuit}
                      netlist={netlist}
                      codeLink={codeLink}
                      files={codeFiles}
                      dc={dc}
                      controls={sim.parts}
                      running={running}
                      runLaunch={runApi.run.launch ?? null}
                      serialSubscribe={runApi.serial.subscribe}
                      run={{ status: runApi.run.status, canRun, why: runApi.unavailable, onStart: () => void runApi.start() }}
                      next={nextProject}
                      onUseCode={applyGuidedCode}
                      onShowMe={showGuideHint}
                      onConcept={setConcept}
                      onBuildSheet={() => setSheetOpen(true)}
                      onNext={() => void startNext()}
                      nextBusy={nextBusy}
                    />
                  </div>
                ) : null}
                <div className={`absolute inset-0 overflow-y-auto ${rightTab === "inspect" ? "" : "hidden"}`} data-pane="inspect">
                  <PropertiesPanel
                    circuit={circuit}
                    netlist={netlist}
                    selection={selection}
                    boardId={board}
                    issues={issues}
                    project={{ description }}
                    level={level}
                    highlighted={highlight}
                    onHighlight={setHighlight}
                    onUpdatePart={(id, patch) => commit(updateComponent(live.current.circuit, id, patch), `Edit ${id}`)}
                    onUpdateWire={(id, patch) => commit(updateWire(live.current.circuit, id, patch), patch.style ? "Wire type" : "Wire colour")}
                    onDelete={remove}
                    onRotate={rotate}
                    onDescription={setDescription}
                    onBuildSheet={() => setSheetOpen(true)}
                  />
                </div>
                <div className={`absolute inset-0 overflow-y-auto ${rightTab === "run" ? "" : "hidden"}`} data-pane="run">
                  <SimPanel
                    on={sim.on}
                    dc={dc}
                    sim={simInputs}
                    run={running ? { ...runApi.run, waves: runApi.waves } : null}
                    devices={runDevs}
                    codeIssues={codeLink.issues}
                    level={level}
                    start={{ canRun, why: runApi.unavailable, boardName: runApi.boardName || boardProfile?.name || "board", onRun: () => void runApi.start() }}
                    onShowCode={showInCode}
                    onFixCode={fixCode}
                    circuit={circuit}
                    netlist={netlist}
                    fromCode={sim.fromCode}
                    onStart={startSim}
                    onStop={stopSim}
                    onPinMode={(ref, mode) => setSim((s) => ({ ...s, pins: { ...s.pins, [ref]: mode } }))}
                    onControl={(id, value) => setSim((s) => ({ ...s, parts: { ...s.parts, [id]: value } }))}
                    onResetFromCode={() => {
                      const pins = seedPins();
                      setSim((s) => ({ ...s, pins, fromCode: Object.keys(pins).length > 0 }));
                    }}
                    onFocusIssue={onFocusIssue}
                    onConcept={setConcept}
                  />
                  <section data-wiring-checks>
                    <h3 className="px-3 pt-3 text-[12px] font-semibold text-slate-600">Wiring checks</h3>
                    <ChecksPanel
                      issues={issues}
                      onFocusIssue={onFocusIssue}
                      hasParts={circuit.components.length > 0}
                      onConcept={setConcept}
                      code={sim.on ? null : { issues: codeLink.issues, hasBoard: Boolean(codeLink.boardInst), boardName: boardProfile?.name, onShow: showInCode, onFix: fixCode, onWrite: writeFromCircuit }}
                    />
                  </section>
                </div>
                <div className={`absolute inset-0 flex flex-col ${rightTab === "help" ? "" : "hidden"}`} data-pane="help">
                  <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-3 py-2 text-[12px] text-slate-500">
                    <span>Guides:</span>
                    <button type="button" onClick={() => setHelpOpen(true)} className="font-medium text-slate-700 underline-offset-2 hover:text-slate-900 hover:underline">
                      How to wire and shortcuts
                    </button>
                  </div>
                  <AssistantPanel
                    projectId={projectId}
                    selection={selection}
                    activeFile={activeFile}
                    serialBufferRef={serialBufferRef}
                    flushSave={saveNow}
                    onApplyCircuit={applyAssistantCircuit}
                    onReviewCode={reviewCode}
                  />
                </div>
              </div>
            </aside>
          </>
        ) : null}
      </div>

      {versionsOpen ? (
        <VersionsDialog
          projectId={projectId}
          flushSave={saveNow}
          getRevision={() => revisionRef.current}
          onClose={() => setVersionsOpen(false)}
          onRestored={(project) => {
            initFrom(project);
            setVersionsOpen(false);
            notice("Version restored. What you had before is saved in Versions.");
          }}
        />
      ) : null}
      {helpOpen ? (
        <Modal title="How to use the bench" onClose={() => setHelpOpen(false)} footer={<button type="button" onClick={() => setHelpOpen(false)} className={`${btn} h-8`}>Close</button>}>
          <div className="-mx-3 -my-1" data-help-dialog>
            <HelpGuides />
          </div>
        </Modal>
      ) : null}
      {concept ? <ConceptCard id={concept} onClose={() => setConcept(null)} /> : null}
      {sheetOpen ? <BuildSheet name={name} board={boardProfile} circuit={circuit} netlist={netlist} files={files} guided={guided} onClose={() => setSheetOpen(false)} /> : null}
      <LabTour ready={load.status === "ready"} guided={Boolean(guided)} />
      {diff ? (
        <CodeDiffModal fileName={diff.file} original={diff.original} modified={diff.modified} isNew={diff.isNew} source={diff.source} note={diff.note} onApply={applyDiff} onClose={() => setDiff(null)} />
      ) : null}
      {uploadApi.confirm ? (
        <Modal
          title={`Upload to this port?`}
          onClose={uploadApi.dismissConfirm}
          footer={
            <>
              <button type="button" onClick={uploadApi.dismissConfirm} className={`${btn} h-8`}>
                Cancel
              </button>
              <button type="button" onClick={uploadApi.confirmed} className={`${btnPrimary} h-8`} data-upload-confirm>
                It's an {uploadApi.boardName} — upload
              </button>
            </>
          }
        >
          <div className="space-y-2 text-[13px] leading-relaxed text-slate-700" data-upload-ask>
            <p>{uploadApi.confirm.check.message}</p>
            <p className="text-slate-500">
              Upload resets the board on this port, then writes only if it answers as an Arduino bootloader with an ATmega328P chip. An ESP32 can't answer that way, so its firmware is never written — but it would restart.
            </p>
            {uploadApi.confirm.check.id ? <p className="font-mono text-[12px] text-slate-400">USB {uploadApi.confirm.check.id}</p> : null}
          </div>
        </Modal>
      ) : null}
      <LabToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
