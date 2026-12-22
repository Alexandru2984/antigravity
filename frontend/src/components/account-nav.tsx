'use client';

import { ChartColumn, Heart, LogOut, type LucideIcon } from 'lucide-react';
import Link from '@/components/link';
import { usePathname } from 'next/navigation';
import { isAdmin, logout, useSession } from '@/lib/session';
import { ACCOUNT_LINKS } from './account-links';

export function SideNav({ label, links }: { label: string; links: { href: string; label: string; icon: LucideIcon }[] }) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="no-scrollbar -mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:overflow-visible lg:px-0">
      <ul className="flex gap-2 lg:sticky lg:top-20 lg:flex-col lg:gap-1">
        {links.map(({ href, label: text, icon: Icon }) => (
          <li key={href}>
            <Link href={href} aria-current={path === href ? 'page' : undefined} className="chip min-h-11 gap-2 lg:w-full lg:border-transparent lg:bg-transparent">
              <Icon className="size-4" /> {text}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function AccountNav() {
  const { user } = useSession();
  const links = [
    ...ACCOUNT_LINKS.slice(0, 1),
    { href: '/favorite', label: 'Favorite', icon: Heart },
    ...ACCOUNT_LINKS.slice(1),
    ...(isAdmin(user) ? [{ href: '/admin', label: 'Administrare', icon: ChartColumn }] : []),
  ];
  return <SideNav label="Contul meu" links={links} />;
}

export function LogoutButton() {
  return (
    <button type="button" className="btn-quiet" onClick={() => void logout()}>
      <LogOut className="size-4" /> Ieși din cont
    </button>
  );
}
