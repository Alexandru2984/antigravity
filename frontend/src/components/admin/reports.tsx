'use client';

import { ShieldCheck } from 'lucide-react';
import Link from '@/components/link';
import { useState } from 'react';
import { api, useMine } from '@/lib/api';
import { listingPath, price } from '@/lib/format';
import { toast, toastError } from '@/lib/toast';
import type { ListingSummary, Page } from '@/lib/types';
import { REASONS } from '../listing-actions';
import { Pager } from '../my-listings';
import { Ago, Empty, Rows, Title } from '../ui';

interface Report {
  id: string;
  listing_id: string;
  listing: ListingSummary | null;
  reason: keyof typeof REASONS;
  details: string | null;
  created_at: string;
}

export function Reports() {
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const { data, mutate } = useMine<Page<Report>>(`/moderation/reports?page=${page}`, { keepPreviousData: true });

  async function resolve(report: Report, action: 'dismiss' | 'remove') {
    if (action === 'remove' && !window.confirm('Scoți anunțul de pe site?')) return;
    setBusy(true);
    try {
      await api(`/moderation/reports/${report.id}/resolve`, { json: { action } });
      toast(action === 'remove' ? 'Anunțul a fost scos.' : 'Raportare închisă.');
      await mutate();
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Title>Raportări</Title>
      {!data ? (
        <Rows />
      ) : data.data.length === 0 ? (
        <Empty icon={<ShieldCheck />} title="Nimic de verificat" />
      ) : (
        <ul className="space-y-3">
          {data.data.map((report) => (
            <li key={report.id} className="card flex flex-wrap gap-4 p-4">
              <img src={report.listing?.thumbnail ?? '/icon.svg'} alt="" className="size-20 shrink-0 rounded-xl bg-sunken object-cover" />
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-semibold">{REASONS[report.reason]}</p>
                {report.listing ? (
                  <Link href={listingPath(report.listing)} className="link block truncate">
                    {report.listing.title}, {price(report.listing.price, report.listing.currency)}
                  </Link>
                ) : (
                  <p className="text-muted">Anunțul nu mai există</p>
                )}
                {report.details && <p className="mt-2 rounded-xl bg-sunken px-3 py-2 text-sm break-words">{report.details}</p>}
                <p className="mt-1 text-sm text-muted">
                  <Ago value={report.created_at} />
                </p>
              </div>
              <div className="flex w-full gap-2 sm:w-auto sm:self-center">
                <button type="button" className="btn-danger btn-small" disabled={busy} onClick={() => void resolve(report, 'remove')}>
                  Scoate anunțul
                </button>
                <button type="button" className="btn-quiet btn-small" disabled={busy} onClick={() => void resolve(report, 'dismiss')}>
                  Totul e în regulă
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} hasNext={data?.has_next ?? false} onChange={setPage} />
    </>
  );
}
