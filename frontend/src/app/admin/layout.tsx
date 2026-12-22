import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AdminNav } from '@/components/admin/nav';
import { MembersOnly } from '@/components/members-only';

export const metadata: Metadata = { title: 'Administrare', robots: { index: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <MembersOnly admin>
      <div className="page lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
        <AdminNav />
        <div className="mt-5 min-w-0 lg:mt-0">{children}</div>
      </div>
    </MembersOnly>
  );
}
