'use client';

import { LocateFixed, SlidersHorizontal, X } from 'lucide-react';
import Link from '@/components/link';
import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { COUNTIES } from '@/lib/counties';
import { browsePath, CURRENCIES, SORTS, type Browse, type Sort } from '@/lib/filters';
import { CONDITIONS, money, number } from '@/lib/format';
import { toast } from '@/lib/toast';
import type { Condition, Currency, SearchPage } from '@/lib/types';
import { useCatalog } from './catalog';
import { Sheet } from './sheet';
import { cx } from './ui';

type Facets = SearchPage['facets'];

interface PanelProps {
  browse: Browse;
  facets?: Facets;
  onApplied?: () => void;
}

const NEAR_KM = 25;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-line py-4 first:border-0 first:pt-0">
      <legend className="float-left mb-2 w-full text-sm font-bold">{title}</legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

export function FilterPanel({ browse, facets, onApplied }: PanelProps) {
  const categories = useCatalog();
  const router = useRouter();
  const id = useId();
  const category = categories.find(({ slug }) => slug === browse.category);
  const counts = (name: 'subcategory' | 'county' | 'condition') =>
    new Map(facets?.[name]?.map(({ value, count }) => [value, count]));
  const subcategoryCounts = counts('subcategory');
  const conditionCounts = counts('condition');

  function go(change: Partial<Browse>) {
    router.push(browsePath({ ...browse, page: 1, ...change }), { scroll: false });
    onApplied?.();
  }

  function applyPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = (name: string) => {
      const digits = String(form.get(name) ?? '').replace(/\D/g, '').slice(0, 8);
      return digits ? Number(digits) * 100 : null;
    };
    let [min_price, max_price] = [amount('min'), amount('max')];
    if (min_price !== null && max_price !== null && min_price > max_price) {
      [min_price, max_price] = [max_price, min_price];
    }
    const priced = min_price !== null || max_price !== null;
    go({ min_price, max_price, currency: priced ? (form.get('currency') as Currency) : null });
  }

  function searchNearby() {
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        // About one kilometre: enough for this, and nobody's exact address.
        const coarse = (value: number) => Math.round(value * 100) / 100;
        go({ near: { lat: coarse(coords.latitude), lng: coarse(coords.longitude), km: NEAR_KM }, county: null });
      },
      () => toast('Nu am primit locația. Verifică permisiunile din browser.', 'error'),
      { timeout: 10_000, maximumAge: 600_000 },
    );
  }

  const option = (selected: boolean) =>
    cx(
      'flex min-h-10 items-center justify-between gap-2 rounded-lg px-2.5 text-sm hover:bg-sunken',
      selected && 'bg-brand-soft font-semibold text-brand-strong',
    );

  return (
    <div>
      <Group title="Categorie">
        <ul>
          {category ? (
            <>
              <li>
                <Link href={browsePath({ ...browse, category: null, subcategory: null, page: 1 })} onClick={onApplied} className="link inline-flex min-h-10 items-center text-sm">
                  Toate categoriile
                </Link>
              </li>
              <li>
                <Link
                  href={browsePath({ ...browse, subcategory: null, page: 1 })}
                  onClick={onApplied}
                  aria-current={!browse.subcategory ? 'true' : undefined}
                  className={option(!browse.subcategory)}
                >
                  {category.name}
                </Link>
              </li>
              {category.subcategories.map(({ slug, name }) => (
                <li key={slug} className="pl-3">
                  <Link
                    href={browsePath({ ...browse, subcategory: slug, page: 1 })}
                    onClick={onApplied}
                    aria-current={browse.subcategory === slug ? 'true' : undefined}
                    className={option(browse.subcategory === slug)}
                  >
                    {name}
                    {subcategoryCounts.has(slug) && (
                      <span className="text-xs text-muted">{number(subcategoryCounts.get(slug) ?? 0)}</span>
                    )}
                  </Link>
                </li>
              ))}
            </>
          ) : (
            categories.map(({ slug, name }) => (
              <li key={slug}>
                <Link href={browsePath({ ...browse, category: slug, page: 1 })} onClick={onApplied} className={option(false)}>
                  {name}
                </Link>
              </li>
            ))
          )}
        </ul>
      </Group>

      <Group title="Preț">
        <form onSubmit={applyPrice} key={`${browse.min_price}-${browse.max_price}-${browse.currency}`} className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <input name="min" inputMode="numeric" className="input" placeholder="De la" aria-label="Preț minim" defaultValue={browse.min_price != null ? browse.min_price / 100 : ''} />
            <input name="max" inputMode="numeric" className="input" placeholder="Până la" aria-label="Preț maxim" defaultValue={browse.max_price != null ? browse.max_price / 100 : ''} />
          </div>
          <div className="flex gap-2">
            <select name="currency" className="input" aria-label="Moneda" defaultValue={browse.currency ?? 'RON'}>
              {CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {currency === 'RON' ? 'lei' : currency === 'EUR' ? 'euro' : 'dolari'}
                </option>
              ))}
            </select>
            <button className="btn-quiet px-4">Aplică</button>
          </div>
        </form>
      </Group>

      <Group title="Unde">
        <label htmlFor={`${id}-county`} className="sr-only">
          Județ
        </label>
        <select id={`${id}-county`} className="input" value={browse.county ?? ''} onChange={(event) => go({ county: event.target.value || null, near: null })}>
          <option value="">Toată țara</option>
          {COUNTIES.map((county) => (
            <option key={county}>{county}</option>
          ))}
        </select>
        <button type="button" onClick={searchNearby} className="link mt-1 inline-flex min-h-10 items-center gap-2 text-sm">
          <LocateFixed className="size-4" /> Aproape de mine
        </button>
      </Group>

      <Group title="Stare">
        <div className="flex flex-wrap gap-2">
          {(Object.keys(CONDITIONS) as Condition[]).map((condition) => (
            <button
              key={condition}
              type="button"
              className="chip"
              aria-pressed={browse.condition === condition}
              onClick={() => go({ condition: browse.condition === condition ? null : condition })}
            >
              {CONDITIONS[condition]}
              {conditionCounts.has(condition) && <span className="text-xs text-muted">{conditionCounts.get(condition)}</span>}
            </button>
          ))}
        </div>
      </Group>
    </div>
  );
}

/** Everything that narrows the results, each with a way to take it off. */
function activeFilters(browse: Browse): { label: string; without: Partial<Browse> }[] {
  const { q, county, condition, min_price: min, max_price: max, near } = browse;
  const currency = browse.currency ?? 'RON';
  const active: { label: string; without: Partial<Browse> }[] = [];
  if (q) active.push({ label: `„${q}”`, without: { q: null, sort: undefined } });
  if (county) active.push({ label: county, without: { county: null } });
  if (near) active.push({ label: `la cel mult ${near.km} km`, without: { near: null } });
  if (condition) active.push({ label: CONDITIONS[condition], without: { condition: null } });
  if (min != null || max != null) {
    const label =
      min == null ? `până la ${money(max ?? 0, currency)}` : max == null ? `de la ${money(min, currency)}` : `${money(min, currency)} – ${money(max, currency)}`;
    active.push({ label, without: { min_price: null, max_price: null, currency: null } });
  }
  return active;
}

export function ActiveFilters({ browse }: { browse: Browse }) {
  const active = activeFilters(browse);
  if (active.length === 0) return null;
  return (
    <ul aria-label="Filtre active" className="mb-4 flex flex-wrap gap-2">
      {active.map(({ label, without }) => (
        <li key={label}>
          <Link href={browsePath({ ...browse, page: 1, ...without })} className="chip" aria-label={`Scoate filtrul ${label}`}>
            {label} <X aria-hidden className="size-4 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function FilterSheet({ browse, facets }: PanelProps) {
  const [open, setOpen] = useState(false);
  const active = activeFilters(browse).length;
  return (
    <div className="lg:hidden">
      <button type="button" className="btn-quiet px-4" onClick={() => setOpen(true)}>
        <SlidersHorizontal className="size-4" /> Filtre
        {active > 0 && <span className="rounded-full bg-tag px-1.5 text-xs font-bold text-on-tag">{active}</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Filtre">
        <FilterPanel browse={browse} facets={facets} onApplied={() => setOpen(false)} />
      </Sheet>
    </div>
  );
}

export function SortMenu({ browse }: { browse: Browse }) {
  const router = useRouter();
  return (
    <label className="ml-auto flex items-center gap-2 text-sm">
      <span className="sr-only sm:not-sr-only sm:text-muted">Ordonează</span>
      <select
        className="input min-w-0 text-sm font-semibold"
        value={browse.sort}
        onChange={(event) => router.push(browsePath({ ...browse, page: 1, sort: event.target.value as Sort }), { scroll: false })}
      >
        {(Object.keys(SORTS) as Sort[])
          .filter((sort) => browse.q || sort !== 'relevante')
          .map((sort) => (
            <option key={sort} value={sort}>
              {SORTS[sort].label}
            </option>
          ))}
      </select>
    </label>
  );
}
