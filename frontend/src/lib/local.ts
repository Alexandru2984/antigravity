'use client';

import { useSyncExternalStore } from 'react';

const CHANGED = 'pm-local';
const EMPTY: string[] = [];
const parsed = new Map<string, { raw: string | null; list: string[] }>();

function read(key: string): string[] {
  const raw = localStorage.getItem(key);
  const known = parsed.get(key);
  if (known?.raw === raw) return known.list;
  let list = EMPTY;
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    if (Array.isArray(value)) list = value.filter((item) => typeof item === 'string');
  } catch {
    // Written by something else: start over.
  }
  parsed.set(key, { raw, list });
  return list;
}

function write(key: string, list: string[]) {
  localStorage.setItem(key, JSON.stringify(list));
  window.dispatchEvent(new Event(CHANGED));
}

/** Short lists of ids that stay on this device and need no account. */
function useList(key: string): string[] {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener(CHANGED, listener);
      window.addEventListener('storage', listener);
      return () => {
        window.removeEventListener(CHANGED, listener);
        window.removeEventListener('storage', listener);
      };
    },
    () => read(key),
    () => EMPTY,
  );
}

const RECENT = 'pm_recent';
const COMPARE = 'pm_compare';
export const MAX_COMPARED = 4;

export const useRecent = () => useList(RECENT);
export const useCompared = () => useList(COMPARE);

export function remember(id: string) {
  write(RECENT, [id, ...read(RECENT).filter((other) => other !== id)].slice(0, 12));
}

export const forgetRecent = () => write(RECENT, []);

/** Adds or removes a listing. Returns false when there is no room. */
export function toggleCompared(id: string): boolean {
  const list = read(COMPARE);
  if (list.includes(id)) write(COMPARE, list.filter((other) => other !== id));
  else if (list.length >= MAX_COMPARED) return false;
  else write(COMPARE, [...list, id]);
  return true;
}
