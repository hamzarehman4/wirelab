"use client";

/**
 * Light or dark, for the whole app. The choice is kept in this browser; "system" follows the
 * computer's setting. app/layout.jsx applies the saved choice before the first paint, so a page
 * never flashes in the wrong theme.
 */
import { useSyncExternalStore } from "react";
import { THEME_KEY } from "../lib/theme";

const EVENT = "wirelab-theme";
export const THEMES = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["system", "System"]
];

function readChoice() {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    return THEMES.some(([id]) => id === saved) ? saved : "system";
  } catch {
    return document.documentElement.dataset.themeChoice || "system";
  }
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");
const resolve = (choice) => (choice === "system" ? (systemDark().matches ? "dark" : "light") : choice);

function apply() {
  document.documentElement.dataset.theme = resolve(readChoice());
}

function subscribe(cb) {
  const changed = () => {
    apply();
    cb();
  };
  const media = systemDark();
  window.addEventListener(EVENT, changed);
  window.addEventListener("storage", changed);
  media.addEventListener("change", changed);
  return () => {
    window.removeEventListener(EVENT, changed);
    window.removeEventListener("storage", changed);
    media.removeEventListener("change", changed);
  };
}

export function setTheme(choice) {
  document.documentElement.dataset.themeChoice = choice; // when storage is blocked: for this page only
  try {
    window.localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** @returns {{ choice: "light" | "dark" | "system"; dark: boolean }} */
export function useTheme() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => "system");
  const dark = useSyncExternalStore(subscribe, () => resolve(readChoice()) === "dark", () => false);
  return { choice, dark };
}
