'use client';

import { CircleCheck, CircleX, Clock, CreditCard, Undo2 } from 'lucide-react';
import Link from '@/components/link';
import { useState } from 'react';
import { useMine } from '@/lib/api';
import { date, money } from '@/lib/format';
import type { Page, Payment } from '@/lib/types';
import { Pager } from './my-listings';
import { ReviewForm } from './reviews';
import { Sheet } from './sheet';
import { Empty, Rows, Title } from './ui';

const STATUS = {
  pending: { label: 'În curs', icon: Clock, text: 'Așteptăm confirmarea băncii. De obicei durează câteva secunde.' },
  succeeded: { label: 'Plătită', icon: CircleCheck, text: 'Plata a fost confirmată. Scrie-i vânzătorului ca să stabiliți predarea.' },
  failed: { label: 'Nereușită', icon: CircleX, text: 'Plata nu a trecut. Nu ți s-au luat bani.' },
  refunded: { label: 'Returnată', icon: Undo2, text: 'Banii se întorc pe cardul tău în câteva zile.' },
};

export function Payments() {
  const [page, setPage] = useState(1);
  const { data } = useMine<Page<Payment>>(`/payments?page=${page}`, { keepPreviousData: true });
  return (
    <>
      <Title>Plăți</Title>
      {!data ? (
        <Rows className="h-18" />
      ) : data.data.length === 0 ? (
        <Empty icon={<CreditCard />} title="Nicio plată">
          Aici apar cumpărăturile și vânzările plătite online.
        </Empty>
      ) : (
        <ul className="space-y-3">
          {data.data.map(({ id, title, role, amount, currency, status, created_at }) => (
            <li key={id} className="card relative flex flex-wrap items-center justify-between gap-x-6 gap-y-1 p-4">
              <div className="min-w-0">
                <Link href={`/plati/${id}`} className="block truncate font-semibold after:absolute after:inset-0">
                  {title}
                </Link>
                <p className="text-sm text-muted">
                  {role === 'buyer' ? 'Cumpărare' : 'Vânzare'}, {date(created_at)} · {STATUS[status].label}
                </p>
              </div>
              <p className="font-display text-lg font-bold">{money(amount, currency)}</p>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} hasNext={data?.has_next ?? false} onChange={setPage} />
    </>
  );
}

/** Where Stripe sends buyers back. The webhook may arrive a moment later. */
export function PaymentStatus({ id }: { id: string }) {
  const [reviewing, setReviewing] = useState(false);
  const { data, error } = useMine<Payment>(`/payments/${id}`, {
    refreshInterval: (payment) => (payment?.status === 'pending' ? 2000 : 0),
  });
  if (error) return <Empty icon={<CircleX />} title="Nu am găsit plata" />;
  if (!data) return <Rows count={1} className="h-64" />;
  const { label, icon: Icon, text } = STATUS[data.status];
  return (
    <div className="card p-6 text-center sm:p-10" aria-live="polite">
      <Icon className="mx-auto size-14 text-brand" />
      <h1 className="mt-4 text-2xl">{label}</h1>
      <p className="mt-2 font-display text-3xl font-bold">{money(data.amount, data.currency)}</p>
      <p className="mt-1 text-muted">{data.title}</p>
      <p className="mx-auto mt-4 max-w-sm">
        {data.role === 'seller' && data.status === 'succeeded' ? 'Produsul s-a vândut. Scrie-i cumpărătorului ca să stabiliți predarea.' : text}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/mesaje" className="btn-primary">
          Mesaje
        </Link>
        <Link href={`/anunt/${data.listing_id}`} className="btn-quiet">
          Vezi anunțul
        </Link>
        {data.role === 'buyer' && data.status === 'succeeded' && (
          <button type="button" className="btn-quiet" onClick={() => setReviewing(true)}>
            Lasă o recenzie
          </button>
        )}
      </div>
      <Sheet open={reviewing} onClose={() => setReviewing(false)} title="Lasă o recenzie">
        <div className="text-left">
          <ReviewForm listingId={data.listing_id} onDone={() => setReviewing(false)} />
        </div>
      </Sheet>
    </div>
  );
}
