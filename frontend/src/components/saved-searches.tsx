'use client';

import { BookmarkPlus, Trash2 } from 'lucide-react';
import Link from '@/components/link';
import { api, useMine } from '@/lib/api';
import { browsePath } from '@/lib/filters';
import { date } from '@/lib/format';
import { toastError } from '@/lib/toast';
import type { SavedSearch } from '@/lib/types';
import { Empty, Rows, Title } from './ui';

export function SavedSearches() {
  const { data, mutate } = useMine<{ data: SavedSearch[] }>('/saved-searches');
  return (
    <>
      <Title>Căutări salvate</Title>
      {!data ? (
        <Rows className="h-18" />
      ) : data.data.length === 0 ? (
        <Empty
          icon={<BookmarkPlus />}
          title="Nu ai căutări salvate"
          action={
            <Link href="/anunturi" className="btn-primary">
              Caută ceva
            </Link>
          }
        >
          Alege filtrele care te interesează și apasă „Anunță-mă când apare ceva”.
        </Empty>
      ) : (
        <ul className="space-y-3">
          {data.data.map(({ id, name, filters, created_at }) => (
            <li key={id} className="card relative flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <Link href={browsePath(filters)} className="block truncate font-semibold after:absolute after:inset-0">
                  {name}
                </Link>
                <p className="text-sm text-muted">din {date(created_at)}</p>
              </div>
              <button
                type="button"
                className="icon-btn relative z-10"
                aria-label={`Șterge căutarea ${name}`}
                onClick={() => void api(`/saved-searches/${id}`, { method: 'DELETE' }).then(() => mutate(), toastError)}
              >
                <Trash2 className="size-5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
