'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { isAdmin, useSession } from '@/lib/session';
import { Rows } from './ui';

/** Sends guests to sign in and brings them back. The API checks everything again. */
export function MembersOnly({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { status, user, left } = useSession();
  const router = useRouter();
  const path = usePathname();
  const allowed = status === 'user' && (!admin || isAdmin(user));

  useEffect(() => {
    if (left) router.replace('/');
    else if (status === 'guest') router.replace(`/autentificare?spre=${encodeURIComponent(path + window.location.search)}`);
    else if (status === 'user' && !allowed) router.replace('/');
  }, [status, left, allowed, path, router]);

  return allowed ? children : <div className="page"><Rows /></div>;
}
