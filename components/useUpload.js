"use client";

/**
 * Upload: compile the sketch, then write it to an Arduino Uno / Nano plugged into this computer
 * (Web Serial → the board's bootloader). Nothing goes through our servers except the compile.
 *
 * Order matters: the port is chosen first (the browser only shows its picker straight after a
 * click), then checked (ESP32 ports are refused, unfamiliar USB chips need a yes),
 * then the sketch is compiled and written. The programmer itself writes nothing unless the board
 * answers as an ATmega328P bootloader.
 */

import { useCallback, useRef, useState } from "react";
import { LAB_RUN_BOARDS } from "../lib/constants";
import { classifyPort } from "../lib/upload/guard";
import { UPLOAD_BOARDS, uploadStk500 } from "../lib/upload/stk500";
import { webSerialOpener, webSerialSupported } from "../lib/upload/webSerial";

const IDLE = { status: "idle" };

/**
 * @param {{
 *   board: string;
 *   runApi: { compile: (o?: { thenIdle?: boolean }) => Promise<{ hex: string } | null>, unavailable: string | null };
 *   notice: (m: string, v?: string, action?: { label: string, run: () => void } | null) => void;
 *   monitorRef: import("react").MutableRefObject<null | { port: () => any, release: () => Promise<number>, reconnect: (port: any, baud: number) => Promise<void> }>;
 * }} opts
 */
export function useUpload({ board, runApi, notice, monitorRef }) {
  const [state, setState] = useState(IDLE); // idle | compiling | uploading { percent, detail }
  const [confirm, setConfirm] = useState(null); // { port, check } for ports we don't recognise
  const abortRef = useRef(null);
  const busyRef = useRef(false);

  const target = LAB_RUN_BOARDS[board];
  const spec = target ? UPLOAD_BOARDS[target] : null;
  const browserOk = webSerialSupported();
  const unavailable = !spec
    ? "Uploading to ESP32 boards comes later — Uno and Nano for now."
    : !browserOk
      ? "Uploading needs Web Serial: open this project in Chrome or Edge on a computer."
      : runApi.unavailable;

  const write = useCallback(
    async (port) => {
      if (busyRef.current) return;
      busyRef.current = true;
      let reopenBaud = null;
      const monitor = monitorRef.current;
      try {
        setState({ status: "compiling" });
        const out = await runApi.compile({ thenIdle: true });
        if (!out) return;

        // The Serial Monitor holds this port → close it for the upload, reopen it afterwards.
        if (monitor?.port() && monitor.port() === port) reopenBaud = await monitor.release();
        const open = webSerialOpener(port);
        const openAt = async (baud) => {
          try {
            return await open(baud);
          } catch (e) {
            if (e.code === "PORT_BUSY" && monitor?.port() && reopenBaud === null) {
              reopenBaud = await monitor.release();
              return open(baud);
            }
            throw e;
          }
        };

        const ctl = new AbortController();
        abortRef.current = ctl;
        setState({ status: "uploading", percent: 0, detail: "Connecting…" });
        const res = await uploadStk500({
          openAt,
          hex: out.hex,
          board: target,
          signal: ctl.signal,
          onProgress: (p) => setState({ status: "uploading", percent: p.percent, detail: p.detail || "" })
        });
        notice(`Uploaded to the ${spec.name}: ${res.bytes.toLocaleString()} bytes written and checked. Your sketch is running on the board.`, "info");
      } catch (e) {
        if (e?.code === "CANCELLED") notice("Upload cancelled. The board may have only part of the sketch — upload again before using it.", "warning");
        else notice(e?.message || "The upload failed.", "error", { label: "Try again", run: () => void startRef.current?.() });
      } finally {
        abortRef.current = null;
        busyRef.current = false;
        setState(IDLE);
        if (reopenBaud !== null && monitor) {
          try {
            await monitor.reconnect(port, reopenBaud);
          } catch {
            /* the user can press Connect board again */
          }
        }
      }
    },
    [monitorRef, runApi, target, spec, notice]
  );

  const start = useCallback(async () => {
    if (unavailable || busyRef.current) return;
    let port;
    try {
      port = await navigator.serial.requestPort();
    } catch (e) {
      if (e?.name !== "NotFoundError") notice(`Couldn't choose a port: ${e?.message || "unknown error"}`, "error");
      return; // NotFoundError = the picker was closed
    }
    const check = classifyPort(port.getInfo?.());
    if (check.verdict === "refuse") {
      notice(check.message, "error");
      return;
    }
    if (check.verdict === "ask") {
      setConfirm({ port, check });
      return;
    }
    await write(port);
  }, [unavailable, notice, write]);
  const startRef = useRef(start);
  startRef.current = start;

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  const confirmed = useCallback(() => {
    const c = confirm;
    setConfirm(null);
    if (c) void write(c.port);
  }, [confirm, write]);

  return { state, start, cancel, confirm, confirmed, dismissConfirm: () => setConfirm(null), unavailable, boardName: spec?.name || "board" };
}
