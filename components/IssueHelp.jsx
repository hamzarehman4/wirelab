"use client";

import { askAboutIssue } from "../lib/assistantAsk";
import { conceptFor } from "../lib/learn/concepts";
import { LearnWhy } from "./GuidePanel";
import { LabIcon } from "./labUi";

/** Opens the assistant with a question about what is right here. */
export function AskButton({ onClick, label = "Ask the assistant", className = "" }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex shrink-0 items-center gap-1 rounded text-[11.5px] font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${className}`} data-ask-assistant>
      <LabIcon name="sparkle" className="h-3 w-3" />
      {label}
    </button>
  );
}

/** Under a warning: the concept behind it, and the assistant for this very case. */
export function IssueHelp({ issue, onConcept, onAsk }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3">
      <LearnWhy concept={conceptFor(issue.code)} onOpen={onConcept} />
      {onAsk ? <AskButton onClick={() => onAsk(askAboutIssue(issue).text)} className="mt-1" /> : null}
    </div>
  );
}
