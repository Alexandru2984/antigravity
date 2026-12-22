import type { Metadata } from 'next';
import { Favorites } from '@/components/favorites';
import { MembersOnly } from '@/components/members-only';

export const metadata: Metadata = { title: 'Favorite', robots: { index: false } };

export default function FavoritesPage() {
  return (
    <MembersOnly>
      <Favorites />
    </MembersOnly>
  );
}
