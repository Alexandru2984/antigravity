'use client';

import { useEffect } from 'react';
import { api } from '@/lib/api';
import { remember } from '@/lib/local';
import { useSession } from '@/lib/session';

const counted = new Set<string>();

/** Counts the visit, keeps the history on this device and teaches the recommendations. */
export function Viewed({ id }: { id: string }) {
  const { status } = useSession();
  useEffect(() => remember(id), [id]);
  useEffect(() => {
    // Only when it is known who this is, because sellers do not count.
    if (status === 'loading') return;
    if (!counted.has(id)) {
      counted.add(id);
      api(`/listings/${id}/view`, { method: 'POST' }).catch(() => undefined);
    }
    if (status !== 'user') return;
    api('/recommendations/views', { json: { listing_id: id } }).catch(() => undefined);
  }, [id, status]);
  return null;
}
