import type { Condition, Currency, SearchFilters } from './types';

export const SORTS = {
  relevante: { label: 'Cele mai relevante', api: 'relevance' },
  noi: { label: 'Cele mai noi', api: 'newest' },
  'pret-crescator': { label: 'Preț crescător', api: 'price_asc' },
  'pret-descrescator': { label: 'Preț descrescător', api: 'price_desc' },
} as const;
export type Sort = keyof typeof SORTS;

export const CONDITION_SLUGS: Record<string, Condition> = {
  nou: 'new',
  folosit: 'used',
  reconditionat: 'refurbished',
  piese: 'damaged',
};

export interface Near {
  lat: number;
  lng: number;
  km: number;
}

export interface Browse extends SearchFilters {
  sort: Sort;
  page: number;
  near?: Near | null;
}

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim() || null;

function amount(value: string | null): number | null {
  if (!value || !/^\d{1,8}$/.test(value)) return null;
  return Number(value) * 100;
}

function near(value: string | null): Near | null {
  const [lat, lng, km] = (value ?? '').split(',').map(Number);
  if (lat === undefined || lng === undefined || km === undefined) return null;
  const valid = Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && km >= 1 && km <= 500;
  return valid ? { lat, lng, km } : null;
}

/** Reads the address of a browse page: /anunturi/auto/piese?q=bmw&pret_max=500 */
export function parseBrowse(path: string[], params: Params): Browse {
  const q = first(params.q)?.slice(0, 100) ?? null;
  const sort = first(params.sortare);
  const currency = first(params.moneda);
  const min_price = amount(first(params.pret_min));
  const max_price = amount(first(params.pret_max));
  const condition = first(params.stare) ?? '';
  const priced = min_price !== null || max_price !== null;
  return {
    q,
    category: path[0] ?? null,
    subcategory: path[1] ?? null,
    condition: (Object.hasOwn(CONDITION_SLUGS, condition) && CONDITION_SLUGS[condition]) || null,
    // A price only means something together with its currency.
    currency: currency === 'EUR' || currency === 'USD' ? currency : priced ? 'RON' : null,
    min_price,
    max_price,
    county: first(params.judet)?.slice(0, 80) ?? null,
    near: near(first(params.aproape)),
    sort: sort && Object.hasOwn(SORTS, sort) ? (sort as Sort) : q ? 'relevante' : 'noi',
    page: Math.min(Math.max(Number.parseInt(first(params.pagina) ?? '1', 10) || 1, 1), 400),
  };
}

export function browsePath(filters: Partial<Browse>): string {
  const { q, category, subcategory, condition, currency, min_price, max_price, county } = filters;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (county) params.set('judet', county);
  const conditionSlug = Object.entries(CONDITION_SLUGS).find(([, value]) => value === condition)?.[0];
  if (conditionSlug) params.set('stare', conditionSlug);
  if (min_price != null) params.set('pret_min', String(Math.round(min_price / 100)));
  if (max_price != null) params.set('pret_max', String(Math.round(max_price / 100)));
  if (currency && currency !== 'RON') params.set('moneda', currency);
  if (filters.near) {
    const { lat, lng, km } = filters.near;
    params.set('aproape', `${lat},${lng},${km}`);
  }
  if (filters.sort && filters.sort !== (q ? 'relevante' : 'noi')) params.set('sortare', filters.sort);
  if (filters.page && filters.page > 1) params.set('pagina', String(filters.page));
  const query = params.toString();
  const path = ['/anunturi', category, category && subcategory].filter(Boolean).join('/');
  return query ? `${path}?${query}` : path;
}

/** The same filters, as search-service and listing-service expect them. */
export function apiQuery(browse: Browse, limit: number): URLSearchParams {
  const params = new URLSearchParams({
    page: String(browse.page),
    limit: String(limit),
    sort: SORTS[browse.sort].api,
  });
  const { q, category, subcategory, condition, currency, min_price, max_price, county } = browse;
  const values = { q, category, subcategory, condition, currency, min_price, max_price, county };
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  if (browse.near) {
    params.set('lat', String(browse.near.lat));
    params.set('lng', String(browse.near.lng));
    params.set('radius_km', String(browse.near.km));
  }
  return params;
}

export function filtersOnly(browse: Partial<Browse>): SearchFilters {
  const { q, category, subcategory, condition, currency, min_price, max_price, county } = browse;
  return { q, category, subcategory, condition, currency, min_price, max_price, county };
}

export const CURRENCIES: Currency[] = ['RON', 'EUR', 'USD'];
