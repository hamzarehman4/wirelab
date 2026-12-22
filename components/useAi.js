"use client";

import { useEffect, useSyncExternalStore } from "react";
import { labFetch } from "./labApi";

/**
 * The AI models set up in AI settings, shared by everything on the page, and which one the assistant
 * uses. The choice is this browser's; the providers themselves are kept by the server.
 */

const CHOICE_KEY = "wirelab-ai-model";
const EMPTY = { loaded: false, connections: [], choice: "" };
let state = EMPTY;
let loading = null;
const listeners = new Set();

function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const readChoice = () => {
  try {
    return window.localStorage.getItem(CHOICE_KEY) || "";
  } catch {
    return state.choice; // private mode: remembered for this page only
  }
};

export const modelKey = (connection, model) => `${connection}|${model}`;

export function chooseModel(key) {
  try {
    window.localStorage.setItem(CHOICE_KEY, key);
  } catch {
    /* kept in memory below */
  }
  set({ choice: key });
}

/** Read the providers again (after a change in AI settings). */
export function reloadAi() {
  loading = labFetch("/api/ai")
    .then((r) => set({ loaded: true, connections: r.connections, choice: readChoice() }))
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** @returns {{ loaded: boolean, connections: any[], models: Array<{ key: string, connection: string, model: string, provider: string }>, current: any }} */
export function useAi() {
  const s = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  useEffect(() => {
    if (!state.loaded && !loading) reloadAi().catch(() => {}); // asking a question shows the real error
  }, []);
  const models = s.connections.flatMap((c) => c.models.map((model) => ({ key: modelKey(c.id, model), connection: c.id, model, provider: c.name })));
  return { loaded: s.loaded, connections: s.connections, models, current: models.find((m) => m.key === s.choice) || models[0] || null };
}
