import type { Metadata } from 'next';
import { ListingForm } from '@/components/listing-form';
import { MembersOnly } from '@/components/members-only';
import { Title } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Pune un anunț gratuit',
  description: 'Fă câteva poze, scrie două rânduri și gata. Publicarea este gratuită.',
  alternates: { canonical: '/vinde' },
};

export default function SellPage() {
  return (
    <MembersOnly>
      <div className="page-narrow">
        <Title>Pune un anunț</Title>
        <ListingForm />
      </div>
    </MembersOnly>
  );
}
