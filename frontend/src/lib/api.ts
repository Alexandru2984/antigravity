'use client';

import useSWR, { type SWRConfiguration } from 'swr';
import { ApiError, readError } from './errors';
import { accessToken, useSession } from './session';

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  json?: unknown;
  form?: FormData;
}

export async function api<T = void>(path: string, options: Options = {}): Promise<T> {
  const { json, form } = options;
  const send = (token: string | null) =>
    fetch(`/api/v1${path}`, {
      method: options.method ?? (json !== undefined || form ? 'POST' : 'GET'),
      headers: {
        ...(token && { authorization: `Bearer ${token}` }),
        ...(json !== undefined && { 'content-type': 'application/json' }),
      },
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
    }).catch(() => {
      throw new ApiError(0, 'offline', 'network error');
    });

  const token = await accessToken();
  let response = await send(token);
  if (response.status === 401 && token) response = await send(await accessToken(true));
  if (!response.ok) throw await readError(response);
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Loads something that everybody may see. */
export function useApi<T>(path: string | null, config?: SWRConfiguration<T>) {
  return useSWR<T>(path, (key: string) => api<T>(key), config);
}

/** Loads something of the signed-in person; does nothing for guests. */
export function useMine<T>(path: string | null, config?: SWRConfiguration<T>) {
  const { user } = useSession();
  return useSWR<T>(user && path ? [path, user.id] : null, ([key]: [string, string]) => api<T>(key), config);
}
