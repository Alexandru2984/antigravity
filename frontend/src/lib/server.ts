import 'server-only';

import { headers } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import { apiQuery, type Browse } from './filters';
import type { Category, Flag, Listing, Page, Profile, ReviewPage, SearchPage } from './types';

const API = `${process.env['API_URL'] || 'http://localhost:4000'}/api/v1`;
export const PAGE_SIZE = 24;

/** `null` means that it does not exist. Anything else that fails throws. */
async function get<T>(path: string, revalidate?: number): Promise<T | null> {
  // There is no API to ask while the site is being built.
  await connection();
  // The gateway limits requests per visitor, so it has to know who is asking.
  const visitor = revalidate ? null : (await headers()).get('x-forwarded-for');
  const response = await fetch(API + path, {
    headers: visitor ? { 'x-forwarded-for': visitor } : {},
    signal: AbortSignal.timeout(8000),
    ...(revalidate ? { next: { revalidate } } : { cache: 'no-store' }),
  });
  if (response.status === 404 || response.status === 400) return null;
  if (!response.ok) throw new Error(`GET ${path}: ${response.status}`);
  return (await response.json()) as T;
}

/** For the parts of a page that it can do without. */
async function optional<T>(request: Promise<T | null>, fallback: T): Promise<T> {
  try {
    return (await request) ?? fallback;
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return fallback;
  }
}

export const getCategories = cache(async (): Promise<Category[]> => {
  const { data } = await optional(get<{ data: Category[] }>('/listings/categories', 60), { data: [] });
  return data;
});

export const getAnnouncement = cache(async (): Promise<string | null> => {
  const { data } = await optional(get<{ data: Flag[] }>('/flags', 60), { data: [] });
  const flag = data.find(({ name }) => name === 'announcement');
  return flag?.enabled ? flag.description : null;
});

export const getListing = cache((id: string) => get<Listing>(`/listings/${id}`));

export async function getSimilar(id: string): Promise<Listing[]> {
  return (await optional(get<{ data: Listing[] }>(`/listings/${id}/similar`), { data: [] })).data;
}

export async function getListings(query: string): Promise<Page<Listing>> {
  const empty = { data: [], total: 0, page: 1, limit: PAGE_SIZE, has_next: false };
  return optional(get<Page<Listing>>(`/listings?${query}`), empty);
}

/** Searches; while search-service is down, listing-service answers without facets. */
export async function search(browse: Browse): Promise<SearchPage> {
  const query = apiQuery(browse, PAGE_SIZE);
  try {
    const found = await get<SearchPage>(`/search?${query}`);
    if (found) return found;
  } catch (error) {
    console.error(error);
  }
  if (query.get('sort') === 'relevance') query.set('sort', 'newest');
  const found = await get<SearchPage>(`/listings?${query}`);
  return found ?? { data: [], total: 0, page: 1, limit: PAGE_SIZE, has_next: false };
}

export const getProfile = cache((id: string) => get<Profile>(`/profiles/${id}`));

export async function getSellerCard(id: string) {
  const [profile, reviews] = await Promise.all([
    optional<Profile | null>(getProfile(id), null),
    optional<ReviewPage | null>(get<ReviewPage>(`/reviews/seller/${id}`), null),
  ]);
  return { profile, reviews };
}

export async function getFollowers(id: string): Promise<number> {
  const { followers } = await optional(get<{ followers: number }>(`/feed/followers/${id}`), { followers: 0 });
  return followers;
}

export async function getMeshNodes() {
  const none = { enabled: false, nodes: [] as { name: string; language: string; description: string }[] };
  return optional(get<typeof none>('/polyglot-mesh/nodes', 60), none);
}
