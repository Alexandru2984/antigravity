import type { Metadata } from 'next';
import { MembersOnly } from '@/components/members-only';
import { PaymentStatus } from '@/components/payments';

export const metadata: Metadata = { title: 'Plată', robots: { index: false } };

export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <MembersOnly>
      <div className="page-narrow">
        <PaymentStatus id={encodeURIComponent(id)} />
      </div>
    </MembersOnly>
  );
}
