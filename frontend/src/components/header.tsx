'use client';

import { Bell, CircleUserRound, Heart, MessageCircle, Plus } from 'lucide-react';
import Link from '@/components/link';
import type { ReactNode } from 'react';
import { useSession } from '@/lib/session';
import { AccountMenu } from './account-menu';
import { Logo } from './logo';
import { SearchBox } from './search-box';
import { ThemeButton } from './theme-button';
import { useUnread } from './unread';

function Shortcut(props: { href: string; label: string; badge?: number; children: ReactNode }) {
  const { href, label, badge = 0, children } = props;
  return (
    <Link href={href} className="icon-btn relative" aria-label={badge ? `${label}, ${badge} necitite` : label}>
      {children}
      {badge > 0 && (
        <span className="absolute top-1 right-0.5 min-w-4.5 rounded-full bg-tag px-1 text-center text-[0.7rem] leading-4.5 font-bold text-on-tag">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </Link>
  );
}

export function Header() {
  const { status } = useSession();
  const { messages, notifications } = useUnread();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-2 px-4 py-2 sm:px-6 md:flex-nowrap md:gap-x-4">
        <Link href="/" className="rounded-lg py-1">
          <Logo />
        </Link>
        <div className="order-last w-full pt-1.5 pb-1 md:order-none md:mx-auto md:max-w-xl md:p-0">
          <SearchBox />
        </div>
        <nav aria-label="Contul meu" className="ml-auto flex items-center md:ml-0">
          <ThemeButton />
          <span className="hidden items-center md:flex">
            <Shortcut href="/favorite" label="Favorite">
              <Heart className="size-5" />
            </Shortcut>
            <Shortcut href="/mesaje" label="Mesaje" badge={messages}>
              <MessageCircle className="size-5" />
            </Shortcut>
          </span>
          <Shortcut href="/notificari" label="Notificări" badge={notifications}>
            <Bell className="size-5" />
          </Shortcut>
          <span className="hidden items-center gap-2 pl-2 md:flex">
            {status === 'user' ? (
              <AccountMenu />
            ) : (
              <Link href="/autentificare" className="btn-quiet btn-small">
                <CircleUserRound className="size-4" /> Intră în cont
              </Link>
            )}
            <Link href="/vinde" className="btn-tag btn-small">
              <Plus className="size-4" /> Vinde
            </Link>
          </span>
        </nav>
      </div>
    </header>
  );
}
