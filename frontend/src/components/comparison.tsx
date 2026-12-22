'use client';

import { Scale, X } from 'lucide-react';
import Link from '@/components/link';
import { describeAttributes } from '@/lib/attributes';
import { CONDITIONS, listingPath } from '@/lib/format';
import { toggleCompared, useCompared } from '@/lib/local';
import { useListings } from './for-you';
import { Empty, PriceTag, Rows, Title } from './ui';

export function Comparison() {
  const ids = useCompared();
  const { listings, isLoading } = useListings(ids);

  if (ids.length === 0 || (!isLoading && listings.length === 0)) {
    return (
      <div className="page">
        <Empty
          icon={<Scale />}
          title="Nimic de comparat încă"
          action={
            <Link href="/anunturi" className="btn-primary">
              Alege anunțuri
            </Link>
          }
        >
          Apasă „Compară” pe pagina unui anunț. Poți pune până la patru unul lângă altul.
        </Empty>
      </div>
    );
  }
  if (listings.length === 0) return <div className="page"><Rows /></div>;

  const details = listings.map((listing) => new Map(describeAttributes(listing.attributes)));
  const labels = [...new Set(details.flatMap((entries) => [...entries.keys()]))];
  const rows: [string, (string | undefined)[]][] = [
    ['Stare', listings.map(({ condition }) => condition ? CONDITIONS[condition] : undefined)],
    ['Negociabil', listings.map(({ negotiable }) => (negotiable ? 'da' : 'nu'))],
    ['Localitate', listings.map(({ location }) => `${location.city}, ${location.county}`)],
    ...labels.map((label): [string, (string | undefined)[]] => [label, details.map((entries) => entries.get(label))]),
  ];
  return (
    <div className="page">
      <Title>Compară</Title>
      <div className="card overflow-x-auto">
        <table className="w-full border-collapse text-left text-[0.95rem]">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-surface p-3">
                <span className="sr-only">Caracteristică</span>
              </th>
              {listings.map((listing) => (
                <th key={listing.id} scope="col" className="min-w-44 p-3 align-top font-normal">
                  <div className="relative">
                    <img src={listing.images[0]?.thumbnail ?? '/icon.svg'} alt="" className="aspect-[4/3] w-full rounded-xl bg-sunken object-cover" />
                    <button type="button" onClick={() => toggleCompared(listing.id)} aria-label={`Scoate ${listing.title}`} className="absolute top-1 right-1 inline-flex size-9 items-center justify-center rounded-full bg-surface/90">
                      <X className="size-4" />
                    </button>
                  </div>
                  <PriceTag amount={listing.price} currency={listing.currency} className="mt-2 text-lg" />
                  <Link href={listingPath(listing)} className="mt-1 block font-semibold hover:text-brand">
                    {listing.title}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, values]) => (
              <tr key={label} className="border-t border-line">
                <th scope="row" className="sticky left-0 z-10 bg-surface p-3 text-sm font-medium text-muted">
                  {label}
                </th>
                {values.map((value, index) => (
                  <td key={listings[index]?.id} className="p-3">
                    {value ?? '–'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
