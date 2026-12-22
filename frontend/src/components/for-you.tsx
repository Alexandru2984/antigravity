'use client';

import { useApi, useMine } from '@/lib/api';
import { forgetRecent, useRecent } from '@/lib/local';
import type { Listing } from '@/lib/types';
import { ListingGrid } from './listing-card';

/** Only shows up once there is something to recommend. */
export function ForYou() {
  const { data } = useMine<{ data: Listing[] }>('/recommendations?limit=8');
  if (!data?.data.length) return null;
  return (
    <section className="mt-10">
      <h2 className="mb-4 text-xl sm:text-2xl">Alese pentru tine</h2>
      <ListingGrid listings={data.data} />
    </section>
  );
}

/** The listings with these ids that are still for sale, in the given order. */
export function useListings(ids: string[]) {
  const { data, isLoading } = useApi<{ data: Listing[] }>(
    ids.length ? `/listings?limit=${ids.length}&ids=${ids.join(',')}` : null,
    { keepPreviousData: true },
  );
  const listings = ids.flatMap((id) => data?.data.find((listing) => listing.id === id) ?? []);
  return { listings, isLoading };
}

export function RecentlyViewed({ except }: { except?: string }) {
  const ids = useRecent().filter((id) => id !== except).slice(0, 8);
  const { listings } = useListings(ids);
  if (listings.length === 0) return null;
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-end justify-between gap-4">
        <h2 className="text-xl sm:text-2xl">Văzute recent</h2>
        <button type="button" className="link min-h-11 text-sm" onClick={forgetRecent}>
          Șterge istoricul
        </button>
      </div>
      <ListingGrid listings={listings} />
    </section>
  );
}
