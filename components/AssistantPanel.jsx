"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { refFinder } from "../lib/answerRefs";
import { questionsFor } from "../lib/assistantAsk";
import { reviewProposal } from "../lib/assistantCheck";
import { historyFor, streamingView } from "../lib/assistantHistory";
import { loadChat, saveChat } from "../lib/chatStore";
import { getComponentDef } from "../lib/components";
import { partNames } from "../lib/names";
import AssistantMessage from "./AssistantMessage";
import { labFetch } from "./labApi";
import { LabIcon, btn, btnPrimary, iconBtn } from "./labUi";
import { chooseModel, useAi } from "./useAi";

/**
 * The electronics assistant. It reads the saved project (the editor saves first) and what is
 * happening on the bench, and answers with text. Code and circuit changes it suggests are checked,
 * then shown as cards that the user reviews and applies; it never edits the project by itself.
 */

const store = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
const chip = "max-w-full truncate rounded-full border border-slate-200 bg-surface px-2.5 py-1 text-[12px] text-slate-700 hover:border-accent hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

/**
 * @param {{
 *   question?: { text: string; n: number } | null;  // asked from elsewhere; a new `n` asks it
 *   onSettings: () => void;  // opens AI settings
 *   projectId: string; selection: { parts: string[] }; activeFile: string;
 *   circuit: any; fileNames: string[]; issues: any[];  // wiring and code problems
 *   run: { failed: boolean; running: boolean };
 *   serial: null | "virtual" | "usb";  // where the Serial Monitor's lines came from
 *   guided: boolean; hasCode: boolean; canCompile: boolean;
 *   serialBufferRef: import("react").MutableRefObject<string[]>;
 *   getNow: () => any;  // compile errors, readings… to send along
 *   getProject: () => { circuit: any; files: any[]; board: string };
 *   flushSave: () => Promise<boolean>;
 *   onApplyCircuit: (patch: any) => { added: string[]; wires: number; skipped: string[] } | null;
 *   onReviewCode: (proposal: { file: string; content: string }, onApplied: () => void) => void;
 *   onShowRef: (ref: string) => void;  // "led1", "uno.D9" or "sketch.ino:12"
 * }} props
 */
export default function AssistantPanel({ question = null, onSettings, projectId, selection, activeFile, circuit, fileNames, issues, run, serial, guided, hasCode, canCompile, serialBufferRef, getNow, getProject, flushSave, onApplyCircuit, onReviewCode, onShowRef }) {
  const [messages, setMessages] = useState(() => (typeof window === "undefined" ? [] : loadChat(store(), projectId)));
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [usbSerial, setUsbSerial] = useState(false);
  const ai = useAi();
  const abortRef = useRef(null);
  const listRef = useRef(null);
  const boxRef = useRef(null);
  const followRef = useRef(true); // keep the newest text in view, until the user scrolls up to read

  useEffect(() => {
    if (!busy) saveChat(store(), projectId, messages);
  }, [messages, busy, projectId]);

  useEffect(() => {
    const el = listRef.current;
    if (el && followRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // The box grows with the question.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight) el.style.height = `${Math.min(el.scrollHeight + 2, 180)}px`;
  }, [draft]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patchMsg = (id, patch) => setMessages((list) => list.map((m) => (m.id === id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m)));

  /** WireLab's own opinion of a suggestion: the checks at once, the compiler a moment later. */
  const check = async (id, out) => {
    if (!out.code?.length && !out.circuit) return;
    const project = getProject();
    let review;
    try {
      review = reviewProposal(project, out);
    } catch (e) {
      console.warn("[assistant] couldn't check the suggestion:", e);
      return;
    }
    const { files, ...seen } = review;
    const compiles = canCompile && out.code.some((c) => /\.(ino|h|hpp|c|cpp)$/i.test(c.file));
    patchMsg(id, { check: { ...seen, compile: compiles ? "busy" : null } });
    if (!compiles) return;
    const compile = await labFetch("/api/compile", { method: "POST", body: { board: project.board, files: files.map(({ name, content }) => ({ name, content })) } }).then(
      () => "ok",
      (e) => (e.body?.errors?.length ? { errors: e.body.errors.slice(0, 10).map(({ file, line, message }) => ({ file, line, message })) } : null) // the compiler is away: say nothing
    );
    patchMsg(id, (m) => ({ check: { ...m.check, compile } }));
  };

  /** @param {string} text @param {{ from?: string }} [opts] from: ask again, replacing everything from this message on */
  const ask = async (text, { from } = {}) => {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setDraft("");
    followRef.current = true;
    const at = from ? messages.findIndex((m) => m.id === from) : -1;
    const before = at < 0 ? messages : messages.slice(0, at);
    const stamp = Date.now();
    const id = `a${stamp}`;
    setMessages([...before, { id: `u${stamp}`, role: "user", text: message }, { id, role: "assistant", text: "", raw: "", streaming: true }]);
    try {
      const saved = await flushSave();
      if (!saved) {
        patchMsg(id, { streaming: false, error: "Your latest changes couldn't be saved, so the assistant can't see them yet. Check the save status and try again." });
        return;
      }
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          projectId,
          message,
          ...(ai.current ? { model: { connection: ai.current.connection, model: ai.current.model } } : {}),
          history: historyFor(before),
          selection: selection.parts,
          activeFile,
          now: getNow(),
          serial: serial === "virtual" || (serial === "usb" && usbSerial) ? (serialBufferRef.current || []).join("\n") : ""
        })
      });
      if (!res.ok || !res.headers.get("content-type")?.includes("text/event-stream")) {
        const data = await res.json().catch(() => ({}));
        patchMsg(id, { streaming: false, error: data.error || `The assistant couldn't answer (${res.status}).`, settings: data.code === "NO_LLM" });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          let ev;
          try {
            ev = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          if (ev.type === "delta") patchMsg(id, (m) => ({ raw: (m.raw || "") + ev.text }));
          else if (ev.type === "done") {
            finished = true;
            const out = { code: ev.code || [], circuit: ev.circuit || null };
            patchMsg(id, { streaming: false, raw: "", text: ev.text || (out.code.length || out.circuit ? "Here is a suggestion:" : "(No answer.)"), ...out, notes: ev.notes || [], model: ev.model, applied: { code: [], circuit: false } });
            void check(id, out);
          } else if (ev.type === "error") {
            finished = true;
            patchMsg(id, { streaming: false, raw: "", error: ev.error, settings: ev.settings });
          }
        }
      }
      if (!finished) patchMsg(id, (m) => (m.streaming ? { streaming: false, error: "The answer was cut off. Please try again." } : {}));
    } catch (e) {
      patchMsg(id, (m) =>
        e?.name === "AbortError"
          ? { streaming: false, text: `${streamingView(m.raw || "").text}\n\n*Stopped.*`.trim(), raw: "" }
          : { streaming: false, error: "Couldn't reach the assistant. Check your connection and try again." }
      );
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  // A question from elsewhere is asked once; without a model (or while busy) it waits in the box.
  const askRef = useRef(null);
  askRef.current = (text) => (busy || !ai.models.length ? setDraft(text) : void ask(text));
  const askedRef = useRef(0);
  useEffect(() => {
    if (!question || !ai.loaded || askedRef.current === question.n) return;
    askedRef.current = question.n;
    askRef.current(question.text);
  }, [question, ai.loaded]);

  const retry = (m) => {
    const asked = messages.slice(0, messages.indexOf(m)).findLast((x) => x.role === "user");
    if (asked) void ask(asked.text, { from: asked.id });
  };

  /* Names of parts, pins and lines in an answer become links to them. */
  const known = JSON.stringify([[...partNames(circuit)], fileNames]); // moving a part changes the circuit, not this
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const refOf = useMemo(() => refFinder(circuit, fileNames), [known]);
  const onAnswerClick = useCallback(
    (e) => {
      const copy = e.target.closest("[data-copy]");
      if (copy) {
        void navigator.clipboard?.writeText(copy.closest("[data-code]")?.querySelector("pre")?.textContent || "").then(() => {
          copy.textContent = "Copied";
          setTimeout(() => (copy.textContent = "Copy"), 1500);
        }, () => {});
        return;
      }
      const ref = e.target.closest("[data-ref]")?.dataset.ref;
      if (ref) onShowRef(ref);
    },
    [onShowRef]
  );

  const names = partNames(circuit);
  const added = circuit.components.filter((c) => {
    const def = getComponentDef(c.type);
    return def && !def.breadboard && def.category !== "microcontrollers";
  });
  const { urgent, more } = questionsFor({ failed: run.failed, running: run.running, issues, selected: selection.parts.map((id) => names.get(id)).filter(Boolean), parts: added.length, code: hasCode, guided });

  if (ai.loaded && !ai.models.length) {
    return (
      <div className="p-3 text-[13px] leading-relaxed text-slate-600" data-assistant-setup>
        <p className="text-[14px] font-semibold text-slate-900">Connect an AI model</p>
        <p className="mt-1">The assistant explains your circuit, finds mistakes and suggests code and wiring. Everything else in WireLab works without it.</p>
        <p className="mt-2">Use your own key for OpenAI, Claude, Gemini, OpenRouter or Groq, or a free model on this computer through Ollama.</p>
        <button type="button" onClick={onSettings} className={`${btnPrimary} mt-3 h-9`}>
          Set up the assistant
        </button>
        {draft ? <p className="mt-3 text-[12px] text-slate-500">Your question is kept, and waits for you here.</p> : null}
      </div>
    );
  }

  const sees = ["your circuit and code", run.failed ? "the compile errors" : "", run.running ? "live readings" : "", serial === "virtual" || (serial === "usb" && usbSerial) ? "Serial output" : ""].filter(Boolean);
  const offered = urgent.filter((q) => messages.findLast((m) => m.role === "user")?.text !== q.text).slice(0, 2);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 py-1.5 pl-3 pr-1.5">
        <select
          value={ai.current?.key || ""}
          onChange={(e) => chooseModel(e.target.value)}
          disabled={busy || !ai.current}
          className="h-8 min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-surface px-2 text-[12.5px] text-slate-800 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
          aria-label="AI model"
          data-ai-choice
        >
          {ai.connections.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {ai.models.filter((m) => m.connection === c.id).map((m) => (
                <option key={m.key} value={m.key}>
                  {m.model}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button type="button" onClick={onSettings} className={iconBtn} aria-label="AI settings" title="AI settings">
          <LabIcon name="sliders" />
        </button>
        {messages.length ? (
          <button type="button" onClick={() => window.confirm("Clear this conversation?") && setMessages([])} disabled={busy} className={iconBtn} aria-label="Clear this conversation" title="Clear this conversation">
            <LabIcon name="trash" />
          </button>
        ) : null}
      </div>
      <div
        ref={listRef}
        onClick={onAnswerClick}
        onScroll={(e) => {
          const el = e.currentTarget;
          followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3"
        data-chat
      >
        {!messages.length ? (
          <div>
            <p className="text-[13px] leading-relaxed text-slate-600">Ask anything about your circuit or code. You review every change before it is applied.</p>
            <div className="mt-3 space-y-1.5">
              {[...urgent, ...more].slice(0, 5).map((q, i) => (
                <button key={q.label} type="button" onClick={() => ask(q.text)} className={`block w-full rounded-lg border px-2.5 py-2 text-left text-[12.5px] text-slate-800 transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${i < urgent.length ? "border-accent/40 bg-accent-soft" : "border-slate-200 bg-surface"}`} data-ask>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) =>
            m.role === "user" ? (
              <div key={m.id} className="ml-6 whitespace-pre-wrap break-words rounded-lg bg-slate-100 px-3 py-2 text-[13px] leading-relaxed text-slate-900" data-question>
                {m.text}
              </div>
            ) : (
              <AssistantMessage
                key={m.id}
                m={m}
                circuit={circuit}
                refOf={refOf}
                last={i === messages.length - 1}
                busy={busy}
                showModel={ai.models.length > 1}
                onSettings={onSettings}
                onAsk={ask}
                onRetry={() => retry(m)}
                onReviewCode={(c) => onReviewCode(c, () => patchMsg(m.id, (x) => ({ applied: { ...x.applied, code: [...(x.applied?.code || []), c.file] } })))}
                onApplyCircuit={() => {
                  const res = onApplyCircuit(m.circuit);
                  if (res) patchMsg(m.id, (x) => ({ applied: { ...x.applied, circuit: true }, applyResult: res }));
                }}
              />
            )
          )
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(draft);
        }}
        className="shrink-0 border-t border-slate-200 p-2"
      >
        {messages.length && !busy && offered.length ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {offered.map((q) => (
              <button key={q.label} type="button" onClick={() => ask(q.text)} className={chip} data-ask>
                {q.label}
              </button>
            ))}
          </div>
        ) : null}
        <textarea
          ref={boxRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask(draft);
            } else if (e.key === "ArrowUp" && !draft) {
              const lastAsked = messages.findLast((m) => m.role === "user");
              if (!lastAsked) return;
              e.preventDefault();
              setDraft(lastAsked.text.slice(0, 4000));
            }
          }}
          rows={2}
          maxLength={4000}
          placeholder="Ask about this circuit or code…"
          className="block w-full resize-none rounded-lg border border-slate-200 bg-surface px-2.5 py-2 text-[13px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          aria-label="Message the assistant"
        />
        <div className="mt-1.5 flex items-end gap-2">
          <div className="min-w-0 flex-1 text-[11.5px] leading-snug text-slate-500">
            <p data-assistant-sees>Sees {sees.length > 1 ? `${sees.slice(0, -1).join(", ")} and ${sees.at(-1)}` : sees[0]}.</p>
            {serial === "usb" ? (
              <label className="mt-0.5 flex items-center gap-1.5" title="Sends the last lines your board printed along with your question">
                <input type="checkbox" checked={usbSerial} onChange={(e) => setUsbSerial(e.target.checked)} />
                Send my board's Serial output too
              </label>
            ) : null}
          </div>
          {busy ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className={`${btn} h-8 shrink-0`}>
              <LabIcon name="stop" className="h-3 w-3" />
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!draft.trim()} className={`${btnPrimary} h-8 shrink-0`}>
              <LabIcon name="send" className="h-3.5 w-3.5" />
              Ask
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
