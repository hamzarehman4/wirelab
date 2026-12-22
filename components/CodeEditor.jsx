"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FILE_NAME_RE, LAB_LIMITS } from "../lib/constants";
import { CODE_SNIPPETS } from "../lib/templates";
import { useTheme } from "./useTheme";
import { LabIcon, Modal, btn, btnPrimary, iconBtn, input } from "./labUi";

/**
 * Sketch editor. Monaco (VS Code's editor) loads on first use; if it can't load, a plain
 * text editor takes its place so code is never out of reach. Code is only edited and saved here —
 * it is never run on our servers.
 */

const MONACO_VS = "/monaco/vs"; // copied there by scripts/copy-monaco.mjs
let monacoPromise = null;
let completionsRegistered = false;

export function loadMonaco() {
  if (!monacoPromise) {
    monacoPromise = (async () => {
      const { default: loader } = await import("@monaco-editor/loader");
      loader.config({ paths: { vs: MONACO_VS } });
      const monaco = await Promise.race([
        loader.init(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Editor took too long to load")), 20000))
      ]);
      registerArduino(monaco);
      defineThemes(monaco);
      return monaco;
    })().catch((e) => {
      monacoPromise = null;
      throw e;
    });
  }
  return monacoPromise;
}

/** The editor in WireLab's colours (Monaco wants plain hex, so these repeat app/globals.css). */
function defineThemes(monaco) {
  monaco.editor.defineTheme("wirelab-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "5b6880" },
      { token: "keyword", foreground: "1d4ed8" },
      { token: "number", foreground: "0f766e" },
      { token: "string", foreground: "a14a07" }
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#14213c",
      "editorLineNumber.foreground": "#7f8ca3",
      "editorLineNumber.activeForeground": "#14213c",
      "editor.lineHighlightBackground": "#f3f6fa",
      "editor.lineHighlightBorder": "#00000000"
    }
  });
  monaco.editor.defineTheme("wirelab-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "8ea0bd" },
      { token: "keyword", foreground: "7cc7ff" },
      { token: "number", foreground: "7fe3c4" },
      { token: "string", foreground: "f2b880" }
    ],
    colors: {
      "editor.background": "#13203a",
      "editor.foreground": "#e4ebf5",
      "editorLineNumber.foreground": "#7185a6",
      "editorLineNumber.activeForeground": "#eef3f9",
      "editor.lineHighlightBackground": "#1a2a49",
      "editor.lineHighlightBorder": "#00000000",
      "editorWidget.background": "#182744",
      "editorWidget.border": "#2a3b5c",
      "diffEditor.removedLineBackground": "#ff6b8a1f",
      "diffEditor.removedTextBackground": "#ff6b8a33",
      "diffEditor.insertedLineBackground": "#34d3991a",
      "diffEditor.insertedTextBackground": "#34d39933",
      "diffEditor.diagonalFill": "#2a3b5c80"
    }
  });
}

const themeName = () => (document.documentElement.dataset.theme === "dark" ? "wirelab-dark" : "wirelab-light");

const ARDUINO_API = [
  ["pinMode", "pinMode(${1:pin}, ${2|OUTPUT,INPUT,INPUT_PULLUP|});", "Set a pin as input or output"],
  ["digitalWrite", "digitalWrite(${1:pin}, ${2|HIGH,LOW|});", "Drive a pin high or low"],
  ["digitalRead", "digitalRead(${1:pin})", "Read HIGH or LOW"],
  ["analogRead", "analogRead(${1:pin})", "Read an analog pin (0–1023: 0 V to 5 V)"],
  ["analogWrite", "analogWrite(${1:pin}, ${2:value});", "PWM output, 0–255"],
  ["delay", "delay(${1:ms});", "Wait (blocks everything else)"],
  ["delayMicroseconds", "delayMicroseconds(${1:us});", "Short wait in microseconds"],
  ["millis", "millis()", "Milliseconds since start"],
  ["micros", "micros()", "Microseconds since start"],
  ["tone", "tone(${1:pin}, ${2:frequency});", "Play a square-wave tone"],
  ["noTone", "noTone(${1:pin});", "Stop a tone"],
  ["pulseIn", "pulseIn(${1:pin}, ${2|HIGH,LOW|}, ${3:30000})", "Measure a pulse in microseconds"],
  ["map", "map(${1:value}, ${2:fromLow}, ${3:fromHigh}, ${4:toLow}, ${5:toHigh})", "Re-map a number to another range"],
  ["constrain", "constrain(${1:value}, ${2:low}, ${3:high})", "Limit a number to a range"],
  ["attachInterrupt", "attachInterrupt(digitalPinToInterrupt(${1:pin}), ${2:handler}, ${3|CHANGE,RISING,FALLING|});", "Run a function when a pin changes"],
  ["Serial.begin", "Serial.begin(${1:115200});", "Start the serial port"],
  ["Serial.println", "Serial.println(${1});", "Print a line to the Serial Monitor"],
  ["Serial.print", "Serial.print(${1});", "Print without a new line"],
  ["Serial.available", "Serial.available()", "Bytes waiting to be read"],
  ["Serial.read", "Serial.read()", "Read one byte"],
  ["setup", "void setup() {\n\t$0\n}", "Runs once at start"],
  ["loop", "void loop() {\n\t$0\n}", "Runs over and over"]
];
const ARDUINO_WORDS = ["HIGH", "LOW", "INPUT", "OUTPUT", "INPUT_PULLUP", "LED_BUILTIN", "true", "false"];

function registerArduino(monaco) {
  if (completionsRegistered) return;
  completionsRegistered = true;
  monaco.languages.registerCompletionItemProvider("cpp", {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
      const Kind = monaco.languages.CompletionItemKind;
      const Rule = monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
      return {
        suggestions: [
          ...ARDUINO_API.map(([label, insertText, documentation]) => ({ label, kind: Kind.Function, insertText, insertTextRules: Rule, documentation, range })),
          ...ARDUINO_WORDS.map((label) => ({ label, kind: Kind.Constant, insertText: label, range })),
          ...CODE_SNIPPETS.map((s) => ({ label: `snippet: ${s.label}`, kind: Kind.Snippet, insertText: s.code, documentation: s.label, range }))
        ]
      };
    }
  });
}

export function languageFor(name) {
  if (/\.(ino|c|cpp|h|hpp)$/i.test(name)) return "cpp";
  if (/\.md$/i.test(name)) return "markdown";
  return "plaintext";
}

function download(name, content) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * @param {{
 *   projectId: string; files: Array<{ name: string; content: string }>; activeFile: string;
 *   onActiveFileChange: (name: string) => void; onChange: (name: string, content: string) => void;
 *   onFilesChange: (files: Array<{ name: string; content: string }>) => void;
 *   externalVersion: number; onNotice: (msg: string, variant?: string) => void;
 *   reveal?: { file: string; line: number; n: number }  — select that line (n makes repeats count);
 *   markers?: Array<{ file: string; line: number; column: number | null; message: string; severity: "error" | "warning" }>  — compiler messages;
 * }} props
 */
export default function CodeEditor({ projectId, files, activeFile, onActiveFileChange, onChange, onFilesChange, externalVersion, onNotice, reveal, markers = null, onAsk = null }) {
  const hostRef = useRef(null);
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const modelsRef = useRef(new Map());
  const applyingRef = useRef(false);
  const filesRef = useRef(files);
  filesRef.current = files;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onAskRef = useRef(onAsk);
  onAskRef.current = onAsk;
  const [state, setState] = useState("loading"); // loading | ready | fallback
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [snippetOpen, setSnippetOpen] = useState(false);

  const { dark } = useTheme();
  useEffect(() => {
    if (state === "ready") monacoRef.current?.editor.setTheme(dark ? "wirelab-dark" : "wirelab-light"); // every open editor at once
  }, [dark, state]);

  const current = files.find((f) => f.name === activeFile) || files[0];

  const uriFor = useCallback((monaco, name) => monaco.Uri.parse(`inmemory://lab/${projectId}/${encodeURIComponent(name)}`), [projectId]);

  const ensureModel = useCallback(
    (monaco, file) => {
      let model = modelsRef.current.get(file.name);
      if (!model || model.isDisposed()) {
        const uri = uriFor(monaco, file.name);
        model = monaco.editor.getModel(uri) || monaco.editor.createModel(file.content, languageFor(file.name), uri);
        if (model.getValue() !== file.content) model.setValue(file.content);
        model.onDidChangeContent(() => {
          if (applyingRef.current) return;
          onChangeRef.current(file.name, model.getValue());
        });
        modelsRef.current.set(file.name, model);
      }
      return model;
    },
    [uriFor]
  );

  // Load Monaco once.
  useEffect(() => {
    let cancelled = false;
    loadMonaco()
      .then((monaco) => {
        if (cancelled || !hostRef.current) return;
        monacoRef.current = monaco;
        const first = filesRef.current.find((f) => f.name === activeFile) || filesRef.current[0];
        for (const f of filesRef.current) ensureModel(monaco, f);
        editorRef.current = monaco.editor.create(hostRef.current, {
          model: first ? modelsRef.current.get(first.name) : null,
          theme: themeName(),
          fontSize: 13,
          minimap: { enabled: false },
          automaticLayout: true,
          scrollBeyondLastLine: false,
          tabSize: 2,
          renderLineHighlight: "line",
          fixedOverflowWidgets: true,
          wordWrap: "off"
        });
        // Right-click on the code (or F1): the lines that are selected, or the one the cursor is on.
        editorRef.current.addAction({
          id: "ask-assistant",
          label: "Ask the assistant to explain this",
          contextMenuGroupId: "0_assistant",
          run: (ed) => {
            const sel = ed.getSelection();
            const file = [...modelsRef.current].find(([, m]) => m === ed.getModel())?.[0];
            if (!sel || !file) return;
            const to = sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber ? sel.endLineNumber - 1 : sel.endLineNumber;
            onAskRef.current?.({ file, from: sel.startLineNumber, to });
          }
        });
        setState("ready");
      })
      .catch((e) => {
        console.warn("[lab] code editor fell back to plain text:", e?.message || e);
        if (!cancelled) setState("fallback");
      });
    const models = modelsRef.current;
    return () => {
      cancelled = true;
      editorRef.current?.dispose();
      editorRef.current = null;
      for (const m of models.values()) if (!m.isDisposed()) m.dispose();
      models.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Files added / removed → models; switch the editor to the active file.
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== "ready" || !monaco) return;
    const names = new Set(files.map((f) => f.name));
    for (const [name, model] of modelsRef.current) {
      if (!names.has(name)) {
        if (!model.isDisposed()) model.dispose();
        modelsRef.current.delete(name);
      }
    }
    for (const f of files) ensureModel(monaco, f);
    const target = modelsRef.current.get(current?.name);
    if (target && editorRef.current && editorRef.current.getModel() !== target) editorRef.current.setModel(target);
  }, [files, current?.name, state, ensureModel]);

  // Content changed outside the editor (assistant, undo, restore) → update models, keeping Monaco's own undo.
  useEffect(() => {
    if (state !== "ready") return;
    applyingRef.current = true;
    try {
      for (const f of filesRef.current) {
        const model = modelsRef.current.get(f.name);
        if (model && !model.isDisposed() && model.getValue() !== f.content) {
          model.pushEditOperations([], [{ range: model.getFullModelRange(), text: f.content }], () => null);
        }
      }
    } finally {
      applyingRef.current = false;
    }
  }, [externalVersion, state]);

  // "Show in code" from the checks: put the line in view and select it.
  useEffect(() => {
    const ed = editorRef.current;
    if (state !== "ready" || !ed || !reveal?.line) return;
    const model = modelsRef.current.get(reveal.file);
    if (!model || model.isDisposed()) return;
    if (ed.getModel() !== model) ed.setModel(model);
    const line = Math.min(reveal.line, model.getLineCount());
    ed.revealLineInCenter(line);
    ed.setSelection({ startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: model.getLineMaxColumn(line) });
    ed.focus();
  }, [reveal, state]);

  // Compiler errors and warnings: squiggles in the files they belong to (cleared when markers go away).
  useEffect(() => {
    const monaco = monacoRef.current;
    if (state !== "ready" || !monaco) return;
    for (const [name, model] of modelsRef.current) {
      if (model.isDisposed()) continue;
      const mine = (markers || []).filter((m) => m.file === name && m.line);
      monaco.editor.setModelMarkers(
        model,
        "compile",
        mine.map((m) => {
          const line = Math.min(m.line, model.getLineCount());
          const col = m.column ? Math.min(m.column, model.getLineMaxColumn(line)) : 1;
          return {
            severity: m.severity === "warning" ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error,
            message: m.message,
            startLineNumber: line,
            startColumn: col,
            endLineNumber: line,
            endColumn: model.getLineMaxColumn(line),
            source: "compiler"
          };
        })
      );
    }
  }, [markers, files, state]);

  const insertSnippet = (code) => {
    setSnippetOpen(false);
    const ed = editorRef.current;
    if (ed) {
      const sel = ed.getSelection();
      ed.executeEdits("snippet", [{ range: sel, text: code, forceMoveMarkers: true }]);
      ed.focus();
    } else if (current) {
      onChange(current.name, `${current.content}${current.content.endsWith("\n") ? "" : "\n"}${code}`);
    }
  };

  const addFile = (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!FILE_NAME_RE.test(name)) {
      onNotice("Use a name like helpers.h or notes.md (letters, numbers, - _ .).", "warning");
      return;
    }
    if (files.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      onNotice("A file with that name already exists.", "warning");
      return;
    }
    if (files.length >= LAB_LIMITS.files) {
      onNotice(`A project can hold up to ${LAB_LIMITS.files} files.`, "warning");
      return;
    }
    onFilesChange([...files, { name, content: /\.(h|hpp)$/i.test(name) ? "#pragma once\n\n" : "" }]);
    onActiveFileChange(name);
    setAdding(false);
    setNewName("");
  };

  const removeFile = (name) => {
    const inos = files.filter((f) => /\.ino$/i.test(f.name));
    if (/\.ino$/i.test(name) && inos.length <= 1) {
      onNotice("A project needs one .ino sketch file.", "warning");
      return;
    }
    if (!window.confirm(`Delete ${name}? You can get it back from Versions if it was saved.`)) return;
    const next = files.filter((f) => f.name !== name);
    onFilesChange(next);
    if (activeFile === name) onActiveFileChange(next[0]?.name || "");
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex shrink-0 items-center gap-1 border-b border-slate-200 px-2">
        <div className="flex min-w-0 flex-1 items-center overflow-x-auto" role="tablist" aria-label="Files">
          {files.map((f) => {
            const active = f.name === current?.name;
            return (
              <div
                key={f.name}
                className={`group flex shrink-0 items-center gap-1 border-b-2 px-2.5 py-1.5 text-[12.5px] ${active ? "border-slate-900 font-medium text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}
              >
                <button type="button" role="tab" aria-selected={active} onClick={() => onActiveFileChange(f.name)} className="font-mono">
                  {f.name}
                </button>
                {files.length > 1 ? (
                  <button type="button" onClick={() => removeFile(f.name)} className="rounded text-slate-400 opacity-0 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100" aria-label={`Delete ${f.name}`}>
                    <LabIcon name="close" className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
            );
          })}
          {adding ? (
            <form onSubmit={addFile} className="flex items-center gap-1 px-1">
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
                onBlur={() => !newName.trim() && setAdding(false)}
                placeholder="helpers.h"
                className={`${input} h-7 w-32 font-mono text-[12px]`}
                aria-label="New file name"
              />
            </form>
          ) : (
            <button type="button" onClick={() => setAdding(true)} className={`${iconBtn} h-7 w-7`} title="New file" aria-label="New file">
              <LabIcon name="plus" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="relative flex shrink-0 items-center gap-0.5">
          <button type="button" onClick={() => setSnippetOpen((v) => !v)} className={`${btn} h-7 px-2 text-[12px]`} aria-expanded={snippetOpen}>
            Insert snippet
          </button>
          {snippetOpen ? (
            <div className="absolute right-16 top-8 z-30 max-h-80 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-surface py-1 shadow-lg" onMouseLeave={() => setSnippetOpen(false)}>
              {CODE_SNIPPETS.map((s, i) => (
                <div key={s.id}>
                  {s.group && CODE_SNIPPETS[i - 1]?.group !== s.group ? <div className="mt-1 border-t border-slate-100 px-3 pb-0.5 pt-1.5 text-[11.5px] font-medium text-slate-500">Parts</div> : null}
                  <button type="button" onClick={() => insertSnippet(s.code)} className="block w-full px-3 py-1.5 text-left text-[12.5px] text-slate-700 hover:bg-slate-50">
                    {s.label}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            className={`${iconBtn} h-7 w-7`}
            title="Copy file"
            aria-label="Copy file"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(current?.content || "");
                onNotice("Copied.");
              } catch {
                onNotice("Couldn't copy — select the text and copy it instead.", "warning");
              }
            }}
          >
            <LabIcon name="copy" className="h-3.5 w-3.5" />
          </button>
          <button type="button" className={`${iconBtn} h-7 w-7`} title="Download file" aria-label="Download file" onClick={() => current && download(current.name, current.content)}>
            <LabIcon name="download" className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} className={`absolute inset-0 ${state === "ready" ? "" : "invisible"}`} />
        {state === "loading" ? <p className="absolute inset-0 flex items-center justify-center text-[12.5px] text-slate-400">Loading editor…</p> : null}
        {state === "fallback" && current ? (
          <div className="absolute inset-0 flex flex-col">
            <p className="shrink-0 border-b border-amber-100 bg-amber-50 px-3 py-1 text-[11.5px] text-amber-900">The full code editor couldn't load, so this is a plain text editor. Your code still saves.</p>
            <textarea
              key={current.name}
              value={current.content}
              onChange={(e) => onChange(current.name, e.target.value)}
              spellCheck={false}
              className="min-h-0 flex-1 resize-none bg-surface p-3 font-mono text-[13px] leading-relaxed text-slate-900 focus:outline-none"
              aria-label={`Contents of ${current.name}`}
            />
          </div>
        ) : null}
      </div>

    </div>
  );
}

/** Side-by-side review of a proposed file change before it's applied. */
export function CodeDiffModal({ fileName, original, modified, isNew, onApply, onClose, source = "the assistant's version", note = null }) {
  const hostRef = useRef(null);
  const [mode, setMode] = useState("loading");

  useEffect(() => {
    let editor;
    let models = [];
    let cancelled = false;
    loadMonaco()
      .then((monaco) => {
        if (cancelled || !hostRef.current) return;
        const lang = languageFor(fileName);
        models = [monaco.editor.createModel(original, lang), monaco.editor.createModel(modified, lang)];
        editor = monaco.editor.createDiffEditor(hostRef.current, {
          theme: themeName(),
          readOnly: true,
          automaticLayout: true,
          renderSideBySide: true,
          minimap: { enabled: false },
          fontSize: 12.5,
          scrollBeyondLastLine: false
        });
        editor.setModel({ original: models[0], modified: models[1] });
        setMode("ready");
      })
      .catch(() => !cancelled && setMode("plain"));
    return () => {
      cancelled = true;
      editor?.dispose();
      for (const m of models) m.dispose();
    };
  }, [fileName, original, modified]);

  return (
    <Modal
      title={`${isNew ? "New file" : "Changes to"} ${fileName}`}
      onClose={onClose}
      size="max-w-5xl"
      footer={
        <>
          <button type="button" onClick={onClose} className={`${btn} h-9`}>
            Cancel
          </button>
          <button type="button" onClick={onApply} className={`${btnPrimary} h-9`}>
            {isNew ? "Add file" : "Apply changes"}
          </button>
        </>
      }
    >
      <p className="mb-2 text-[12.5px] text-slate-500">Left: your current code. Right: {source}. Nothing changes until you apply it, and you can undo afterwards.</p>
      {note ? <p className="mb-2 rounded-md bg-slate-50 px-2.5 py-2 text-[12.5px] text-slate-700">{note}</p> : null}
      <div className="relative h-[60vh] overflow-hidden rounded-lg border border-slate-200">
        <div ref={hostRef} className={`absolute inset-0 ${mode === "ready" ? "" : "invisible"}`} />
        {mode === "loading" ? <p className="absolute inset-0 flex items-center justify-center text-[12.5px] text-slate-400">Loading…</p> : null}
        {mode === "plain" ? (
          <div className="absolute inset-0 grid grid-cols-2 divide-x divide-slate-200">
            <pre className="overflow-auto p-3 font-mono text-[12px] text-slate-700">{original || "(empty)"}</pre>
            <pre className="overflow-auto p-3 font-mono text-[12px] text-slate-900">{modified}</pre>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
