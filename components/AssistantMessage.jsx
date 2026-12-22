"use client";

import { useState } from "react";
import { getComponentDef } from "../lib/components";
import { streamingView } from "../lib/assistantHistory";
import { kindName, partName, pinName } from "../lib/names";
import { parsePinRef } from "../lib/schema";
import Markdown from "./Markdown";
import { LabIcon, Spinner, btn, btnPrimary } from "./labUi";

/**
 * One answer: its text, the code and circuit changes it suggests as cards to review, and what
 * WireLab's own checks say about them. Nothing here changes the project by itself.
 */

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const small = "rounded px-1.5 py-0.5 text-[11.5px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const card = "mt-2.5 rounded-lg border border-slate-200 bg-surface p-2.5";

/** "led1.anode" → "LED (red) · Anode", also for a part the suggestion adds. */
function endName(circuit, patch, ref) {
  const r = parsePinRef(ref);
  const added = patch.add.find((a) => a.ref === r?.inst);
  if (!added) return pinName(circuit, ref);
  const def = getComponentDef(added.type);
  return `new ${added.label || kindName(added.type)} · ${def?.pinById.get(r.pin)?.label.split(" (")[0] || r.pin}`;
}

export default function AssistantMessage({ m, circuit, refOf, last, busy, showModel, onSettings, onReviewCode, onApplyCircuit, onRetry, onAsk }) {
  if (m.error) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] leading-relaxed text-rose-900" role="alert">
        {m.error}
        {m.settings || last ? (
          <span className="mt-1.5 flex gap-3">
            {m.settings ? (
              <button type="button" onClick={onSettings} className="font-semibold underline underline-offset-2">
                Open AI settings
              </button>
            ) : null}
            {last ? (
              <button type="button" onClick={onRetry} disabled={busy} className="font-semibold underline underline-offset-2">
                Try again
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
    );
  }
  if (m.streaming) {
    const { text, writing } = streamingView(m.raw || "");
    return (
      <div aria-busy="true">
        <Markdown content={text} refOf={refOf} />
        <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-slate-500" role="status">
          <Spinner className="h-3 w-3" />
          {writing ? `Writing ${writing.what}${writing.lines > 1 ? `, ${writing.lines} lines so far` : ""}…` : m.raw ? "Writing…" : "Reading your project…"}
        </p>
      </div>
    );
  }
  const code = m.code || [];
  return (
    <div data-answer>
      <Markdown content={m.text} refOf={refOf} />
      {code.length && m.circuit ? <p className="mt-2.5 text-[12px] text-slate-600">These two go together: apply both, so the code and the wiring use the same pins.</p> : null}
      {m.circuit ? <CircuitCard m={m} circuit={circuit} onApply={onApplyCircuit} /> : null}
      {code.map((c) => (
        <CodeCard key={c.file} c={c} changes={m.check?.changes?.[c.file]} applied={Boolean(m.applied?.code?.includes(c.file))} onReview={() => onReviewCode(c)} />
      ))}
      {m.check ? <Check check={m.check} onAsk={last && !busy ? onAsk : null} /> : null}
      {m.notes?.length ? <p className="mt-2 text-[12px] leading-relaxed text-amber-800">{m.notes.join(" ")}</p> : null}
      <div className="-ml-1.5 mt-1.5 flex flex-wrap items-center gap-1">
        <CopyAnswer text={m.text} />
        {last ? (
          <button type="button" onClick={onRetry} disabled={busy} className={small} title="Ask the same question again, with the model chosen above">
            Try again
          </button>
        ) : null}
        {showModel && m.model ? (
          <span className="ml-auto max-w-[55%] truncate text-[11.5px] text-slate-500" data-answered-by>
            {m.model}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function CopyAnswer({ text }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }, () => {})
      }
      className={small}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

function CodeCard({ c, changes, applied, onReview }) {
  return (
    <div className={card} data-proposal={c.file}>
      <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-slate-900">
        <LabIcon name="file" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="min-w-0 truncate">{c.file}</span>
        <span className="ml-auto shrink-0 text-[12px] font-normal tabular-nums">
          {changes ? (
            <span aria-label={`${plural(changes.added, "line")} added, ${changes.removed} removed`}>
              <span className="text-emerald-700">+{changes.added}</span> <span className="text-rose-700">−{changes.removed}</span>
            </span>
          ) : (
            <span className="text-slate-500">{plural(c.content.trimEnd().split("\n").length, "line")}</span>
          )}
        </span>
      </p>
      {c.leftOut ? <p className="mt-1 text-[12px] leading-relaxed text-amber-800">The model seems to have left part of the file out. Applying this would delete that part of your code.</p> : null}
      <button type="button" onClick={onReview} className={`${applied || c.leftOut ? btn : btnPrimary} mt-2 h-8`}>
        {applied ? "Applied. Review again" : "Review changes"}
      </button>
    </div>
  );
}

function CircuitCard({ m, circuit, onApply }) {
  const patch = m.circuit;
  const res = m.applyResult;
  return (
    <div className={card} data-proposal="circuit">
      <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-slate-900">
        <LabIcon name="plug" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        {patch.summary || "Change the circuit"}
      </p>
      <ul className="mt-1.5 space-y-0.5 text-[12px] leading-relaxed text-slate-700">
        {patch.add.map((a) => (
          <li key={a.ref}>Add {getComponentDef(a.type)?.name || a.type}</li>
        ))}
        {patch.remove.map((id) => (
          <li key={id} className="text-rose-700">
            Remove {partName(circuit, id)}
          </li>
        ))}
        {patch.connect.slice(0, 40).map((k) => (
          <li key={`${k.from}|${k.to}`}>
            Wire {endName(circuit, patch, k.from)} <span className="text-slate-400">to</span> {endName(circuit, patch, k.to)}
          </li>
        ))}
      </ul>
      {patch.problems?.length ? <p className="mt-1.5 text-[12px] leading-relaxed text-amber-800">{patch.problems.join(" ")}</p> : null}
      {m.applied?.circuit ? (
        <p className="mt-2 text-[12px] leading-relaxed text-emerald-700">
          Applied{res ? `: ${plural(res.added.length, "part")}, ${plural(res.wires, "wire")}` : ""}. Undo in the top bar takes it back.
          {res?.skipped?.length ? <span className="block text-amber-800">Skipped: {res.skipped.join("; ")}</span> : null}
        </p>
      ) : (
        <button type="button" onClick={onApply} className={`${btnPrimary} mt-2 h-8`}>
          Apply to the circuit
        </button>
      )}
    </div>
  );
}

/** What compiling and the wiring checks say about the suggestion, with a way to send it back. */
function Check({ check, onAsk }) {
  const { compile, fixes = [], leaves = [] } = check;
  const errors = compile?.errors || [];
  if (!compile && !fixes.length && !leaves.length) return null;
  const sendBack = () =>
    onAsk(
      [
        errors.length ? `Your code doesn't compile:\n${errors.slice(0, 5).map((e) => `- ${e.file}${e.line ? `:${e.line}` : ""} ${e.message}`).join("\n")}` : "",
        leaves.length ? `With your change, WireLab finds: ${leaves.map((t) => `“${t}”`).join(", ")}.` : "",
        "Please correct your suggestion."
      ]
        .filter(Boolean)
        .join("\n\n")
    );
  return (
    <div className="mt-2 space-y-1 text-[12px] leading-relaxed" data-check={compile === "busy" ? "busy" : errors.length || leaves.length ? "problems" : "ok"}>
      {compile === "busy" ? (
        <p className="flex items-center gap-1.5 text-slate-500">
          <Spinner className="h-3 w-3" /> Checking that it compiles…
        </p>
      ) : null}
      {compile === "ok" ? <Line tone="text-emerald-700" icon="check">It compiles</Line> : null}
      {errors.length ? (
        <Line tone="text-rose-700" icon="alert">
          It doesn't compile: {errors[0].line ? `line ${errors[0].line}, ` : ""}
          {errors[0].message}
          {errors.length > 1 ? ` (and ${errors.length - 1} more)` : ""}
        </Line>
      ) : null}
      {fixes.length ? <Line tone="text-emerald-700" icon="check">Fixes: {fixes.join("; ")}</Line> : null}
      {leaves.length ? <Line tone="text-amber-800" icon="alert">New problem: {leaves.join("; ")}</Line> : null}
      {onAsk && (errors.length || leaves.length) ? (
        <button type="button" onClick={sendBack} className={`${btn} !mt-1.5 h-7`}>
          Ask it to correct this
        </button>
      ) : null}
    </div>
  );
}

function Line({ tone, icon, children }) {
  return (
    <p className={`flex items-start gap-1.5 ${tone}`}>
      <LabIcon name={icon} className="mt-[3px] h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}
