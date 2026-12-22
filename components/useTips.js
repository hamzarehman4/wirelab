"use client";

/**
 * First-time tips under the bench. Each tip shows until the student has done that thing once
 * (added a part, drawn a wire, moved the view), then it stays gone on this browser.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";

const KEY = "electronic-lab-tips";
const EVENT = "electronic-lab-tips";
let memory = "";

function read() {
  try {
    return window.localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

function subscribe(cb) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function markTip(id) {
  if (typeof window === "undefined") return;
  const done = new Set(read().split(",").filter(Boolean));
  if (done.has(id)) return;
  done.add(id);
  memory = [...done].join(",");
  try {
    window.localStorage.setItem(KEY, memory);
  } catch {
    /* private mode: remembered for this page only */
  }
  window.dispatchEvent(new Event(EVENT));
}

/**
 * @param {Array<[string, string]>} tips [id, text] in the order to show them
 * @param {{ parts: number, wires: number }} counts marks "add" / "wire" when these go up
 * @returns {string} the tips still to learn, joined with " · " ("" when all are done)
 */
export function useTips(tips, counts) {
  const raw = useSyncExternalStore(subscribe, read, () => "add,wire,view");
  const prev = useRef(counts);
  useEffect(() => {
    if (counts.parts > prev.current.parts) markTip("add");
    if (counts.wires > prev.current.wires) markTip("wire");
    prev.current = counts;
  }, [counts]);
  const done = new Set(raw.split(",").filter(Boolean));
  return tips
    .filter(([id]) => !done.has(id))
    .map(([, text]) => text)
    .join(" · ");
}
