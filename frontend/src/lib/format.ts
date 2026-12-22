import type { Condition, Currency, Listing } from './types';

const TIME_ZONE = 'Europe/Bucharest';
const UNITS: Record<Currency, string> = { RON: 'lei', EUR: '€', USD: '$' };

export const CONDITIONS: Record<Condition, string> = {
  new: 'Nou',
  used: 'Folosit',
  refurbished: 'Recondiționat',
  damaged: 'Pentru piese',
};

const whole = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0, useGrouping: 'always' });
const exact = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
});

/** Prices are kept in bani or cents. */
export function money(amount: number, currency: Currency): string {
  const format = amount % 100 === 0 ? whole : exact;
  return `${format.format(amount / 100)} ${UNITS[currency]}`;
}

export function price(amount: number, currency: Currency): string {
  return amount === 0 ? 'Gratuit' : money(amount, currency);
}

export function number(value: number): string {
  return whole.format(value);
}

/** Romanian puts "de" between a number and its noun from 20 up: 5 anunțuri, 25 de anunțuri. */
export function count(value: number, one: string, many: string): string {
  if (value === 1) return `1 ${one}`;
  const rest = value % 100;
  const link = value === 0 || (rest >= 1 && rest <= 19) ? '' : 'de ';
  return `${number(value)} ${link}${many}`;
}

export function date(value: string): string {
  return new Date(value).toLocaleDateString('ro-RO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: TIME_ZONE,
  });
}

export function monthYear(value: string): string {
  return new Date(value).toLocaleDateString('ro-RO', {
    month: 'long',
    year: 'numeric',
    timeZone: TIME_ZONE,
  });
}

export function time(value: string): string {
  return new Date(value).toLocaleTimeString('ro-RO', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  });
}

export function ago(value: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'chiar acum';
  if (minutes < 60) return `acum ${count(minutes, 'minut', 'minute')}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `acum ${count(hours, 'oră', 'ore').replace(/^1 /, 'o ')}`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ieri';
  if (days < 7) return `acum ${count(days, 'zi', 'zile')}`;
  return date(value);
}

/** Lower-cases and strips diacritics: "Mașină" becomes "masina". */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function slugify(text: string): string {
  const slug = fold(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.slice(0, 60).replace(/-+$/, '');
}

export function listingPath({ id, title }: Pick<Listing, 'id' | 'title'>): string {
  const slug = slugify(title);
  return `/anunt/${slug ? `${slug}-` : ''}${id}`;
}

/** The id ends the address, so links keep working when a title changes. */
export function listingIdFrom(slug: string): string | null {
  return /(?:^|-)([0-9a-f]{24})$/.exec(slug)?.[1] ?? null;
}

export function sellerName(name: string | null | undefined): string {
  return name || 'Utilizator PolyMarket';
}

/** "1.250,50" and "1250.5" are the same price. Returns bani, or null. */
export function parsePrice(text: string): number | null {
  const match = /^(\d{1,3}(?:[.,\s]\d{3})+|\d{1,8})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!match?.[1]) return null;
  const whole = Number(match[1].replace(/\D/g, ''));
  return whole * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
