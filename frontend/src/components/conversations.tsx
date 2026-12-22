'use client';

import { MessageCircle } from 'lucide-react';
import Link from '@/components/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useMine } from '@/lib/api';
import { sellerName } from '@/lib/format';
import type { Conversation, Page } from '@/lib/types';
import { Pager } from './my-listings';
import { useProfiles } from './reviews';
import { Ago, cx, Empty, Rows } from './ui';

export function Conversations() {
  const [page, setPage] = useState(1);
  const path = usePathname();
  const { data } = useMine<Page<Conversation>>(`/conversations?page=${page}`, { keepPreviousData: true, refreshInterval: 60_000 });
  const people = useProfiles(data?.data.map(({ other_user_id }) => other_user_id) ?? []);

  if (!data) return <Rows className="h-20" />;
  if (data.data.length === 0) {
    return (
      <Empty
        icon={<MessageCircle />}
        title="Nicio conversație"
        action={
          <Link href="/anunturi" className="btn-primary">
            Răsfoiește anunțuri
          </Link>
        }
      >
        Scrie-i unui vânzător de pe pagina anunțului lui.
      </Empty>
    );
  }
  return (
    <>
      <ul className="divide-y divide-line">
        {data.data.map(({ id, listing, other_user_id, last_message, unread }) => (
          <li key={id}>
            <Link
              href={`/mesaje/${id}`}
              aria-current={path === `/mesaje/${id}` ? 'page' : undefined}
              className="flex items-center gap-3 rounded-xl p-3 hover:bg-sunken aria-[current]:bg-brand-soft"
            >
              <img src={listing.image ?? '/icon.svg'} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl bg-sunken object-cover" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-semibold">{sellerName(people.get(other_user_id)?.display_name)}</span>
                  {last_message && (
                    <span className="shrink-0 text-xs text-muted">
                      <Ago value={last_message.created_at} />
                    </span>
                  )}
                </span>
                <span className="block truncate text-sm text-muted">{listing.title}</span>
                <span className="flex items-center gap-2">
                  <span className={cx('min-w-0 flex-1 truncate text-sm', unread > 0 && 'font-bold')}>{last_message?.body}</span>
                  {unread > 0 && (
                    <span className="min-w-5 rounded-full bg-tag px-1.5 text-center text-xs leading-5 font-bold text-on-tag">
                      <span className="sr-only">Necitite: </span>
                      {unread}
                    </span>
                  )}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={page} hasNext={data.has_next} onChange={setPage} />
    </>
  );
}
