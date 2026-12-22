'use client';

import { useState } from 'react';
import { useMine } from '@/lib/api';
import { money, number } from '@/lib/format';
import type { Currency } from '@/lib/types';
import { useCatalog } from '../catalog';
import { cx, Rows, Title } from '../ui';
import { Columns } from './columns';

const EVENTS = {
  listings_created: 'Anunțuri publicate',
  listings_sold: 'Anunțuri vândute',
  users_registered: 'Conturi noi',
  payments_completed: 'Plăți încasate',
  reviews_created: 'Recenzii',
};
type EventName = keyof typeof EVENTS;
const NAMES = Object.keys(EVENTS) as EventName[];

interface Overview {
  events: Record<EventName, { current: number; previous: number }>;
}
type Day = Record<EventName, number> & { day: string; revenue: Partial<Record<Currency, number>> };
interface Category {
  category: string;
  created: number;
  sold: number;
}

export function Statistics() {
  const [days, setDays] = useState(30);
  const [event, setEvent] = useState<EventName>('listings_created');
  const keep = { keepPreviousData: true };
  const overview = useMine<Overview>(`/analytics/overview?days=${days}`, keep);
  const daily = useMine<{ data: Day[] }>(`/analytics/daily?days=${days}`, keep);
  const categories = useMine<{ data: Category[] }>(`/analytics/categories?days=${days}`, keep);
  const names = new Map(useCatalog().map(({ slug, name }) => [slug, name]));

  const revenue = new Map<string, number>();
  for (const day of daily.data?.data ?? []) {
    for (const [currency, amount] of Object.entries(day.revenue)) revenue.set(currency, (revenue.get(currency) ?? 0) + amount);
  }
  const most = Math.max(1, ...(categories.data?.data.map(({ created }) => created) ?? []));
  const waiting = overview.isLoading || daily.isLoading;

  return (
    <>
      <Title
        aside={
          <div className="flex gap-2" role="group" aria-label="Perioada">
            {[7, 30, 90].map((option) => (
              <button key={option} type="button" className="chip" aria-pressed={days === option} onClick={() => setDays(option)}>
                {option} zile
              </button>
            ))}
          </div>
        }
      >
        Statistici
      </Title>
      {!overview.data || !daily.data ? (
        overview.error || daily.error ? <p className="text-muted">Statisticile nu sunt disponibile acum.</p> : <Rows />
      ) : (
        <div className={cx('space-y-5 transition-opacity', waiting && 'opacity-60')}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {NAMES.map((name) => {
              const { current, previous } = overview.data!.events[name];
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={event === name}
                  onClick={() => setEvent(name)}
                  className="card flex flex-col p-4 text-left hover:border-brand aria-pressed:border-brand aria-pressed:bg-brand-soft"
                >
                  <span className="block text-sm text-muted">{EVENTS[name]}</span>
                  <span className="block text-3xl font-semibold">{number(current)}</span>
                  <span className="block text-sm text-muted">{change(current, previous)}</span>
                </button>
              );
            })}
            <div className="card p-4">
              <p className="text-sm text-muted">Încasări</p>
              {revenue.size === 0 && <p className="text-3xl font-semibold">0</p>}
              {[...revenue].map(([currency, amount]) => (
                <p key={currency} className="text-xl font-semibold">
                  {money(amount, currency as Currency)}
                </p>
              ))}
            </div>
          </div>
          <Columns title={`${EVENTS[event]} pe zile`} data={daily.data.data.map((day) => ({ day: day.day, value: day[event] }))} />
          <section className="card p-4 sm:p-5">
            <h2 className="mb-3 text-lg">Pe categorii</h2>
            {categories.data?.data.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-muted">
                  <tr>
                    <th className="py-2 font-medium">Categorie</th>
                    <th className="w-2/5 py-2 font-medium" colSpan={2}>Publicate</th>
                    <th className="py-2 text-right font-medium">Vândute</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.data.data.map(({ category, created, sold }) => (
                    <tr key={category} className="border-t border-line">
                      <th scope="row" className="py-2 pr-3 font-medium">{names.get(category) ?? category}</th>
                      <td className="w-1/3 py-2">
                        <span className="block h-3 rounded-r-sm bg-chart" style={{ width: `${(created / most) * 100}%` }} />
                      </td>
                      <td className="py-2 pl-2 tabular-nums">{number(created)}</td>
                      <td className="py-2 text-right tabular-nums">{number(sold)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-muted">Nimic în perioada aleasă.</p>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function change(current: number, previous: number): string {
  if (previous === 0) return current === 0 ? 'nimic nici înainte' : 'nimic în perioada dinainte';
  const percent = Math.round(((current - previous) / previous) * 100);
  return `${percent > 0 ? '+' : ''}${number(percent)}% față de perioada dinainte`;
}
