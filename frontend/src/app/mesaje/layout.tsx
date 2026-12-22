import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { MembersOnly } from '@/components/members-only';

export const metadata: Metadata = { title: 'Mesaje', robots: { index: false } };

export default function MessagesLayout({ children }: { children: ReactNode }) {
  return <MembersOnly>{children}</MembersOnly>;
}
