"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LabIcon, btn, btnPrimary, input } from "./labUi";

/**
 * Serial Monitor over Web Serial (Chrome / Edge on desktop). Talks to a board plugged into this
 * computer; nothing goes through our servers. What a real board prints is shared with the AI
 * assistant only when the user ticks the box for it there (the virtual board's output always is).
 *
 * While a sketch runs on the virtual board (`virtual.active`), it shows that board's output instead
 * and sends typed text to it.
 *
 * `controlRef` lets Upload borrow the port: release() closes it (returning the baud), reconnect()
 * opens the same port again afterwards.
 */

const BAUDS = [9600, 19200, 38400, 57600, 115200, 230400, 921600];
const ENDINGS = [
  { id: "lf", label: "New line", value: "\n" },
  { id: "crlf", label: "CR + LF", value: "\r\n" },
  { id: "cr", label: "CR", value: "\r" },
  { id: "none", label: "No ending", value: "" }
];
const MAX_LINES = 2000;

/**
 * @param {{
 *   defaultBaud: number; bufferRef: import("react").MutableRefObject<string[]>; visible: boolean; onNotice: (m: string, v?: string) => void;
 *   virtual?: { active: boolean; baud: number | null; boardName: string; subscribe: (fn: (text: string) => void) => () => void; send: (text: string) => void } | null;
 * }} props
 */
export default function SerialMonitor({ defaultBaud, bufferRef, visible, onNotice, virtual = null, controlRef = null, onLines = null, onSource = null }) {
  const supported = typeof navigator !== "undefined" && "serial" in navigator;
  const [baud, setBaud] = useState(defaultBaud || 115200);
  const [ending, setEnding] = useState("lf");
  const [lines, setLines] = useState([]); // [{ t, text, dir }]
  const [status, setStatus] = useState("idle"); // idle | connecting | open
  const [autoscroll, setAutoscroll] = useState(true);
  const [timestamps, setTimestamps] = useState(false);
  const [outgoing, setOutgoing] = useState("");
  const portRef = useRef(null);
  const readerRef = useRef(null);
  const loopRef = useRef(null);
  const closingRef = useRef(false);
  const partialRef = useRef("");
  const listRef = useRef(null);

  useEffect(() => {
    if (status === "idle") setBaud(defaultBaud || 115200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultBaud]);

  const push = useCallback(
    (items) => {
      const incoming = items.filter((l) => l.dir === "in").map((l) => l.text);
      if (incoming.length) {
        onLines?.(incoming);
        onSource?.(portRef.current ? "usb" : "virtual");
      }
      setLines((prev) => {
        const next = prev.concat(items);
        const trimmed = next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
        bufferRef.current = trimmed.filter((l) => l.dir === "in").slice(-200).map((l) => l.text);
        return trimmed;
      });
    },
    [bufferRef, onLines, onSource]
  );

  const close = useCallback(async () => {
    closingRef.current = true;
    try {
      await readerRef.current?.cancel();
    } catch {
      /* already closed */
    }
    readerRef.current = null;
    // The read loop must let go of the stream before the port can close (or be opened by Upload).
    await loopRef.current?.catch(() => {});
    loopRef.current = null;
    try {
      await portRef.current?.close();
    } catch {
      /* already closed */
    }
    portRef.current = null;
    setStatus("idle");
  }, []);

  useEffect(() => () => void close(), [close]);

  // Text arriving in chunks → whole lines (a long line without a newline is cut at 4000 characters).
  const ingest = useCallback(
    (chunk) => {
      const text = partialRef.current + chunk;
      const parts = text.split(/\r?\n/);
      partialRef.current = parts.pop() || "";
      if (partialRef.current.length > 4000) {
        parts.push(partialRef.current);
        partialRef.current = "";
      }
      if (parts.length) push(parts.map((p) => ({ t: Date.now(), text: p, dir: "in" })));
    },
    [push]
  );

  // The virtual board: its output replaces the USB connection while a sketch runs.
  const virtualOn = Boolean(virtual?.active);
  const subscribe = virtual?.subscribe;
  const boardName = virtual?.boardName || "board";
  useEffect(() => {
    if (!virtualOn || !subscribe) return undefined;
    if (portRef.current) void close();
    partialRef.current = "";
    push([{ t: Date.now(), text: `— sketch running on the virtual ${boardName} —`, dir: "sys" }]);
    const off = subscribe(ingest);
    return () => {
      off();
      if (partialRef.current) push([{ t: Date.now(), text: partialRef.current, dir: "in" }]);
      partialRef.current = "";
      push([{ t: Date.now(), text: "— sketch stopped —", dir: "sys" }]);
    };
  }, [virtualOn, subscribe, boardName, ingest, push, close]);

  useEffect(() => {
    if (!supported) return undefined;
    const onDisconnect = (e) => {
      if (portRef.current && e.target === portRef.current) {
        push([{ t: Date.now(), text: "— board unplugged —", dir: "sys" }]);
        void close();
      }
    };
    navigator.serial.addEventListener("disconnect", onDisconnect);
    return () => navigator.serial.removeEventListener("disconnect", onDisconnect);
  }, [supported, close, push]);

  useEffect(() => {
    if (autoscroll && visible && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [lines, autoscroll, visible]);

  const readLoop = async (port) => {
    const decoder = new TextDecoder();
    while (port.readable && !closingRef.current) {
      const reader = port.readable.getReader();
      readerRef.current = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          ingest(decoder.decode(value, { stream: true }));
        }
      } catch (e) {
        if (!closingRef.current) push([{ t: Date.now(), text: `— read error: ${e?.message || "connection lost"} —`, dir: "sys" }]);
      } finally {
        reader.releaseLock();
      }
    }
  };

  const openPort = async (port, rate) => {
    await port.open({ baudRate: Number(rate) });
    portRef.current = port;
    closingRef.current = false;
    partialRef.current = "";
    setStatus("open");
    push([{ t: Date.now(), text: `— connected at ${rate} baud —`, dir: "sys" }]);
    loopRef.current = readLoop(port);
    void loopRef.current.then(() => {
      if (!closingRef.current) {
        loopRef.current = null;
        void close();
      }
    });
  };

  const connect = async () => {
    if (!supported) return;
    setStatus("connecting");
    try {
      const port = await navigator.serial.requestPort();
      await openPort(port, baud);
    } catch (e) {
      setStatus("idle");
      if (e?.name === "NotFoundError") return; // picker closed
      onNotice(
        e?.name === "InvalidStateError" || /already open/i.test(String(e?.message))
          ? "That port is already open — close the Arduino IDE or other tabs using it."
          : `Couldn't open the port: ${e?.message || "unknown error"}`,
        "error"
      );
    }
  };

  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      port: () => portRef.current,
      release: async () => {
        const rate = baud;
        if (portRef.current) {
          push([{ t: Date.now(), text: "— disconnected for the upload —", dir: "sys" }]);
          await close();
        }
        return rate;
      },
      reconnect: async (port, rate) => {
        if (portRef.current || virtualOn) return;
        setStatus("connecting");
        try {
          await openPort(port, rate);
        } catch {
          setStatus("idle");
        }
      }
    };
  });

  const send = async (e) => {
    e.preventDefault();
    if (virtualOn) {
      if (!outgoing) return;
      virtual.send(outgoing + (ENDINGS.find((x) => x.id === ending)?.value || ""));
      push([{ t: Date.now(), text: outgoing, dir: "out" }]);
      setOutgoing("");
      return;
    }
    const port = portRef.current;
    if (!port?.writable || !outgoing) return;
    const writer = port.writable.getWriter();
    try {
      const text = outgoing + (ENDINGS.find((x) => x.id === ending)?.value || "");
      await writer.write(new TextEncoder().encode(text));
      push([{ t: Date.now(), text: outgoing, dir: "out" }]);
      setOutgoing("");
    } catch (err) {
      onNotice(`Couldn't send: ${err?.message || "port closed"}`, "error");
    } finally {
      writer.releaseLock();
    }
  };

  if (!supported && !virtualOn) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="max-w-md text-[13px] text-slate-500">
          The Serial Monitor needs Web Serial, which works in Chrome or Edge on a computer. Open this project there to read your board's output.
        </p>
      </div>
    );
  }

  const fmt = (t) => new Date(t).toLocaleTimeString([], { hour12: false }) + "." + String(t % 1000).padStart(3, "0");

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 px-2 py-1.5">
        {virtualOn ? (
          <span className="flex h-7 items-center gap-1.5 text-[12px] font-medium text-slate-700" data-serial-virtual>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
            Virtual {boardName}
            {virtual.baud ? <span className="font-normal text-slate-500">· {virtual.baud} baud</span> : <span className="font-normal text-slate-500">· Serial.begin() not called yet</span>}
          </span>
        ) : status === "open" ? (
          <button type="button" onClick={() => void close()} className={`${btn} h-7 px-2.5 text-[12px]`}>
            <LabIcon name="stop" className="h-3 w-3" />
            Disconnect
          </button>
        ) : (
          <button type="button" onClick={connect} disabled={status === "connecting"} className={`${btnPrimary} h-7 px-2.5 text-[12px]`}>
            <LabIcon name="plug" className="h-3.5 w-3.5" />
            {status === "connecting" ? "Choose a port…" : "Connect board"}
          </button>
        )}
        <label className={`${virtualOn ? "hidden" : "flex"} items-center gap-1 text-[12px] text-slate-600`}>
          Baud
          <select value={baud} onChange={(e) => setBaud(Number(e.target.value))} disabled={status !== "idle"} className="h-7 rounded-md border border-slate-200 bg-surface px-1.5 text-[12px] disabled:opacity-60">
            {BAUDS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1 text-[12px] text-slate-600">
          <input type="checkbox" checked={timestamps} onChange={(e) => setTimestamps(e.target.checked)} />
          Timestamps
        </label>
        <label className="flex items-center gap-1 text-[12px] text-slate-600">
          <input type="checkbox" checked={autoscroll} onChange={(e) => setAutoscroll(e.target.checked)} />
          Autoscroll
        </label>
        <button
          type="button"
          onClick={() => {
            setLines([]);
            bufferRef.current = [];
            onSource?.(null);
          }}
          className="ml-auto text-[12px] text-slate-500 hover:text-slate-900"
        >
          Clear
        </button>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto bg-slate-50 px-3 py-2 font-mono text-[12px] leading-relaxed" aria-live="off">
        {lines.length ? (
          lines.map((l, i) => (
            <div key={i} className={l.dir === "sys" ? "text-slate-400" : l.dir === "out" ? "text-blue-700" : "text-slate-800"}>
              {timestamps ? <span className="mr-2 text-slate-400">{fmt(l.t)}</span> : null}
              {l.dir === "out" ? "→ " : ""}
              {l.text || " "}
            </div>
          ))
        ) : (
          <p className="text-slate-400">{status === "open" || virtualOn ? "Waiting for output…" : "Press Start to see your sketch's output here, or plug in a board with USB and press Connect board. Set the baud to match Serial.begin() in your sketch."}</p>
        )}
      </div>
      <form onSubmit={send} className="flex shrink-0 items-center gap-2 border-t border-slate-200 px-2 py-1.5">
        <input value={outgoing} onChange={(e) => setOutgoing(e.target.value)} disabled={status !== "open" && !virtualOn} placeholder={status === "open" || virtualOn ? "Send to the board…" : "Connect to send"} className={`${input} h-7 font-mono text-[12px]`} aria-label="Text to send" />
        <select value={ending} onChange={(e) => setEnding(e.target.value)} className="h-7 rounded-md border border-slate-200 bg-surface px-1.5 text-[12px]" aria-label="Line ending">
          {ENDINGS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={(status !== "open" && !virtualOn) || !outgoing} className={`${btn} h-7 px-2.5 text-[12px]`}>
          Send
        </button>
      </form>
    </div>
  );
}
