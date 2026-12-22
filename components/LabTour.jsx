"use client";

import { useCallback, useEffect, useState } from "react";
import { btn, btnPrimary } from "./labUi";

const KEY = "electronic-lab-tour";
const BELOW_TIPS = 112; // from the top of the bench to under its toolbar and three lines of tips

const STEPS = [
  {
    target: 'aside[aria-label="Parts library"]',
    side: "right",
    title: "1. Take parts from the library",
    text: "Drag a part onto the breadboard. Its legs drop into the holes, and holes in the same row of five are joined."
  },
  {
    target: "[data-bench-safe]",
    side: "inside",
    title: "2. Wire them up",
    text: "Click a pin or hole, then another, to run a jumper wire. Click a part to see its pins and settings in the Inspector."
  },
  {
    target: '[data-run-button="run"], [data-run-button="stop"]',
    side: "below",
    title: "3. Press Start",
    text: "Your sketch compiles and runs on a virtual Arduino: LEDs light, buttons and sliders work, and Serial prints. Upload sends it to a real board."
  }
];

function seen() {
  try {
    return window.localStorage.getItem(KEY) === "done";
  } catch {
    return true;
  }
}

/**
 * Three-step tour the first time someone opens the Lab on this browser. It points at the real
 * controls and never blocks them (only its own card takes clicks).
 */
export default function LabTour({ ready, guided = false }) {
  const [step, setStep] = useState(-1);
  const [rect, setRect] = useState(null);

  useEffect(() => {
    if (ready && !seen()) setStep(0);
  }, [ready]);

  const measure = useCallback(() => {
    if (step < 0) return;
    const el = document.querySelector(STEPS[step].target);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const finish = useCallback(() => {
    try {
      window.localStorage.setItem(KEY, "done");
    } catch {
      /* private mode: shows again next time */
    }
    setStep(-1);
  }, []);

  // Esc skips the tour, unless it belongs to a field or to a window open on top.
  const open = step >= 0;
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.target.closest?.("input, textarea, select, [contenteditable=true]") || document.querySelector("[aria-modal=true]")) return;
      finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, finish]);

  if (!open) return null;
  const s = STEPS[step];
  const last = step === STEPS.length - 1;
  const W = 300;
  let pos = { left: 24, top: 80 };
  if (rect) {
    if (s.side === "right") pos = { left: Math.min(rect.right + 12, window.innerWidth - W - 12), top: rect.top + BELOW_TIPS };
    else if (s.side === "below") pos = { left: Math.max(12, Math.min(rect.right - W, window.innerWidth - W - 12)), top: rect.bottom + 10 };
    else pos = { left: rect.left + 24, top: rect.top + BELOW_TIPS };
  }

  return (
    <>
      {rect ? <div className="pointer-events-none fixed z-[65] rounded-lg ring-2 ring-accent" style={{ left: rect.left - 3, top: rect.top - 3, width: rect.width + 6, height: rect.height + 6 }} aria-hidden /> : null}
      <div role="dialog" aria-label="Quick tour" className="fixed z-[66] rounded-xl border border-slate-200 bg-surface p-4 shadow-lg" style={{ ...pos, width: W }} data-lab-tour={step + 1}>
        <p className="text-[11.5px] font-medium text-slate-500">
          Quick tour · {step + 1} of {STEPS.length}
        </p>
        <p className="mt-0.5 text-[14px] font-semibold text-slate-900">{s.title}</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-slate-600">
          {s.text}
          {last && guided ? " This is a guided project: the Guide tab checks each step as you go." : ""}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={finish} className="text-[12.5px] text-slate-500 hover:text-slate-800">
            Skip
          </button>
          <span className="ml-auto flex gap-1.5">
            {step > 0 ? (
              <button type="button" onClick={() => setStep(step - 1)} className={`${btn} h-8`}>
                Back
              </button>
            ) : null}
            <button type="button" onClick={() => (last ? finish() : setStep(step + 1))} className={`${btnPrimary} h-8`}>
              {last ? "Got it" : "Next"}
            </button>
          </span>
        </div>
      </div>
    </>
  );
}
