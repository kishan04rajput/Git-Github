"use client";

import { useMemo, useSyncExternalStore } from "react";

const STORAGE_KEY = "gitTimeline.completed-chapters";
const listeners = new Set<() => void>();
/** Used when the browser blocks localStorage, for example in private windows. */
let fallbackValue = "[]";

function readStoredValue(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? fallbackValue;
  } catch {
    return fallbackValue;
  }
}

function parseSlugs(storedValue: string): string[] {
  try {
    const slugs: unknown = JSON.parse(storedValue);
    return Array.isArray(slugs) ? slugs.filter((slug) => typeof slug === "string") : [];
  } catch {
    return [];
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function markChapterCompleted(slug: string): void {
  const slugs = parseSlugs(readStoredValue());
  if (slugs.includes(slug)) return;
  fallbackValue = JSON.stringify([...slugs, slug]);
  try {
    localStorage.setItem(STORAGE_KEY, fallbackValue);
  } catch {
    // The in-memory value above still works until the page is closed.
  }
  listeners.forEach((listener) => listener());
}

export function useCompletedChapters(): string[] {
  const storedValue = useSyncExternalStore(subscribe, readStoredValue, () => "[]");
  return useMemo(() => parseSlugs(storedValue), [storedValue]);
}
