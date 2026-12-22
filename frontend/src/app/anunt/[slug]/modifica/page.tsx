import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MembersOnly } from '@/components/members-only';
import { EditListing } from '@/components/edit-listing';
import { listingIdFrom } from '@/lib/format';

export const metadata: Metadata = { title: 'Modifică anunțul', robots: { index: false } };

export default async function EditPage({ params }: { params: Promise<{ slug: string }> }) {
  const id = listingIdFrom((await params).slug);
  if (!id) notFound();
  return (
    <MembersOnly>
      <EditListing id={id} />
    </MembersOnly>
  );
}
