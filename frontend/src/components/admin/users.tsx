'use client';

import { BadgeCheck, Search } from 'lucide-react';
import Link from '@/components/link';
import { useState } from 'react';
import { api, useMine } from '@/lib/api';
import { count, date } from '@/lib/format';
import { useSession } from '@/lib/session';
import { toastError } from '@/lib/toast';
import { Pager } from '../my-listings';
import { useProfiles } from '../reviews';
import { Rows, Title } from '../ui';

interface Account {
  id: string;
  email: string;
  roles: string[];
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export function Users() {
  const { user: me } = useSession();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const { data, mutate } = useMine<{ data: Account[]; total: number; limit: number }>(
    `/auth/admin/users?q=${encodeURIComponent(query)}&page=${page}`,
    { keepPreviousData: true },
  );
  const profiles = useProfiles(data?.data.map(({ id }) => id) ?? []);

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
    } catch (error) {
      toastError(error);
    }
  }

  function setStatus({ id, email, is_active }: Account) {
    if (is_active && !window.confirm(`Suspenzi contul ${email}?`)) return;
    void run(async () => {
      await api(`/auth/admin/users/${id}/status`, { method: 'PUT', json: { is_active: !is_active } });
      await mutate();
    });
  }

  function setVerification(id: string, value: boolean) {
    void run(async () => {
      await api(`/profiles/${id}/verification`, { method: 'PUT', json: { is_verified: value } });
      setVerified((current) => ({ ...current, [id]: value }));
    });
  }

  return (
    <>
      <Title aside={data && <span className="text-sm text-muted">{count(data.total, 'cont', 'conturi')}</span>}>Utilizatori</Title>
      <label className="relative mb-4 block">
        <span className="sr-only">Caută după e-mail</span>
        <Search aria-hidden className="absolute top-3 left-3.5 size-5 text-muted" />
        <input
          type="search"
          className="input pl-11"
          placeholder="Caută după e-mail"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
        />
      </label>
      {!data ? (
        <Rows />
      ) : (
        <ul className="space-y-3">
          {data.data.map((account) => {
            const profile = profiles.get(account.id);
            const isVerified = verified[account.id] ?? profile?.is_verified ?? false;
            return (
              <li key={account.id} className="card flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="flex items-center gap-1.5 font-semibold">
                    <span className="truncate">{account.email}</span>
                    {isVerified && <BadgeCheck className="size-4 shrink-0 text-brand" aria-label="Verificat" />}
                  </p>
                  <p className="text-sm text-muted">
                    {account.is_active ? '' : 'Suspendat · '}
                    {account.roles.includes('admin') ? 'Administrator · ' : ''}
                    din {date(account.created_at)}
                    {account.last_login_at && `, ultima dată pe ${date(account.last_login_at)}`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/vanzator/${account.id}`} className="btn-quiet btn-small">
                    Profil
                  </Link>
                  {profile && (
                    <button type="button" className="btn-quiet btn-small" onClick={() => setVerification(account.id, !isVerified)}>
                      {isVerified ? 'Anulează verificarea' : 'Marchează verificat'}
                    </button>
                  )}
                  {account.id !== me?.id && (
                    <button type="button" className={account.is_active ? 'btn-danger btn-small' : 'btn-primary btn-small'} onClick={() => setStatus(account)}>
                      {account.is_active ? 'Suspendă' : 'Reactivează'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} hasNext={data ? page * data.limit < data.total : false} onChange={setPage} />
    </>
  );
}
