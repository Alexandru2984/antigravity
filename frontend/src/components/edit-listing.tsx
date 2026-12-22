'use client';

import { SearchX } from 'lucide-react';
import { useMine } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Listing } from '@/lib/types';
import { ListingForm } from './listing-form';
import { Empty, Rows, Title } from './ui';

export function EditListing({ id }: { id: string }) {
  const { user } = useSession();
  // Not refreshed while somebody is typing.
  const { data, error } = useMine<Listing>(`/listings/${id}`, { revalidateOnFocus: false, revalidateIfStale: false });
  return (
    <div className="page-narrow">
      <Title>Modifică anunțul</Title>
      {error || (data && data.seller_id !== user?.id) ? (
        <Empty icon={<SearchX />} title="Nu poți modifica acest anunț" />
      ) : data ? (
        <ListingForm key={data.id} listing={data} />
      ) : (
        <Rows />
      )}
    </div>
  );
}
