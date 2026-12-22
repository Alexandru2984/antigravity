'use client';

import { CircleUserRound, House, MessageCircle, Plus, Search } from 'lucide-react';
import Link from '@/components/link';
import { usePathname } from 'next/navigation';
import { useUnread } from './unread';
import { cx } from './ui';

const ITEMS = [
  { href: '/', label: 'Acasă', icon: House },
  { href: '/anunturi', label: 'Caută', icon: Search },
  { href: '/vinde', label: 'Vinde', icon: Plus },
  { href: '/mesaje', label: 'Mesaje', icon: MessageCircle },
  { href: '/cont', label: 'Cont', icon: CircleUserRound },
];

export function BottomNav() {
  const path = usePathname();
  const { messages } = useUnread();
  return (
    <nav
      aria-label="Navigare principală"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto grid h-16 max-w-md grid-cols-5">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const current = href === '/' ? path === '/' : path.startsWith(href);
          const sell = href === '/vinde';
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={cx(
                  'relative flex h-full flex-col items-center justify-center gap-0.5 text-xs font-semibold',
                  current ? 'text-brand' : 'text-muted',
                )}
              >
                <span className={cx(sell && 'flex h-8 w-12 items-center justify-center rounded-full bg-tag text-on-tag')}>
                  <Icon className="size-6" strokeWidth={sell ? 2.6 : 2} />
                </span>
                {label}
                {href === '/mesaje' && messages > 0 && (
                  <span className="absolute top-1.5 left-1/2 ml-1.5 min-w-4.5 rounded-full bg-danger px-1 text-center text-[0.7rem] leading-4.5 font-bold text-surface">
                    <span className="sr-only">Mesaje necitite: </span>
                    {messages > 9 ? '9+' : messages}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
