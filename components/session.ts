"use client";

import { useSyncExternalStore } from "react";
import { createStore, initialState, nowLocal, type Screen } from "@/lib/session";
import { runTool, type ToolResult } from "@/lib/tools";
import { localToday } from "@/lib/util";

/** One session store for the whole app. Voice (milestone 3) will call runTool on the same store. */
export const store = createStore(initialState(localToday(), nowLocal()));

export function useSession() {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

// ---- toasts ----

export interface Toast {
  id: number;
  kind: "error" | "info";
  text: string;
}
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
let nextId = 1;

export function toast(text: string, kind: Toast["kind"] = "error") {
  const t = { id: nextId++, kind, text };
  toasts = [...toasts, t];
  toastListeners.forEach((l) => l());
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    toastListeners.forEach((l) => l());
  }, 5000);
}

export function useToasts() {
  return useSyncExternalStore(
    (fn) => {
      toastListeners.add(fn);
      return () => toastListeners.delete(fn);
    },
    () => toasts,
    () => toasts,
  );
}

/** Runs a tool from a tap. Failures show as a toast; warnings as info. */
export function ui(name: string, args: Record<string, unknown> = {}): ToolResult {
  const r = runTool(store, name, args, "ui");
  if (!r.ok) toast(r.message);
  else if (typeof r.warning === "string") toast(r.warning, "info");
  return r;
}

export function go(screen: Screen) {
  store.set({ screen });
}

if (typeof window !== "undefined") {
  // Handy in the browser console, and for wiring the voice agent later.
  (window as unknown as Record<string, unknown>).voicebook = { store, runTool };
}
