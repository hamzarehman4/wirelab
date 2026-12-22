"use client";

/**
 * The student's level: Beginner, Intermediate or Advanced. It changes the wording and how many numbers
 * the Lab shows — never which parts or features are available. Kept per browser.
 */
import { useCallback, useSyncExternalStore } from "react";

export const LEVELS = [
  { id: "beginner", label: "Beginner", hint: "Plain words; numbers behind a click" },
  { id: "intermediate", label: "Intermediate", hint: "Readings with volts and milliamps" },
  { id: "advanced", label: "Advanced", hint: "Every number, part ids and model assumptions" }
];
const KEY = "electronic-lab-level";
const DEFAULT = "intermediate";
const EVENT = "electronic-lab-level";
let memory = null; // used when storage is blocked (private mode)

function read() {
  try {
    const v = window.localStorage.getItem(KEY);
    return LEVELS.some((l) => l.id === v) ? v : memory || DEFAULT;
  } catch {
    return memory || DEFAULT;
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

/** @returns {[string, (id: string) => void]} */
export function useLevel() {
  const level = useSyncExternalStore(subscribe, read, () => DEFAULT);
  const set = useCallback((id) => {
    if (!LEVELS.some((l) => l.id === id)) return;
    memory = id;
    try {
      window.localStorage.setItem(KEY, id);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [level, set];
}
