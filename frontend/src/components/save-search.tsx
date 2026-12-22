'use client';

import { BellPlus, BellRing } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useMine } from '@/lib/api';
import { filtersOnly, type Browse } from '@/lib/filters';
import { useSession } from '@/lib/session';
import { toast, toastError } from '@/lib/toast';
import type { SavedSearch, SearchFilters } from '@/lib/types';

const fingerprint = (filters: SearchFilters) =>
  JSON.stringify(Object.entries(filters).filter(([, value]) => value != null).sort());

export function SaveSearch({ browse, name }: { browse: Browse; name: string }) {
  const { user } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const { data, mutate } = useMine<{ data: SavedSearch[] }>('/saved-searches');
  const filters = filtersOnly(browse);
  const mine = fingerprint(filters);
  const saved = data?.data.some((search) => fingerprint(search.filters) === mine);
  // Being told about every single listing helps nobody.
  if (mine === '[]') return null;

  async function save() {
    if (!user) {
      router.push(`/autentificare?spre=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    setBusy(true);
    try {
      await api('/saved-searches', { json: { name: name.slice(0, 80), filters } });
      await mutate();
      toast('Căutare salvată. Te anunțăm când apare un anunț potrivit.');
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className="btn-quiet btn-small" disabled={busy || saved} onClick={() => void save()}>
      {saved ? <BellRing className="size-4" /> : <BellPlus className="size-4" />}
      {saved ? 'Căutare salvată' : 'Anunță-mă când apare ceva'}
    </button>
  );
}
