'use client';

import { BadgePercent } from 'lucide-react';
import Link from '@/components/link';
import { useState } from 'react';
import { api, useMine } from '@/lib/api';
import { listingPath, money, price, sellerName } from '@/lib/format';
import { toast, toastError } from '@/lib/toast';
import type { Offer, OfferStatus, Page } from '@/lib/types';
import { Pager } from './my-listings';
import { ReviewForm, useProfiles } from './reviews';
import { Sheet } from './sheet';
import { Ago, cx, Empty, Rows, Title } from './ui';

const STATUS: Record<OfferStatus, string> = {
  pending: 'Așteaptă răspuns',
  accepted: 'Acceptată',
  rejected: 'Refuzată',
  withdrawn: 'Retrasă',
  closed: 'Închisă',
};

export function Offers({ role }: { role: 'buyer' | 'seller' }) {
  const [page, setPage] = useState(1);
  const [reviewing, setReviewing] = useState<Offer | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, mutate } = useMine<Page<Offer>>(`/offers?role=${role}&page=${page}`, { keepPreviousData: true });
  const buyer = role === 'buyer';
  const other = (offer: Offer) => (buyer ? offer.seller_id : offer.buyer_id);
  const people = useProfiles(data?.data.map(other) ?? []);

  async function answer(offer: Offer, action: 'accept' | 'reject' | 'withdraw', done: string) {
    setBusy(true);
    try {
      await api(`/offers/${offer.id}/${action}`, { method: 'POST' });
      toast(done);
      await mutate();
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Title>Oferte</Title>
      <nav aria-label="Rol" className="mb-4 flex gap-2">
        <Link href="/cont/oferte" className="chip" aria-current={buyer ? 'page' : undefined}>
          Făcute de mine
        </Link>
        <Link href="/cont/oferte?ca=vanzator" className="chip" aria-current={buyer ? undefined : 'page'}>
          Primite
        </Link>
      </nav>
      {!data ? (
        <Rows />
      ) : data.data.length === 0 ? (
        <Empty icon={<BadgePercent />} title={buyer ? 'Nu ai făcut nicio ofertă' : 'Nu ai primit încă oferte'}>
          {buyer ? 'Pe pagina unui anunț poți propune alt preț. Vânzătorul acceptă sau refuză.' : 'Când cineva îți propune un preț, îl vezi aici.'}
        </Empty>
      ) : (
        <ul className="space-y-3">
          {data.data.map((offer) => {
            const { listing, status } = offer;
            const name = sellerName(people.get(other(offer))?.display_name);
            return (
              <li key={offer.id} className="card flex flex-wrap gap-4 p-4">
                <img src={listing?.thumbnail ?? '/icon.svg'} alt="" loading="lazy" className="size-20 shrink-0 rounded-xl bg-sunken object-cover" />
                <div className="min-w-0 flex-1 basis-48">
                  <h2 className="truncate font-sans text-base font-semibold tracking-normal">
                    {listing ? <Link href={listingPath(listing)}>{listing.title}</Link> : 'Anunț șters'}
                  </h2>
                  <p>
                    <strong className="font-display text-lg">{money(offer.amount, offer.currency)}</strong>
                    {listing && <span className="text-sm text-muted"> din {price(listing.price, listing.currency)}</span>}
                  </p>
                  <p className="text-sm text-muted">
                    {buyer ? 'către' : 'de la'}{' '}
                    <Link href={`/vanzator/${other(offer)}`} className="link">
                      {name}
                    </Link>
                    , <Ago value={offer.created_at} />
                  </p>
                  {offer.message && <p className="mt-2 rounded-xl bg-sunken px-3 py-2 text-sm break-words">{offer.message}</p>}
                </div>
                <div className="flex w-full flex-wrap items-center gap-2">
                  <span className={cx('rounded-full px-3 py-1 text-sm font-semibold', status === 'accepted' ? 'bg-brand-soft text-brand-strong' : status === 'pending' ? 'bg-tag text-on-tag' : 'bg-sunken text-muted')}>
                    {STATUS[status]}
                  </span>
                  {status === 'pending' && !buyer && (
                    <>
                      <button type="button" className="btn-primary btn-small" disabled={busy} onClick={() => void answer(offer, 'accept', 'Ofertă acceptată. Scrie-i cumpărătorului ca să vă întâlniți.')}>
                        Acceptă
                      </button>
                      <button type="button" className="btn-quiet btn-small" disabled={busy} onClick={() => void answer(offer, 'reject', 'Ofertă refuzată.')}>
                        Refuză
                      </button>
                    </>
                  )}
                  {status === 'pending' && buyer && (
                    <button type="button" className="btn-quiet btn-small" disabled={busy} onClick={() => void answer(offer, 'withdraw', 'Ofertă retrasă.')}>
                      Retrage
                    </button>
                  )}
                  {status === 'accepted' && buyer && (
                    <button type="button" className="btn-quiet btn-small" onClick={() => setReviewing(offer)}>
                      Lasă o recenzie
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Pager page={page} hasNext={data?.has_next ?? false} onChange={setPage} />
      <Sheet open={reviewing !== null} onClose={() => setReviewing(null)} title="Lasă o recenzie">
        {reviewing && <ReviewForm listingId={reviewing.listing_id} onDone={() => setReviewing(null)} />}
      </Sheet>
    </>
  );
}
