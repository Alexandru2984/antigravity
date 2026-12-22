'use client';

import { useSyncExternalStore } from 'react';
import { errorText } from './errors';

export interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

const NONE: Toast[] = [];
let toasts = NONE;
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: Toast[]) {
  toasts = next;
  listeners.forEach((listener) => listener());
}

export function toast(text: string, tone: Toast['tone'] = 'ok') {
  const id = nextId++;
  set([...toasts.slice(-2), { id, text, tone }]);
  setTimeout(() => dismiss(id), 6000);
}

export const toastError = (error: unknown) => toast(errorText(error), 'error');

export function dismiss(id: number) {
  set(toasts.filter((item) => item.id !== id));
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => toasts,
    () => NONE,
  );
}
