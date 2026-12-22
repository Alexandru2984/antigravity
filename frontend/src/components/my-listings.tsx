'use client';

import { Eye, Heart, PackagePlus, Plus } from 'lucide-react';
import Link from '@/components/link';
import { useState } from 'react';
import { useMine } from '@/lib/api';
import { date, listingPath, number, price } from '@/lib/format';
import type { Listing, Page } from '@/lib/types';
import { OwnerButtons } from './listing-actions';
import { Empty, Rows, Title } from './ui';

interface Stats {
  active: number;
  sold: number;
  expired: number;
  views: number;
  favorites: number;
  pending_offers: number;
}

const TABS = [
  { status: 'active', label: 'Active' },
  { status: 'sold', label: 'Vândute' },
  { status: 'expired', label: 'Expirate' },
] as const;

export function MyListings() {
  const [status, setStatus] = useState<(typeof TABS)[number]['status']>('active');
  const [page, setPage] = useState(1);
  const stats = useMine<Stats>('/listings/mine/stats');
  const { data, mutate } = useMine<Page<Listing>>(`/listings/mine?status=${status}&page=${page}`, { keepPreviousData: true });

  const numbers = stats.data && [
    { label: 'vizualizări', value: stats.data.views, href: undefined },
    { label: 'salvări la favorite', value: stats.data.favorites, href: undefined },
    { label: 'oferte de răspuns', value: stats.data.pending_offers, href: '/cont/oferte?ca=vanzator' },
  ];

  return (
    <>
      <Title
        aside={
          <Link href="/vinde" className="btn-tag btn-small">
            <Plus className="size-4" /> Anunț nou
          </Link>
        }
      >
        Anunțurile mele
      </Title>
      {numbers && (
        <dl className="mb-5 grid grid-cols-3 gap-2 sm:gap-3">
          {numbers.map(({ label, value, href }) => (
            <div key={label} className="card relative flex flex-col-reverse justify-end p-3 sm:p-4">
              <dt className="text-xs text-muted sm:text-sm">{href ? <Link href={href} className="after:absolute after:inset-0">{label}</Link> : label}</dt>
              <dd className="font-display text-2xl font-bold sm:text-3xl">{number(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.status}
            type="button"
            className="chip"
            aria-pressed={status === tab.status}
            onClick={() => {
              setStatus(tab.status);
              setPage(1);
            }}
          >
            {tab.label}
            {stats.data && <span className="text-muted">{stats.data[tab.status]}</span>}
          </button>
        ))}
      </div>
      {!data ? (
        <Rows />
      ) : data.data.length === 0 ? (
        <Empty
          icon={<PackagePlus />}
          title={status === 'active' ? 'Nu ai niciun anunț activ' : 'Nimic aici'}
          action={
            status === 'active' && (
              <Link href="/vinde" className="btn-tag">
                Pune un anunț
              </Link>
            )
          }
        />
      ) : (
        <ul className="space-y-3">
          {data.data.map((listing) => (
            <li key={listing.id} className="card flex flex-wrap gap-4 p-3 sm:p-4">
              <img src={listing.images[0]?.thumbnail ?? '/icon.svg'} alt="" loading="lazy" className="size-24 shrink-0 rounded-xl bg-sunken object-cover" />
              <div className="min-w-0 flex-1 basis-48">
                <h2 className="truncate font-sans text-base font-semibold tracking-normal">
                  {/* Expired listings have no public page. */}
                  {listing.status === 'expired' ? listing.title : <Link href={listingPath(listing)}>{listing.title}</Link>}
                </h2>
                <p className="font-bold">{price(listing.price, listing.currency)}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                  <span className="flex items-center gap-1">
                    <Eye className="size-4" aria-label="Vizualizări" /> {number(listing.views)}
                  </span>
                  <span className="flex items-center gap-1">
                    <Heart className="size-4" aria-label="Salvări" /> {number(listing.favorites_count)}
                  </span>
                  {listing.status !== 'sold' && (
                    <span>
                      {listing.status === 'expired' ? 'a expirat pe' : 'activ până pe'} {date(listing.expires_at)}
                    </span>
                  )}
                </p>
              </div>
              <div className="w-full">
                <OwnerButtons
                  listing={listing}
                  changed={() => {
                    void mutate();
                    void stats.mutate();
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} hasNext={data?.has_next ?? false} onChange={setPage} />
    </>
  );
}

export function Pager({ page, hasNext, onChange }: { page: number; hasNext: boolean; onChange: (page: number) => void }) {
  if (page === 1 && !hasNext) return null;
  return (
    <div className="mt-6 flex justify-center gap-2">
      <button type="button" className="btn-quiet btn-small" disabled={page === 1} onClick={() => onChange(page - 1)}>
        Înapoi
      </button>
      <button type="button" className="btn-quiet btn-small" disabled={!hasNext} onClick={() => onChange(page + 1)}>
        Mai departe
      </button>
    </div>
  );
}
