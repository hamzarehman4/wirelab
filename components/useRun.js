"use client";

/**
 * Run: compile the sketch on the compile service, then run it on the virtual board (a Web Worker).
 *
 * The page gets:
 *   run       — { status: "idle" | "compiling" | "running" | "failed", ... } for the toolbar and panels;
 *   modes     — pin modes the running chip sets (merged into the Simulate inputs);
 *   waves     — measured PWM / servo / tone waveforms per pin;
 *   screens   — what emulated modules show (OLED pixels, LCD text, LED-strip colours) by part id;
 *   markers   — compiler errors and warnings for the editor;
 *   start(), stop(), feed(dc) (the estimate's input levels → the chip), serial { subscribe, send };
 *   devices(list) — modules the sketch can talk to (lib/avr/devices/wiring.js), sent when it changes;
 *   compile() — the HEX on its own, for Upload.
 *
 * Nothing here is saved with the project.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LAB_RUN_BOARDS } from "../lib/constants";
import { chipInputs, runPins } from "../lib/avr/link";
import { labFetch } from "./labApi";

const IDLE = { status: "idle" };
export const sourceOnly = (files) => files.filter((f) => /\.(ino|h|hpp|c|cpp)$/i.test(f.name)).map((f) => ({ name: f.name, content: f.content }));

/**
 * @param {{ projectId: string; board: string; boardInst: string | null; boardName: string; getFiles: () => Array<{ name: string; content: string }>; notice: (m: string, v?: string) => void; onFailed?: (errors: any[]) => void }} opts
 */
export function useRun({ projectId, board, boardInst, boardName, getFiles, notice, onFailed }) {
  const [run, setRun] = useState(IDLE);
  const [modes, setModes] = useState({});
  const [waves, setWaves] = useState({});
  const [screens, setScreens] = useState({});
  const devicesRef = useRef({ list: [], sig: "[]", sent: "" });
  const [markers, setMarkers] = useState(null);
  const [service, setService] = useState(null); // { configured, ready } once known
  const workerRef = useRef(null);
  const seqRef = useRef(0);
  const hexRef = useRef(null); // { key, hex, size, warnings }
  const subsRef = useRef(new Set());
  const instRef = useRef(boardInst);
  instRef.current = boardInst;
  const lastInputsRef = useRef("");
  const modesSigRef = useRef("");
  const wavesSigRef = useRef("");

  const supported = Boolean(LAB_RUN_BOARDS[board]);

  // Ask whether compiling is set up .
  useEffect(() => {
    if (!supported || !projectId) return undefined;
    let cancelled = false;
    labFetch("/api/compile")
      .then((r) => !cancelled && setService({ configured: Boolean(r.configured), ready: Boolean(r.ready) }))
      .catch(() => !cancelled && setService(null));
    return () => {
      cancelled = true;
    };
  }, [supported, projectId]);

  const stopWorker = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
  };

  const stop = useCallback(() => {
    seqRef.current += 1;
    stopWorker();
    lastInputsRef.current = "";
    modesSigRef.current = "";
    wavesSigRef.current = "";
    setModes({});
    setWaves({});
    setScreens({});
    devicesRef.current.sent = "";
    setRun((r) => (r.status === "failed" ? r : IDLE));
  }, []);

  useEffect(() => () => stopWorker(), []);

  const launch = (hex, seq, info) => {
    let worker;
    try {
      worker = new Worker(new URL("../lib/avr/worker.js", import.meta.url), { type: "module" });
    } catch (e) {
      setRun(IDLE);
      notice(`This browser can't run the virtual board: ${e?.message || "workers are blocked"}.`, "error");
      return;
    }
    workerRef.current = worker;
    worker.onmessage = (e) => {
      if (seq !== seqRef.current) return;
      const m = e.data || {};
      if (m.type === "pins") {
        const { modes: nextModes, waves: nextWaves } = runPins(m.pins, instRef.current);
        const ms = JSON.stringify(nextModes);
        if (ms !== modesSigRef.current) {
          modesSigRef.current = ms;
          setModes(nextModes);
        }
        const ws = JSON.stringify(nextWaves);
        if (ws !== wavesSigRef.current) {
          wavesSigRef.current = ws;
          setWaves(nextWaves);
        }
        setRun((r) => (r.status === "running" && (Math.abs(r.timeMs - m.timeMs) >= 200 || r.baud !== m.baud || Math.abs(r.speed - m.speed) > 0.05) ? { ...r, timeMs: m.timeMs, speed: m.speed, baud: m.baud } : r));
      } else if (m.type === "devices") {
        setScreens((prev) => ({ ...prev, ...m.state }));
      } else if (m.type === "serial") {
        for (const fn of subsRef.current) fn(m.text);
      } else if (m.type === "error") {
        stop();
        notice(`The virtual board stopped: ${m.message}`, "error");
      }
    };
    worker.onerror = (e) => {
      if (seq !== seqRef.current) return;
      stop();
      notice(`The virtual board stopped: ${e?.message || "it crashed"}.`, "error");
    };
    // The chip waits for the page's first device list (sent once the circuit estimate is ready).
    worker.postMessage({ type: "start", hex, waitDevices: true });
    devicesRef.current.sent = "";
    setRun({ status: "running", board, boardInst: instRef.current, speed: 1, timeMs: 0, baud: null, launch: seq, ...info });
  };

  /**
   * Compile the sketch (or reuse the last build of the same files). Errors go to the editor and the
   * problem list. Returns null when it failed or was cancelled (Stop / a newer compile).
   * @param {{ thenIdle?: boolean }} [opts] thenIdle: leave the toolbar idle afterwards (Upload)
   */
  const compile = useCallback(async ({ thenIdle = false } = {}) => {
    if (!supported) return null;
    const files = sourceOnly(getFiles());
    if (!files.some((f) => /\.ino$/i.test(f.name))) {
      notice("Add a .ino sketch file first.", "warning");
      return null;
    }
    const seq = ++seqRef.current;
    const key = JSON.stringify([board, files]);
    setMarkers(null);
    if (hexRef.current?.key === key) {
      setMarkers(hexRef.current.warnings?.length ? hexRef.current.warnings : null);
      return { ...hexRef.current, seq };
    }
    setRun({ status: "compiling" });
    try {
      const out = await labFetch("/api/compile", { method: "POST", body: { board, files } });
      if (seq !== seqRef.current) return null;
      hexRef.current = { key, hex: out.hex, size: out.size, warnings: out.warnings || [] };
      setMarkers(out.warnings?.length ? out.warnings : null);
      if (thenIdle) setRun(IDLE);
      return { ...hexRef.current, seq };
    } catch (e) {
      if (seq !== seqRef.current) return null;
      const b = e?.body || {};
      if (Array.isArray(b.errors) && b.errors.length) {
        setRun({ status: "failed", errors: b.errors, warnings: b.warnings || [], log: b.log || "", sources: JSON.stringify(files) });
        setMarkers([...b.errors, ...(b.warnings || [])]);
        onFailed?.(b.errors);
        return null;
      }
      setRun(IDLE);
      if (b.code === "NOT_CONFIGURED") setService({ configured: false, ready: false });
      notice(e?.message || "Couldn't compile the sketch.", "error");
      return null;
    }
  }, [supported, board, getFiles, notice, onFailed]);

  const start = useCallback(async () => {
    stopWorker();
    const out = await compile();
    if (!out || out.seq !== seqRef.current) return;
    launch(out.hex, out.seq, { size: out.size, warnings: out.warnings });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compile]);

  const dismiss = useCallback(() => {
    setRun((r) => (r.status === "failed" ? IDLE : r));
    setMarkers(null);
  }, []);

  /** The estimate's input levels → what the running chip reads. */
  const feed = useCallback((dc) => {
    const w = workerRef.current;
    if (!w || !dc) return;
    const inputs = chipInputs(dc, instRef.current);
    const sig = JSON.stringify(inputs);
    if (sig === lastInputsRef.current) return;
    lastInputsRef.current = sig;
    w.postMessage({ type: "inputs", ...inputs });
  }, []);

  /** Modules wired to the board (and their sensor values) → the running chip. */
  const devices = useCallback((list) => {
    const d = devicesRef.current;
    const sig = JSON.stringify(list || []);
    d.list = list || [];
    d.sig = sig;
    const w = workerRef.current;
    if (!w || sig === d.sent) return;
    d.sent = sig;
    w.postMessage({ type: "devices", list: d.list });
    // A module that's no longer connected stops showing anything.
    setScreens((prev) => {
      const ids = new Set(d.list.map((x) => x.id));
      const next = Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id)));
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, []);

  // The board was changed or removed from the bench → stop.
  useEffect(() => {
    if (run.status !== "running") return;
    if (run.board !== board || run.boardInst !== boardInst) {
      stop();
      notice(run.board !== board ? "Stopped the sketch: the project's board changed." : "Stopped the sketch: its board was removed from the bench.", "info");
    }
  }, [board, boardInst, run.status, run.board, run.boardInst, stop, notice]);

  const serial = useMemo(
    () => ({
      subscribe: (fn) => {
        subsRef.current.add(fn);
        return () => subsRef.current.delete(fn);
      },
      send: (text) => workerRef.current?.postMessage({ type: "serial", text })
    }),
    []
  );

  const unavailable = !supported
    ? "Running ESP32 code on screen comes later — Uno and Nano for now."
    : service && !service.configured
      ? "Compiling isn't set up on this server yet."
      : null;

  return { run, modes, waves, screens, markers, start, compile, stop, dismiss, feed, devices, serial, supported, unavailable, boardName };
}
