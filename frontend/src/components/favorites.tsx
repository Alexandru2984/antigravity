'use client';

import { Heart, UsersRound } from 'lucide-react';
import Link from '@/components/link';
import { useState } from 'react';
import { useMine } from '@/lib/api';
import { sellerName } from '@/lib/format';
import type { Listing, Page } from '@/lib/types';
import { useFollowing } from './follow-button';
import { ListingGrid } from './listing-card';
import { Pager } from './my-listings';
import { useProfiles } from './reviews';
import { Avatar, Empty, Rows, Title } from './ui';

const browse = (
  <Link href="/anunturi" className="btn-primary">
    Răsfoiește anunțuri
  </Link>
);

export function Favorites() {
  const [page, setPage] = useState(1);
  const { data } = useMine<Page<Listing>>(`/listings/favorites?page=${page}`, { keepPreviousData: true });
  return (
    <div className="page">
      <Title>Favorite</Title>
      {!data ? (
        <Rows />
      ) : data.data.length === 0 ? (
        <Empty icon={<Heart />} title="Nu ai nimic salvat" action={browse}>
          Apasă pe inimă ca să păstrezi un anunț. Te anunțăm dacă se ieftinește.
        </Empty>
      ) : (
        <ListingGrid listings={data.data} />
      )}
      <Pager page={page} hasNext={data?.has_next ?? false} onChange={setPage} />
    </div>
  );
}

export function Feed() {
  const [page, setPage] = useState(1);
  const { data } = useMine<Page<Listing>>(`/feed?page=${page}&limit=24`, { keepPreviousData: true });
  const following = useFollowing().data?.data ?? [];
  const people = useProfiles(following);
  return (
    <div className="page">
      <Title>Vânzători urmăriți</Title>
      {following.length > 0 && (
        <ul className="no-scrollbar -mx-4 mb-6 flex gap-4 overflow-x-auto px-4">
          {following.map((id) => {
            const name = sellerName(people.get(id)?.display_name);
            return (
              <li key={id} className="w-20 shrink-0 text-center">
                <Link href={`/vanzator/${id}`} className="flex flex-col items-center gap-1.5 text-sm">
                  <Avatar src={people.get(id)?.avatar_url} name={name} className="size-16 text-xl" />
                  <span className="w-full truncate">{name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {!data ? (
        <Rows />
      ) : data.data.length === 0 ? (
        <Empty icon={<UsersRound />} title={following.length ? 'Nimic nou de la ei' : 'Nu urmărești pe nimeni'} action={browse}>
          Urmărește un vânzător din pagina lui și vezi aici ce publică.
        </Empty>
      ) : (
        <ListingGrid listings={data.data} />
      )}
      <Pager page={page} hasNext={data?.has_next ?? false} onChange={setPage} />
    </div>
  );
}
