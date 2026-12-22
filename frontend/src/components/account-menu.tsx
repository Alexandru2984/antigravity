'use client';

import { ChartColumn, LogOut } from 'lucide-react';
import Link from '@/components/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { sellerName } from '@/lib/format';
import { isAdmin, logout, useSession } from '@/lib/session';
import { ACCOUNT_LINKS } from './account-links';
import { useMyProfile } from './my-profile';
import { Avatar } from './ui';

export function AccountMenu() {
  const { user } = useSession();
  const { data } = useMyProfile();
  const menu = useRef<HTMLDetailsElement>(null);
  const path = usePathname();
  const name = sellerName(data?.profile.display_name);

  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [path]);
  useEffect(() => {
    const close = (event: Event) => {
      const element = menu.current;
      if (!element?.open) return;
      if (event instanceof KeyboardEvent ? event.key !== 'Escape' : element.contains(event.target as Node)) return;
      element.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);

  return (
    <details ref={menu} className="relative">
      <summary className="list-none rounded-full [&::-webkit-details-marker]:hidden" aria-label="Meniul contului">
        <Avatar src={data?.profile.avatar_url} name={name} className="size-10" />
      </summary>
      <div className="card absolute right-0 mt-2 w-64 p-2 shadow-card">
        <p className="truncate px-3 pt-2 font-semibold">{name}</p>
        <p className="truncate px-3 pb-2 text-sm text-muted">{user?.email}</p>
        {ACCOUNT_LINKS.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-sunken">
            <Icon className="size-4 text-muted" /> {label}
          </Link>
        ))}
        {isAdmin(user) && (
          <Link href="/admin" className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium hover:bg-sunken">
            <ChartColumn className="size-4 text-muted" /> Administrare
          </Link>
        )}
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-1 flex min-h-10 w-full items-center gap-3 rounded-lg border-t border-line px-3 text-sm font-medium hover:bg-sunken"
        >
          <LogOut className="size-4 text-muted" /> Ieși din cont
        </button>
      </div>
    </details>
  );
}
