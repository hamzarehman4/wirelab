"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Component, Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BOARD_ID, getBoardProfile, isPausedBoard } from "../lib/boards";
import { LAB_LIMITS, PITCH, WIRE_COLOR_IDS, WIRE_STYLE_IDS } from "../lib/constants";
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
import { readRef } from "../lib/answerRefs";
import { askAboutCode } from "../lib/assistantAsk";
import { checkPatch } from "../lib/assistantParse";
import { applyEdits, checkCodeLink, pinStatesFromCode } from "../lib/codeLink";
import { generateSketch } from "../lib/codegen";
import { defaultControl, solveDC } from "../lib/dc";
import { SENSOR_CONTROLS } from "../lib/sensorControls";
import { applyRun, withScreens } from "../lib/avr/link";
import { cleanProjectName, emptyCircuit, sanitizeCircuit } from "../lib/schema";
import { validateCircuit } from "../lib/validate";
import AiSettings from "./AiSettings";
import AssistantPanel from "./AssistantPanel";
import CircuitCanvas from "./CircuitCanvas";
import CodeEditor, { CodeDiffModal } from "./CodeEditor";
import { ChecksPanel, HelpGuides, LibraryPanel, PropertiesPanel, useLabThumbs } from "./LabPanels";
import { useLevel } from "./useLevel";
import { partName } from "../lib/names";
import SerialMonitor from "./SerialMonitor";
import SerialPlotter from "./SerialPlotter";
import SimPanel, { CompileProblems, Control as PartControl, liveText } from "./SimPanel";
import { sourceOnly, useRun } from "./useRun";
import { useUpload } from "./useUpload";
import { setTheme } from "./useTheme";
import { ConceptCard, GuideTab } from "./GuidePanel";
import BuildSheet from "./BuildSheet";
import SchematicView from "./SchematicView";
import LabTour from "./LabTour";
import BenchControls, { benchCard } from "./BenchControls";
import CommandPalette from "./CommandPalette";
import WorkspaceBar from "./WorkspaceBar";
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
const WIDE = 1360; // from here the side panel starts open
const NARROW = 900; // below this a panel covers the bench instead of sharing it
const GAP = 10; // around the floating panels
const STRIP = 44; // a closed side panel: its icons
let clipboard = null; // copied parts, shared between projects in this tab

const typingTarget = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.(".monaco-editor"));

/** Drag a floating panel's edge to resize it. `edge` is the side of the panel it sits on. */
function EdgeHandle({ edge, onDrag, label }) {
  const start = useRef(null);
  const across = edge !== "top";
  const place = { left: "-left-2 inset-y-3 w-2", right: "-right-2 inset-y-3 w-2", top: "-top-2 inset-x-3 h-2" }[edge];
  return (
    <div
      role="separator"
      aria-orientation={across ? "vertical" : "horizontal"}
      aria-label={label}
      className={`absolute z-10 rounded-full transition-colors hover:bg-accent/50 ${place} ${across ? "cursor-col-resize" : "cursor-row-resize"}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const d = across ? e.clientX - start.current.x : e.clientY - start.current.y;
        start.current = { x: e.clientX, y: e.clientY };
        onDrag(d);
      }}
      onPointerUp={() => {
        start.current = null;
      }}
    />
  );
}

const tabClass = (on) =>
  `flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? "bg-slate-100 font-semibold text-slate-900" : "text-slate-500 hover:text-slate-900"}`;

const stripBtn =
  "relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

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

const reasonLabel = (r) => (r === "auto" ? "Automatic" : r === "before-restore" ? "Before restoring" : "Saved version");

function loadLayout() {
  const fixed = { library: true, libraryW: 236, right: 330, rightOpen: true, dock: true, dockH: 260, rightTab: "inspect", dockTab: "code", view: "3d", wire: { color: "auto", style: "jumper" } };
  if (typeof window === "undefined") return fixed;
  const base = { ...fixed, rightOpen: window.innerWidth >= WIDE };
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) || "{}");
    const merged = { ...base, ...saved };
    if (!merged.wire || typeof merged.wire !== "object") merged.wire = base.wire;
    if (!WIRE_COLOR_IDS.includes(merged.wire.color) && merged.wire.color !== "auto") merged.wire = { ...merged.wire, color: "auto" };
    if (!WIRE_STYLE_IDS.includes(merged.wire.style)) merged.wire = { ...merged.wire, style: "jumper" };
    if (!(merged.libraryW >= 200 && merged.libraryW <= 460)) merged.libraryW = base.libraryW;
    // Side tabs before the 3-tab panel: Properties/Connections → Inspector, Checks/Simulate → Run, Assistant → Help.
    merged.rightTab = { properties: "inspect", connections: "inspect", checks: "run", simulate: "run", help: "assistant" }[merged.rightTab] || merged.rightTab;
    if (!["guide", "inspect", "run", "assistant"].includes(merged.rightTab)) merged.rightTab = "inspect";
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [question, setQuestion] = useState(null); // asked from the search box: { text, n }
  const [winW, setWinW] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  const [helpOpen, setHelpOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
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
  const [serialSource, setSerialSource] = useState(null); // whose lines those are: "virtual", "usb" or none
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
    runApi.dismiss(); // the compiler's complaints were about the old code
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
  // The Checks pill opens the Run panel at the wiring checks.
  const openChecks = () => {
    setLayout((l) => ({ ...l, rightOpen: true, rightTab: "run" }));
    requestAnimationFrame(() => document.querySelector("[data-wiring-checks]")?.scrollIntoView({ block: "start" }));
  };
  // A sketch started running → show it working: Simulate on, its tab open, Serial if the sketch uses it.
  useEffect(() => {
    if (!running) return;
    setSim((s) => (s.on ? s : { ...s, on: true, pins: seedPins(), fromCode: true }));
    // A guided project keeps the Guide open: its "Try it" step is watching the run. Someone who cleared
    // the bench wants to watch the circuit, and on a phone the side panel would cover it.
    setLayout((l) => {
      if (!l.library && !l.dock && !l.rightOpen) return l;
      return {
        ...l,
        rightOpen: l.rightOpen || window.innerWidth >= NARROW,
        rightTab: l.rightTab === "guide" && guide ? "guide" : "run",
        ...(codeLink.scan?.serial ? { dock: true, dockTab: l.dockTab === "plot" ? "plot" : "serial" } : {})
      };
    });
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

  /* ── search (Ctrl / ⌘ K) ── */
  const actions = useMemo(() => {
    const show = (patch) => setLayout((l) => ({ ...l, ...patch }));
    return [
      running || sim.on || runBusy
        ? { id: "stop", label: "Stop", icon: "stop", keywords: "halt end", run: () => runRef.current.stop() }
        : { id: "start", label: "Start", text: "Compile the sketch and run the circuit", icon: "play", keywords: "run simulate play", run: () => runRef.current.start() },
      { id: "ask", label: "Open the assistant", icon: "sparkle", keywords: "ai chat help ask", run: () => show({ rightOpen: true, rightTab: "assistant" }) },
      { id: "code", label: "Show the code", icon: "code", keywords: "sketch editor", run: () => show({ dock: true, dockTab: "code" }) },
      { id: "serial", label: "Show the Serial Monitor", icon: "chat", keywords: "print output console", run: () => show({ dock: true, dockTab: "serial" }) },
      { id: "plot", label: "Show the Serial Plotter", icon: "sliders", keywords: "graph chart", run: () => show({ dock: true, dockTab: "plot" }) },
      { id: "checks", label: "Check my wiring", icon: "check", keywords: "problems errors warnings", run: () => runRef.current.checks() },
      ...(webgl ? [{ id: "v3", label: "3D view", icon: "target", keywords: "bench look", run: () => show({ view: "3d" }) }] : []),
      { id: "v2", label: "2D view", icon: "target", keywords: "bench flat", run: () => show({ view: "2d" }) },
      { id: "vs", label: "Schematic view", icon: "target", keywords: "diagram", run: () => show({ view: "schematic" }) },
      { id: "fit", label: "Fit everything in view", icon: "fit", keywords: "zoom centre center", run: () => canvasRef.current?.fitView() },
      { id: "focus", label: "Clear the bench of panels", text: "Hide the parts, code and side panels", icon: "panelRight", keywords: "focus full screen hide", run: () => show({ library: false, dock: false, rightOpen: false }) },
      { id: "panels", label: "Show all panels", icon: "panelLeft", keywords: "parts code inspector", run: () => show({ library: true, dock: true, rightOpen: true }) },
      { id: "write", label: "Write a sketch from the circuit", icon: "file", keywords: "generate code from wiring", run: () => runRef.current.write() },
      { id: "sheet", label: "Build it for real", text: "Parts list and wiring table to print", icon: "print", keywords: "print", run: () => setSheetOpen(true) },
      { id: "versions", label: "Versions", icon: "history", keywords: "restore save history", run: () => setVersionsOpen(true) },
      { id: "ai", label: "AI settings", text: "Providers, keys and models for the assistant", icon: "sliders", keywords: "assistant key openai claude gemini ollama groq openrouter model", run: () => setAiOpen(true) },
      { id: "help", label: "How to wire, and shortcuts", icon: "book", keywords: "keyboard keys", run: () => setHelpOpen(true) },
      { id: "light", label: "Light theme", icon: "sun", keywords: "appearance colour", run: () => setTheme("light") },
      { id: "dark", label: "Dark theme", icon: "sun", keywords: "appearance colour night", run: () => setTheme("dark") }
    ];
  }, [running, sim.on, runBusy, webgl]);
  const runRef = useRef({});
  runRef.current = { start: startMain, stop: stopSim, checks: openChecks, write: writeFromCircuit, toggle: () => (runBusy || sim.on ? stopSim() : canRun || live.current.circuit.components.length ? startMain() : undefined) };
  /* ── the assistant ── */
  const askAssistant = useCallback((text) => {
    setLayout((l) => ({ ...l, rightOpen: true, rightTab: "assistant", ...(window.innerWidth < NARROW ? { library: false } : {}) }));
    setQuestion({ text, n: Date.now() });
  }, []);
  const askCode = useCallback((at) => askAssistant(askAboutCode(at).text), [askAssistant]);
  // A failed compile is about the code as it was: once that changes, it's old news.
  const failedSources = runApi.run.status === "failed" ? runApi.run.sources : null;
  const compileFailed = useMemo(() => failedSources !== null && failedSources === JSON.stringify(sourceOnly(files)), [failedSources, files]);
  const fileNames = useMemo(() => files.map((f) => f.name), [files]);
  const allIssues = useMemo(() => [...issues, ...codeLink.issues, ...(dc?.issues || [])], [issues, codeLink.issues, dc?.issues]);
  /** What the assistant can't read from the saved project: the last compile, and the bench while it is powered. */
  const nowRef = useRef(null);
  nowRef.current = () => ({
    level,
    compile: runApi.run.status === "failed" ? runApi.run.errors.slice(0, 12).map(({ file, line, message, severity }) => ({ file, line, message, severity })) : [],
    compileOld: runApi.run.status === "failed" && !compileFailed,
    running,
    seconds: Math.round((runApi.run.timeMs || 0) / 1000),
    readings: dc ? circuit.components.map((c) => ({ id: c.id, text: liveText(c, dc.parts[c.id], sim.parts[c.id]) })).filter((r) => r.text) : [],
    problems: (dc?.issues || []).map((i) => `${i.title}. ${i.detail}`)
  });
  const getNow = useCallback(() => nowRef.current(), []);
  const getProject = useCallback(() => ({ circuit: live.current.circuit, files: live.current.files, board: live.current.board }), []);
  /** A part, pin or line named in an answer. */
  const showRefRef = useRef(null);
  showRefRef.current = (ref) => {
    const at = readRef(ref);
    if (window.innerWidth < NARROW) setLayout((l) => ({ ...l, rightOpen: false })); // it covers the bench on a phone
    if (at.file) return showInCode(at);
    if (!live.current.circuit.components.some((c) => c.id === at.part)) return undefined;
    setSelection({ parts: [at.part], wire: null });
    setHighlight(at.pin ? [at.pin] : null);
    return undefined;
  };
  const showRef = useCallback((ref) => showRefRef.current(ref), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const openAi = useCallback(() => setAiOpen(true), []);
  const closeAi = useCallback(() => setAiOpen(false), []);

  useEffect(() => {
    const onResize = () => setWinW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  /* ── keyboard ── */
  // These two work while typing in the editor too, so they listen ahead of it.
  useEffect(() => {
    if (load.status !== "ready") return undefined;
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || document.querySelector("[role=dialog]:not([data-lab-tour])")) return;
      if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(true);
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        runRef.current.toggle();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [load.status]);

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
  // The bench fills the window and the panels float over it; `insets` is what they cover, so the views
  // can centre the circuit in the part you can see.
  const narrow = winW < NARROW;
  const rightOpen = layout.rightOpen !== false;
  const showPanel = (side) => setLayout((l) => ({ ...l, ...(side === "library" ? { library: true, ...(narrow ? { rightOpen: false } : {}) } : { rightOpen: true, rightTab: side, ...(narrow ? { library: false } : {}) }) }));
  const insets = {
    top: GAP,
    left: GAP + (layout.library && !narrow ? layout.libraryW + GAP : STRIP + GAP),
    right: GAP + (rightOpen && !narrow ? layout.right + GAP : STRIP + GAP),
    bottom: GAP + (layout.dock ? layout.dockH : 38) + GAP
  };
  const canvasProps = {
    insets,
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
    ...(guided ? [{ id: "guide", label: "Guide", icon: "book" }] : []),
    { id: "inspect", label: "Inspector", icon: "sliders" },
    { id: "run", label: "Run", icon: "bolt", badge: runErr || runWarn, tone: runErr ? "bg-rose-600" : "bg-amber-500" },
    { id: "assistant", label: "Assistant", icon: "sparkle" }
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface" data-workspace>
      <WorkspaceBar
        name={name}
        nameDraft={nameDraft}
        onNameDraft={setNameDraft}
        onCommitName={commitName}
        onLeave={leave}
        board={board}
        onBoard={changeBoard}
        save={{ state: saveState, error: saveError, onRetry: () => void saveNow() }}
        checks={{ errors: errorCount, warnings: warnCount, onOpen: openChecks }}
        view={schematic ? "schematic" : view3d ? "3d" : "2d"}
        webgl={webgl}
        onView={(view) => setLayout((l) => ({ ...l, view }))}
        history={{ undo, redo, past: h.past.length ? h.past[h.past.length - 1].label : "", future: h.future.length > 0 }}
        onVersions={() => setVersionsOpen(true)}
        onSearch={() => setSearchOpen(true)}
        onBuildSheet={() => setSheetOpen(true)}
        onAi={openAi}
        onHelp={() => setHelpOpen(true)}
        level={level}
        onLevel={setLevel}
        run={{
          canRun,
          why: runApi.unavailable,
          hasParts: circuit.components.length > 0,
          boardName: runApi.boardName || "board",
          running,
          busy: runBusy,
          simOn: sim.on,
          onStart: startMain,
          onStop: stopSim,
          onRun: () => void runApi.start(),
          onCheck: startSim,
          uploading,
          uploadPercent: uploadApi.state.percent,
          uploadDetail: uploadApi.state.detail,
          onCancelUpload: uploadApi.cancel
        }}
        upload={{
          onStart: () => void uploadApi.start(),
          disabled: Boolean(uploadApi.unavailable) || runBusy,
          title: uploadApi.unavailable || `Compile your sketch and write it to an ${uploadApi.boardName} plugged into this computer with USB`
        }}
      />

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

      <div className="relative min-h-0 flex-1 overflow-hidden bg-slate-200" data-bench-area>
        <div className="absolute inset-0">
          {schematic ? (
            <SchematicView
              ref={canvasRef}
              insets={insets}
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
                  <div className="flex h-full items-center justify-center gap-2 bg-bench text-[13px] text-slate-500">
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
        </div>

        {/* What sits on the bench itself, between the panels. */}
        <div className="pointer-events-none absolute z-10" style={insets} data-bench-safe>
          <div className="absolute bottom-0 left-0 max-w-full">
            <BenchControls
              showWires={!schematic}
              prefs={layout.wire}
              onPrefs={(patch) => setLayout((l) => ({ ...l, wire: { ...l.wire, ...patch } }))}
              wire={!schematic && selection.wire && circuit.layout.wires[selection.wire] ? { id: selection.wire, ...circuit.layout.wires[selection.wire] } : null}
              onEditWire={(id, patch) => commit(updateWire(live.current.circuit, id, patch), patch.style ? "Wire type" : "Wire colour")}
              onZoom={(f) => canvasRef.current?.zoomBy(f)}
              onFit={() => canvasRef.current?.fitView()}
            />
          </div>
          {benchControl ? (
            <div className={`pointer-events-auto absolute bottom-0 right-0 z-20 w-64 p-3 ${benchCard}`} data-bench-control={benchControl.comp.id}>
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
        </div>

        {/* Parts */}
        {layout.library ? (
          <aside className={`absolute z-20 flex flex-col ${benchCard}`} style={{ left: GAP, top: GAP, bottom: GAP, width: layout.libraryW, maxWidth: `calc(100% - ${GAP * 2}px)` }} aria-label="Parts library">
            <LibraryPanel onAdd={(type) => addPart(type)} thumbs={thumbs} onClose={() => setLayout((l) => ({ ...l, library: false }))} />
            <EdgeHandle edge="right" label="Resize parts library" onDrag={(d) => setLayout((l) => ({ ...l, libraryW: Math.min(Math.max(l.libraryW + d, 200), 460) }))} />
          </aside>
        ) : (
          <div className={`absolute z-20 flex flex-col p-1 ${benchCard}`} style={{ left: GAP, top: GAP, width: STRIP }}>
            <button type="button" onClick={() => showPanel("library")} className={stripBtn} title="Parts library" aria-label="Open the parts library">
              <LabIcon name="plus" />
            </button>
          </div>
        )}

        {/* Code and Serial */}
        <section
          className={`absolute z-10 flex flex-col ${benchCard}`}
          style={{ left: narrow ? GAP : insets.left, right: narrow ? GAP : insets.right, bottom: GAP, height: layout.dock ? layout.dockH : 38 }}
          aria-label="Code and Serial"
        >
          {layout.dock ? <EdgeHandle edge="top" label="Resize code panel" onDrag={(d) => setLayout((l) => ({ ...l, dockH: Math.min(Math.max(l.dockH - d, 140), Math.round(window.innerHeight * 0.7)) }))} /> : null}
          <div className={`flex h-[38px] shrink-0 items-center gap-0.5 px-1.5 ${layout.dock ? "border-b border-slate-200" : ""}`} role="tablist" aria-label="Code and Serial">
            {[
              ["code", "", "Code"],
              ["serial", "Serial ", "Monitor"],
              ["plot", "Serial ", "Plotter"]
            ].map(([id, first, text]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-label={first + text}
                aria-selected={layout.dock && layout.dockTab === id}
                onClick={() => setLayout((l) => ({ ...l, dock: true, dockTab: id }))}
                className={tabClass(layout.dock && layout.dockTab === id)}
              >
                <span>
                  <span className="max-sm:hidden">{first}</span>
                  {text}
                </span>
              </button>
            ))}
            <button
              type="button"
              aria-label="From circuit"
              onClick={writeFromCircuit}
              className={`${tabClass(false)} ml-auto`}
              title="Write a starting sketch from the wired pins (you review it before anything changes)"
            >
              <LabIcon name="file" className="h-3.5 w-3.5" />
              <span className="max-sm:hidden">From circuit</span>
            </button>
            <button type="button" onClick={() => setLayout((l) => ({ ...l, dock: !l.dock }))} className={`${iconBtn} !h-7 !w-7`} title={layout.dock ? "Hide the code panel" : "Show the code panel"} aria-label={layout.dock ? "Hide the code panel" : "Show the code panel"} aria-expanded={layout.dock}>
              <LabIcon name={layout.dock ? "chevronDown" : "chevronUp"} />
            </button>
          </div>
          <div className={`relative min-h-0 flex-1 overflow-hidden rounded-b-xl ${layout.dock ? "" : "hidden"}`}>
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
                  onAsk={askCode}
                />
              </div>
              {runApi.run.status === "failed" ? <CompileProblems run={runApi.run} onShow={showInCode} onClose={runApi.dismiss} onAsk={askAssistant} /> : null}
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
                onSource={setSerialSource}
              />
            </div>
            <div className={`absolute inset-0 ${layout.dockTab === "plot" ? "" : "invisible"}`}>
              <SerialPlotter feed={serialFeed} />
            </div>
          </div>
        </section>

        {/* Side panel. It stays mounted while closed: a guide keeps checking and an answer keeps arriving. */}
        {rightOpen ? null : (
          <div className={`absolute z-20 flex flex-col gap-1 p-1 ${benchCard}`} style={{ right: GAP, top: GAP, width: STRIP }} role="group" aria-label="Side panel">
            {tabs.map((t) => (
              <button key={t.id} type="button" onClick={() => showPanel(t.id)} className={stripBtn} title={t.label} aria-label={t.label}>
                <LabIcon name={t.icon} />
                {t.badge ? <span className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white ${t.tone}`}>{t.badge}</span> : null}
              </button>
            ))}
          </div>
        )}
        <aside className={`absolute z-20 flex-col ${rightOpen ? "flex" : "hidden"} ${benchCard}`} style={{ right: GAP, top: GAP, bottom: GAP, width: layout.right, maxWidth: `calc(100% - ${GAP * 2}px)` }} aria-label="Side panel">
          <EdgeHandle edge="left" label="Resize side panel" onDrag={(d) => setLayout((l) => ({ ...l, right: Math.min(Math.max(l.right - d, 280), 620) }))} />
          <div className="flex h-[42px] shrink-0 items-center gap-0.5 border-b border-slate-200 px-1.5" role="tablist" aria-label="Side panel">
            {tabs.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={rightTab === t.id} onClick={() => setLayout((l) => ({ ...l, rightTab: t.id }))} className={`${tabClass(rightTab === t.id)} !px-2`}>
                {t.label}
                {t.badge ? <span className={`rounded-full px-1.5 text-[10.5px] font-semibold text-white ${t.tone}`}>{t.badge}</span> : null}
              </button>
            ))}
            <button type="button" onClick={() => setLayout((l) => ({ ...l, rightOpen: false }))} className={`${iconBtn} ml-auto !h-7 !w-7`} title="Hide the side panel" aria-label="Hide the side panel">
              <LabIcon name="close" className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-b-xl">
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
                onAsk={askAssistant}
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
                onAsk={askAssistant}
              />
              <section data-wiring-checks>
                <h3 className="px-3 pt-3 text-[12px] font-semibold text-slate-600">Wiring checks</h3>
                <ChecksPanel
                  issues={issues}
                  onFocusIssue={onFocusIssue}
                  hasParts={circuit.components.length > 0}
                  onConcept={setConcept}
                  onAsk={askAssistant}
                  code={sim.on ? null : { issues: codeLink.issues, hasBoard: Boolean(codeLink.boardInst), boardName: boardProfile?.name, onShow: showInCode, onFix: fixCode, onWrite: writeFromCircuit }}
                />
              </section>
            </div>
            <div className={`absolute inset-0 flex flex-col ${rightTab === "assistant" ? "" : "hidden"}`} data-pane="assistant">
              <AssistantPanel
                question={question}
                onSettings={openAi}
                projectId={projectId}
                selection={selection}
                activeFile={activeFile}
                circuit={circuit}
                fileNames={fileNames}
                issues={allIssues}
                run={{ failed: compileFailed, running }}
                serial={serialSource}
                guided={Boolean(guided)}
                hasCode={codeLink.usage.size > 0}
                canCompile={canRun}
                serialBufferRef={serialBufferRef}
                getNow={getNow}
                getProject={getProject}
                flushSave={saveNow}
                onShowRef={showRef}
                onApplyCircuit={applyAssistantCircuit}
                onReviewCode={reviewCode}
              />
            </div>
          </div>
        </aside>
      </div>

      {searchOpen ? <CommandPalette actions={actions} onAdd={addPart} onAsk={askAssistant} onClose={closeSearch} thumbs={thumbs} /> : null}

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
      {aiOpen ? <AiSettings onClose={closeAi} /> : null}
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
      {/* Over the bench, clear of the panels: the assistant's Ask button is in the corner. */}
      <LabToast toast={toast} onDismiss={() => setToast(null)} style={narrow ? (rightOpen ? { bottom: "auto", top: 64 } : undefined) : { right: insets.right, bottom: insets.bottom }} />
    </div>
  );
}
