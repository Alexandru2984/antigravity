import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AccountNav } from '@/components/account-nav';
import { MembersOnly } from '@/components/members-only';

export const metadata: Metadata = { title: 'Contul meu', robots: { index: false } };

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <MembersOnly>
      <div className="page lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
        <AccountNav />
        <div className="mt-5 min-w-0 lg:mt-0">{children}</div>
      </div>
    </MembersOnly>
  );
}
