'use client';

import { useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { api, useApi } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { count, number, sellerName } from '@/lib/format';
import { useSession } from '@/lib/session';
import { toast, toastError } from '@/lib/toast';
import type { Profile, Review, ReviewPage } from '@/lib/types';
import { Ago, Alert, Avatar, cx, Rows, Stars } from './ui';

/** Names and pictures for a set of ids, at most 50 at once. */
export function useProfiles(ids: string[]): Map<string, Profile> {
  const wanted = [...new Set(ids)].sort().slice(0, 50);
  const { data } = useSWR<{ data: Profile[] }>(
    wanted.length ? `/profiles?ids=${wanted.join(',')}` : null,
    (path: string) => api<{ data: Profile[] }>(path),
    { keepPreviousData: true },
  );
  return new Map(data?.data.map((profile) => [profile.id, profile]));
}

export function Reviews({ sellerId }: { sellerId: string }) {
  const [page, setPage] = useState(1);
  const { user } = useSession();
  const { data, mutate, isLoading } = useApi<ReviewPage>(`/reviews/seller/${sellerId}?page=${page}`, {
    keepPreviousData: true,
  });
  const people = useProfiles(data?.data.map((review) => review.reviewer_id) ?? []);

  if (isLoading && !data) return <Rows count={2} />;
  if (!data || data.summary.count === 0) {
    return <p className="text-muted">Încă nu are recenzii. Le pot lăsa doar cei care au cumpărat.</p>;
  }
  const { summary } = data;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <div>
          <p className="font-display text-4xl font-bold">{summary.average?.toLocaleString('ro-RO')}</p>
          <Stars value={summary.average ?? 0} />
          <p className="text-sm text-muted">{count(summary.count, 'recenzie', 'recenzii')}</p>
        </div>
        <ul className="min-w-56 flex-1 space-y-1 text-sm">
          {[5, 4, 3, 2, 1].map((stars) => {
            const amount = summary.distribution[stars] ?? 0;
            return (
              <li key={stars} className="flex items-center gap-2">
                <span className="w-14 text-muted">{stars === 1 ? '1 stea' : `${stars} stele`}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-sunken">
                  <span className="block h-full rounded-full bg-tag" style={{ width: `${(amount / summary.count) * 100}%` }} />
                </span>
                <span className="w-8 text-right text-muted">{number(amount)}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <ul className="divide-y divide-line">
        {data.data.map((review) => {
          const author = people.get(review.reviewer_id);
          const name = sellerName(author?.display_name);
          return (
            <li key={review.id} className="space-y-2 py-4">
              <div className="flex items-center gap-3">
                <Avatar src={author?.avatar_url} name={name} />
                <div className="min-w-0">
                  <p className="truncate font-semibold">{name}</p>
                  <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
                    <Stars value={review.rating} /> <Ago value={review.created_at} />
                  </p>
                </div>
              </div>
              <p className="break-words whitespace-pre-line">{review.body}</p>
              <p className="text-sm text-muted">Pentru „{review.listing_title}”</p>
              {review.reply ? (
                <div className="rounded-xl bg-sunken p-3 text-[0.95rem]">
                  <p className="font-semibold">Răspunsul vânzătorului</p>
                  <p className="break-words whitespace-pre-line">{review.reply.body}</p>
                </div>
              ) : (
                user?.id === sellerId && <ReplyForm review={review} onDone={() => void mutate()} />
              )}
              {user?.id === review.reviewer_id && (
                <button
                  type="button"
                  className="link min-h-10 text-sm"
                  onClick={() => {
                    if (!window.confirm('Ștergi recenzia?')) return;
                    api(`/reviews/${review.id}`, { method: 'DELETE' }).then(() => mutate(), toastError);
                  }}
                >
                  Șterge recenzia mea
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {(page > 1 || data.has_next) && (
        <div className="flex justify-center gap-2">
          <button type="button" className="btn-quiet btn-small" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Mai noi
          </button>
          <button type="button" className="btn-quiet btn-small" disabled={!data.has_next} onClick={() => setPage(page + 1)}>
            Mai vechi
          </button>
        </div>
      )}
    </div>
  );
}

function ReplyForm({ review, onDone }: { review: Review; onDone: () => void }) {
  const [body, setBody] = useState('');
  async function send(event: FormEvent) {
    event.preventDefault();
    try {
      await api(`/reviews/${review.id}/reply`, { json: { body: body.trim() } });
      onDone();
    } catch (error) {
      toastError(error);
    }
  }
  return (
    <form onSubmit={(event) => void send(event)} className="flex gap-2">
      <input className="input" value={body} onChange={(event) => setBody(event.target.value)} minLength={2} maxLength={1000} required placeholder="Răspunde public…" aria-label="Răspunsul tău" />
      <button className="btn-quiet">Trimite</button>
    </form>
  );
}

const RATINGS = ['Foarte slab', 'Slab', 'Acceptabil', 'Bun', 'Excelent'];

/** For buyers whose offer was accepted or who paid online. */
export function ReviewForm({ listingId, onDone }: { listingId: string; onDone: () => void }) {
  const [rating, setRating] = useState(0);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/reviews', { json: { listing_id: listingId, rating, body: body.trim() } });
      toast('Mulțumim pentru recenzie!');
      onDone();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void send(event)} className="space-y-4">
      <fieldset>
        <legend className="mb-1 text-sm font-semibold">Cum a fost?</legend>
        <div className="flex items-center">
          {RATINGS.map((label, index) => (
            <label key={label} className="flex size-11 cursor-pointer items-center justify-center text-3xl leading-none has-focus-visible:outline-3 has-focus-visible:outline-brand">
              <input type="radio" name="rating" className="sr-only" value={index + 1} checked={rating === index + 1} onChange={() => setRating(index + 1)} aria-label={`${index + 1} din 5: ${label}`} />
              <span aria-hidden className={cx(index < rating ? 'text-tag' : 'text-line')}>
                ★
              </span>
            </label>
          ))}
          <span className="ml-2 text-sm font-semibold text-muted">{RATINGS[rating - 1]}</span>
        </div>
      </fieldset>
      <textarea className="input min-h-28" required minLength={10} maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} aria-label="Recenzia ta" placeholder="Produsul a fost ca în poze? Cum a decurs întâlnirea?" />
      <Alert>{error}</Alert>
      <button className="btn-primary w-full" disabled={busy || rating === 0 || body.trim().length < 10}>
        Publică recenzia
      </button>
    </form>
  );
}
