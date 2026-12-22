import type { Metadata } from 'next';
import { Feed } from '@/components/favorites';
import { MembersOnly } from '@/components/members-only';

export const metadata: Metadata = { title: 'Vânzători urmăriți', robots: { index: false } };

export default function FeedPage() {
  return (
    <MembersOnly>
      <Feed />
    </MembersOnly>
  );
}
