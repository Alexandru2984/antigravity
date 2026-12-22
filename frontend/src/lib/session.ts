'use client';

import { useSyncExternalStore } from 'react';
import { readError } from './errors';
import type { User } from './types';

/**
 * The access token lives only in memory and lasts 15 minutes. The refresh token
 * is an HttpOnly cookie that scripts cannot read.
 */
export type Session =
  | { status: 'loading' | 'guest'; user: null; /** On purpose, not because it ran out. */ left?: boolean }
  | { status: 'user'; user: User; left?: undefined };

interface Tokens {
  access_token: string;
  expires_in: number;
  user: User;
}

const AUTH = '/api/v1/auth';
/** Says only that a session may exist, so that guests skip a useless request. */
const HINT = 'pm_session';
const LOADING: Session = { status: 'loading', user: null };
const GUEST: Session = { status: 'guest', user: null };

let session: Session = LOADING;
let token: { value: string; expiresAt: number } | null = null;
let refreshing: Promise<boolean> | null = null;
let otherTabs: BroadcastChannel | undefined;
const listeners = new Set<() => void>();

function update(next: Session) {
  session = next;
  listeners.forEach((listener) => listener());
}

function signedIn({ access_token, expires_in, user }: Tokens) {
  token = { value: access_token, expiresAt: Date.now() + expires_in * 1000 };
  localStorage.setItem(HINT, '1');
  update({ status: 'user', user });
}

function signedOut(left = false) {
  token = null;
  localStorage.removeItem(HINT);
  update({ status: 'guest', user: null, left });
}

async function requestRefresh(): Promise<boolean> {
  const response = await fetch(`${AUTH}/refresh`, { method: 'POST' });
  if (response.ok) {
    signedIn((await response.json()) as Tokens);
    return true;
  }
  if (response.status === 401) signedOut();
  return false;
}

/** Tabs share the cookie, which works once, so they take turns. */
async function refreshInTurn(): Promise<boolean> {
  try {
    return await (navigator.locks ? navigator.locks.request('pm-refresh', requestRefresh) : requestRefresh());
  } catch {
    return false;
  } finally {
    refreshing = null;
  }
}

function refresh(): Promise<boolean> {
  refreshing ??= refreshInTurn();
  return refreshing;
}

export function startSession() {
  if (session !== LOADING) return;
  otherTabs = new BroadcastChannel('pm-session');
  otherTabs.onmessage = ({ data }) => {
    if (data === 'out') signedOut(true);
    else if (session.status !== 'user') void refresh();
  };
  if (!localStorage.getItem(HINT)) {
    update(GUEST);
    return;
  }
  void refresh().then((ok) => {
    if (!ok && session === LOADING) update(GUEST);
  });
}

/** A token that is good for at least half a minute, or null for guests. */
export async function accessToken(renew = false): Promise<string | null> {
  // Effects of a page run before those of the layout, which starts the session.
  startSession();
  if (session.status === 'guest') return null;
  if (renew || !token || token.expiresAt - Date.now() < 30_000) await refresh();
  return token?.value ?? null;
}

async function enter(path: 'login' | 'register', email: string, password: string) {
  const response = await fetch(`${AUTH}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) throw await readError(response);
  signedIn((await response.json()) as Tokens);
  otherTabs?.postMessage('in');
}

export const login = (email: string, password: string) => enter('login', email, password);
export const register = (email: string, password: string) => enter('register', email, password);

export async function logout() {
  await fetch(`${AUTH}/logout`, { method: 'POST' }).catch(() => undefined);
  forgetSession();
}

/** After the account itself is gone, or its sessions were ended. */
export function forgetSession() {
  signedOut(true);
  otherTabs?.postMessage('out');
}

export function useSession(): Session {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => session,
    () => LOADING,
  );
}

export const isAdmin = (user: User | null) => user?.roles.includes('admin') ?? false;
