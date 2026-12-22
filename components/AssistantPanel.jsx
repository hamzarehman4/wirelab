"use client";

import { useEffect, useRef, useState } from "react";
import { getComponentDef } from "../lib/components";
import Markdown from "./Markdown";
import { LabIcon, Spinner, btn, btnPrimary, iconBtn } from "./labUi";
import { chooseModel, useAi } from "./useAi";

/**
 * The electronics assistant. It reads the saved project (the editor saves first) and answers with
 * text; proposed code and circuit changes arrive as cards that the user reviews and applies — the
 * assistant never edits the project by itself.
 */

const QUICK = [
  "Check my wiring for mistakes",
  "Explain how this circuit works",
  "Write a sketch for this circuit",
  "My LED doesn't light up — what should I check?"
];

/** While streaming, hide proposal blocks (they become cards when the answer is done). */
function streamingView(raw) {
  let s = raw.replace(/```[^\n]*\n[\s\S]*?```/g, "\n*[proposal — shown below when the answer is finished]*\n");
  const open = s.lastIndexOf("```");
  if (open >= 0 && (s.slice(0, open).match(/```/g) || []).length % 2 === 0) s = `${s.slice(0, open)}\n*[writing a proposal…]*`;
  return s;
}

function historyFor(messages) {
  return messages
    .filter((m) => !m.error && m.text)
    .map((m) => {
      if (m.role === "user") return { role: "user", content: m.text };
      const extra = [
        m.code?.length ? `(I proposed new contents for ${m.code.map((c) => c.file).join(", ")}${m.applied?.code?.length ? "; the user applied it" : ""}.)` : "",
        m.circuit ? `(I proposed a circuit change${m.applied?.circuit ? "; the user applied it" : ""}.)` : ""
      ]
        .filter(Boolean)
        .join(" ");
      return { role: "assistant", content: `${m.text}${extra ? `\n\n${extra}` : ""}` };
    });
}

const partName = (type) => getComponentDef(type)?.name || type;

/**
 * @param {{
 *   question?: { text: string; n: number } | null;  // asked from the search box; a new `n` asks it
 *   onSettings: () => void;  // opens AI settings
 *   projectId: string; selection: { parts: string[] }; activeFile: string;
 *   serialBufferRef: import("react").MutableRefObject<string[]>;
 *   flushSave: () => Promise<boolean>;
 *   onApplyCircuit: (patch: any) => { added: string[]; wires: number; skipped: string[] } | null;
 *   onReviewCode: (proposal: { file: string; content: string }, onApplied: () => void) => void;
 * }} props
 */
export default function AssistantPanel({ question = null, onSettings, projectId, selection, activeFile, serialBufferRef, flushSave, onApplyCircuit, onReviewCode }) {
  const storeKey = `electronic-lab-chat:${projectId}`;
  const [messages, setMessages] = useState(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(storeKey) || "[]");
      return Array.isArray(saved) ? saved.filter((m) => !m.streaming) : [];
    } catch {
      return [];
    }
  });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [includeSerial, setIncludeSerial] = useState(false);
  const ai = useAi();
  const abortRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(storeKey, JSON.stringify(messages.filter((m) => !m.streaming).slice(-30)));
    } catch {
      /* storage full or blocked */
    }
  }, [messages, storeKey]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patchMsg = (id, patch) => setMessages((list) => list.map((m) => (m.id === id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m)));

  const ask = async (text) => {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setDraft("");
    const userMsg = { id: `u${Date.now()}`, role: "user", text: message };
    const id = `a${Date.now()}`;
    const history = historyFor(messages);
    setMessages((list) => [...list, userMsg, { id, role: "assistant", text: "", raw: "", streaming: true }]);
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
          history,
          selection: selection.parts,
          activeFile,
          serial: includeSerial ? (serialBufferRef.current || []).join("\n") : ""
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
          else if (ev.type === "reset") patchMsg(id, { raw: "" });
          else if (ev.type === "done") {
            finished = true;
            patchMsg(id, { streaming: false, raw: "", text: ev.text || (ev.code?.length || ev.circuit ? "Here's a proposal:" : "(No answer.)"), code: ev.code || [], circuit: ev.circuit || null, notes: ev.notes || [], model: ev.model, applied: { code: [], circuit: false } });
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
          ? { streaming: false, text: m.raw ? `${streamingView(m.raw)}\n\n*(stopped)*` : "*(stopped)*", raw: "" }
          : { streaming: false, error: "Couldn't reach the assistant. Check your connection and try again." }
      );
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const askRef = useRef(ask);
  askRef.current = ask;
  useEffect(() => {
    if (question) void askRef.current(question.text);
  }, [question]);

  if (ai.loaded && !ai.models.length) {
    return (
      <div className="p-3 text-[13px] leading-relaxed text-slate-600" data-assistant-setup>
        <p className="text-[14px] font-semibold text-slate-900">Connect an AI model</p>
        <p className="mt-1">The assistant explains your circuit, finds mistakes and suggests code and wiring. Everything else in WireLab works without it.</p>
        <p className="mt-2">Use your own key for OpenAI, Claude, Gemini, OpenRouter or Groq, or a free model on this computer through Ollama.</p>
        <button type="button" onClick={onSettings} className={`${btnPrimary} mt-3 h-9`}>
          Set up the assistant
        </button>
      </div>
    );
  }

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
      </div>
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {!messages.length ? (
          <div>
            <p className="text-[13px] leading-relaxed text-slate-600">
              Ask about your circuit or code. The assistant sees your saved parts, connections, check results and sketch. It can suggest code and wiring — you review every change before it's applied.
            </p>
            <div className="mt-3 space-y-1.5">
              {QUICK.map((q) => (
                <button key={q} type="button" onClick={() => ask(q)} className="block w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-left text-[12.5px] text-slate-700 hover:border-slate-300 hover:bg-slate-50">
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ml-6 rounded-lg bg-slate-100 px-3 py-2 text-[13px] text-slate-900 whitespace-pre-wrap">
                {m.text}
              </div>
            ) : (
              <AssistantMessage
                key={m.id}
                m={m}
                showModel={ai.models.length > 1}
                onSettings={onSettings}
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
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask(draft);
            }
          }}
          rows={2}
          maxLength={4000}
          placeholder="Ask about this circuit or code…"
          className="w-full resize-none rounded-lg border border-slate-200 bg-surface px-2.5 py-2 text-[13px] text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
          aria-label="Message the assistant"
        />
        <div className="mt-1.5 flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11.5px] text-slate-500" title="Sends the last lines from the Serial Monitor with your question">
            <input type="checkbox" checked={includeSerial} onChange={(e) => setIncludeSerial(e.target.checked)} />
            Include Serial Monitor output
          </label>
          {messages.length && !busy ? (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("Clear this conversation?")) setMessages([]);
              }}
              className="ml-auto text-[11.5px] text-slate-400 hover:text-slate-700"
            >
              Clear
            </button>
          ) : null}
          {busy ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className={`${btn} ml-auto h-8`}>
              <LabIcon name="stop" className="h-3 w-3" />
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!draft.trim()} className={`${btnPrimary} h-8 ${messages.length ? "" : "ml-auto"}`}>
              <LabIcon name="send" className="h-3.5 w-3.5" />
              Ask
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function AssistantMessage({ m, showModel, onSettings, onReviewCode, onApplyCircuit }) {
  if (m.error) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-900">
        {m.error}
        {m.settings ? (
          <button type="button" onClick={onSettings} className="mt-1.5 block font-semibold underline underline-offset-2">
            Open AI settings
          </button>
        ) : null}
      </div>
    );
  }
  if (m.streaming) {
    return (
      <div className="text-[13px] text-slate-800">
        {m.raw ? <Markdown content={streamingView(m.raw)} className="space-y-2 text-[13px] leading-relaxed" /> : null}
        <p className="mt-1 flex items-center gap-1.5 text-[12px] text-slate-400">
          <Spinner className="h-3 w-3" />
          {m.raw ? "Writing…" : "Reading your project…"}
        </p>
      </div>
    );
  }
  const patch = m.circuit;
  return (
    <div className="text-[13px] text-slate-800">
      <Markdown content={m.text} className="space-y-2 text-[13px] leading-relaxed" />

      {(m.code || []).map((c) => {
        const applied = m.applied?.code?.includes(c.file);
        return (
          <div key={c.file} className="mt-2 rounded-lg border border-slate-200 bg-surface p-2.5">
            <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-slate-900">
              <LabIcon name="file" className="h-3.5 w-3.5 text-slate-400" />
              Proposed {c.file}
            </p>
            <p className="mt-0.5 text-[12px] text-slate-500">{c.content.split("\n").length} lines. Review the differences before applying.</p>
            <button type="button" onClick={() => onReviewCode(c)} className={`${applied ? btn : btnPrimary} mt-2 h-8`}>
              {applied ? "Applied — review again" : "Review changes"}
            </button>
          </div>
        );
      })}

      {patch ? (
        <div className="mt-2 rounded-lg border border-slate-200 bg-surface p-2.5">
          <p className="text-[12.5px] font-medium text-slate-900">Proposed circuit change</p>
          {patch.summary ? <p className="mt-0.5 text-[12px] text-slate-600">{patch.summary}</p> : null}
          <ul className="mt-1.5 space-y-0.5 text-[12px] text-slate-700">
            {patch.add.map((a) => (
              <li key={a.ref}>+ {partName(a.type)} <span className="font-mono text-slate-400">({a.ref})</span></li>
            ))}
            {patch.remove.map((id) => (
              <li key={id} className="text-rose-700">− remove <span className="font-mono">{id}</span></li>
            ))}
          </ul>
          {patch.connect.length ? (
            <details className="mt-1">
              <summary className="cursor-pointer text-[12px] text-slate-600">{patch.connect.length} connection{patch.connect.length === 1 ? "" : "s"}</summary>
              <ul className="mt-1 space-y-0.5 font-mono text-[11.5px] text-slate-600">
                {patch.connect.map((k) => (
                  <li key={`${k.from}|${k.to}`}>
                    {k.from} → {k.to}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {patch.problems?.length ? <p className="mt-1.5 text-[11.5px] text-amber-800">{patch.problems.join(" ")}</p> : null}
          {m.applied?.circuit ? (
            <p className="mt-2 text-[12px] text-emerald-700">
              Applied{m.applyResult ? ` — ${m.applyResult.added.length} part${m.applyResult.added.length === 1 ? "" : "s"}, ${m.applyResult.wires} wire${m.applyResult.wires === 1 ? "" : "s"}` : ""}. Use Undo to take it back.
              {m.applyResult?.skipped?.length ? <span className="block text-amber-800">Skipped: {m.applyResult.skipped.join("; ")}</span> : null}
            </p>
          ) : (
            <button type="button" onClick={onApplyCircuit} className={`${btnPrimary} mt-2 h-8`}>
              Apply to circuit
            </button>
          )}
        </div>
      ) : null}

      {m.notes?.length ? <p className="mt-1.5 text-[11.5px] text-amber-800">{m.notes.join(" ")}</p> : null}
      {showModel && m.model ? <p className="mt-1.5 text-[11.5px] text-slate-500" data-answered-by>{m.model}</p> : null}
    </div>
  );
}
