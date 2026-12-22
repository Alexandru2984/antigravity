'use client';

import {
  BadgePercent, CheckCheck, CreditCard, Flag, MessageCircle, PenLine, Phone, RotateCw, Scale, Share2, Trash2,
} from 'lucide-react';
import Link from '@/components/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, useApi } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { money, price } from '@/lib/format';
import { MAX_COMPARED, toggleCompared, useCompared } from '@/lib/local';
import { useSession } from '@/lib/session';
import { toast, toastError } from '@/lib/toast';
import type { Conversation, Listing } from '@/lib/types';
import { FavoriteButton } from './favorite-button';
import { Sheet } from './sheet';
import { Alert, Field } from './ui';

type Panel = 'message' | 'offer' | 'report' | null;

export const REASONS = {
  scam: 'Pare o înșelătorie',
  prohibited: 'Produs interzis',
  duplicate: 'Anunț duplicat',
  wrong_category: 'Categorie greșită',
  offensive: 'Conținut ofensator',
  other: 'Alt motiv',
};

export function ListingActions({ listing, hasPhone }: { listing: Listing; hasPhone: boolean }) {
  const { user, status } = useSession();
  const router = useRouter();
  const [panel, setPanel] = useState<Panel>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const compared = useCompared().includes(listing.id);
  const { data: payments } = useApi<{ enabled: boolean }>('/payments/config');
  const live = listing.status === 'active';
  const own = user?.id === listing.seller_id;

  /** Guests come back here after signing in. */
  function member(action: () => void) {
    if (status === 'user') action();
    else router.push(`/autentificare?spre=${encodeURIComponent(window.location.pathname)}`);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  const showPhone = () =>
    run(async () => {
      const found = await api<{ phone: string | null }>(`/profiles/${listing.seller_id}/phone`);
      if (found.phone) setPhone(found.phone);
      else toast('Vânzătorul nu mai are un număr de telefon public.', 'error');
    });

  const buy = () =>
    run(async () => {
      const { url } = await api<{ url: string }>('/payments/checkout', { json: { listing_id: listing.id } });
      window.location.assign(url);
    });

  async function share() {
    const data = { title: listing.title, url: window.location.href };
    if (navigator.share) {
      await navigator.share(data).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(data.url);
    toast('Link copiat.');
  }

  function compare() {
    if (!toggleCompared(listing.id)) toast(`Poți compara cel mult ${MAX_COMPARED} anunțuri.`, 'error');
  }

  return (
    <section aria-label="Contactează vânzătorul" className="card flex flex-col gap-3 p-5 pb-3">
      {live && !own && (
        <>
          <button type="button" className="btn-primary w-full" onClick={() => member(() => setPanel('message'))}>
            <MessageCircle className="size-5" /> Trimite mesaj
          </button>
          {payments?.enabled && listing.price > 0 && (
            <button type="button" className="btn-tag w-full" disabled={busy} onClick={() => member(() => void buy())}>
              <CreditCard className="size-5" /> Cumpără online cu {price(listing.price, listing.currency)}
            </button>
          )}
          <div className="flex flex-wrap gap-2">
            {hasPhone &&
              (phone ? (
                <a href={`tel:${phone}`} className="btn-quiet flex-1">
                  <Phone className="size-4" /> {phone}
                </a>
              ) : (
                <button type="button" className="btn-quiet flex-1" disabled={busy} onClick={() => member(() => void showPhone())}>
                  <Phone className="size-4" /> Arată telefonul
                </button>
              ))}
            {listing.negotiable && listing.price > 0 && (
              <button type="button" className="btn-quiet flex-1" onClick={() => member(() => setPanel('offer'))}>
                <BadgePercent className="size-4" /> Fă o ofertă
              </button>
            )}
          </div>
        </>
      )}
      {!live && <p className="font-semibold">Anunțul nu mai este disponibil.</p>}
      <div className="flex gap-2">
        {!own && <FavoriteButton id={listing.id} wide />}
        <button type="button" className="btn-quiet flex-1" onClick={() => void share()}>
          <Share2 className="size-4" /> Distribuie
        </button>
      </div>
      <div className="flex justify-between text-sm text-muted">
        <button type="button" className="inline-flex min-h-11 items-center gap-2 hover:text-ink" aria-pressed={compared} onClick={compare}>
          <Scale className="size-4" /> {compared ? 'Scoate din comparație' : 'Compară'}
        </button>
        {!own && (
          <button type="button" className="inline-flex min-h-11 items-center gap-2 hover:text-ink" onClick={() => member(() => setPanel('report'))}>
            <Flag className="size-4" /> Raportează
          </button>
        )}
      </div>

      <Sheet open={panel === 'message'} onClose={() => setPanel(null)} title="Scrie-i vânzătorului">
        <MessageForm listing={listing} />
      </Sheet>
      <Sheet open={panel === 'offer'} onClose={() => setPanel(null)} title="Fă o ofertă">
        <OfferForm listing={listing} onDone={() => setPanel(null)} />
      </Sheet>
      <Sheet open={panel === 'report'} onClose={() => setPanel(null)} title="Raportează anunțul">
        <ReportForm id={listing.id} onDone={() => setPanel(null)} />
      </Sheet>
    </section>
  );
}

/** Sends a form once and shows what went wrong next to it. */
function useSubmit(action: (form: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await action(form);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, onSubmit };
}

const QUICK = ['Bună ziua! Mai este disponibil?', 'Care e ultimul preț?', 'Când pot veni să îl văd?'];

function MessageForm({ listing }: { listing: Listing }) {
  const router = useRouter();
  const [body, setBody] = useState('');
  const { busy, error, onSubmit } = useSubmit(async () => {
    const { conversation } = await api<{ conversation: Conversation }>('/conversations', {
      json: { listing_id: listing.id, body: body.trim() },
    });
    router.push(`/mesaje/${conversation.id}`);
  });
  return (
    <form onSubmit={(event) => void onSubmit(event)} className="space-y-3">
      <p className="text-sm text-muted">Despre „{listing.title}”</p>
      <div className="flex flex-wrap gap-2">
        {QUICK.map((text) => (
          <button key={text} type="button" className="chip whitespace-normal" onClick={() => setBody(text)}>
            {text}
          </button>
        ))}
      </div>
      <textarea className="input min-h-28" required maxLength={2000} value={body} onChange={(event) => setBody(event.target.value)} aria-label="Mesaj" placeholder="Scrie mesajul tău…" />
      <Alert>{error}</Alert>
      <button className="btn-primary w-full" disabled={busy || !body.trim()}>
        Trimite
      </button>
    </form>
  );
}

function OfferForm({ listing, onDone }: { listing: Listing; onDone: () => void }) {
  const { price: asked, currency } = listing;
  const suggestions = [0.95, 0.9, 0.85].map((share) => Math.round((asked * share) / 100)).filter((sum) => sum > 0);
  const [amount, setAmount] = useState('');
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    const message = String(form.get('message')).trim();
    await api('/offers', {
      json: { listing_id: listing.id, amount: Number(amount) * 100, message: message || undefined },
    });
    toast('Oferta a fost trimisă. Te anunțăm când răspunde vânzătorul.');
    onDone();
  });
  return (
    <form onSubmit={(event) => void onSubmit(event)} className="space-y-4">
      <p className="text-muted">Prețul cerut este {money(asked, currency)}.</p>
      <div className="flex flex-wrap gap-2">
        {[...new Set(suggestions)].map((sum) => (
          <button key={sum} type="button" className="chip" aria-pressed={amount === String(sum)} onClick={() => setAmount(String(sum))}>
            {money(sum * 100, currency)}
          </button>
        ))}
      </div>
      <Field id="offer-amount" label={`Suma ta (${currency === 'RON' ? 'lei' : currency})`}>
        {(field) => (
          <input {...field} className="input" inputMode="numeric" pattern="[0-9]{1,8}" title="Un număr întreg" required value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))} />
        )}
      </Field>
      <Field id="offer-message" label="Mesaj (opțional)">
        {(field) => <textarea {...field} name="message" className="input" rows={3} maxLength={500} />}
      </Field>
      <Alert>{error}</Alert>
      <button className="btn-primary w-full" disabled={busy || !Number(amount)}>
        Trimite oferta
      </button>
    </form>
  );
}

function ReportForm({ id, onDone }: { id: string; onDone: () => void }) {
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    const details = String(form.get('details')).trim();
    await api(`/listings/${id}/report`, { json: { reason: form.get('reason'), details: details || undefined } });
    toast('Mulțumim! Un moderator va verifica anunțul.');
    onDone();
  });
  return (
    <form onSubmit={(event) => void onSubmit(event)} className="space-y-4">
      <fieldset className="space-y-1">
        <legend className="sr-only">Motiv</legend>
        {Object.entries(REASONS).map(([value, label]) => (
          <label key={value} className="flex min-h-11 items-center gap-3">
            <input type="radio" name="reason" value={value} required className="size-5 accent-brand" /> {label}
          </label>
        ))}
      </fieldset>
      <Field id="report-details" label="Detalii (opțional)">
        {(field) => <textarea {...field} name="details" className="input" rows={3} maxLength={1000} />}
      </Field>
      <Alert>{error}</Alert>
      <button className="btn-primary w-full" disabled={busy}>
        Trimite raportul
      </button>
    </form>
  );
}

/** What sellers can do with their listing; `changed` runs after each action. */
export function OwnerButtons({ listing, changed }: { listing: Listing; changed: (what: 'sold' | 'renewed' | 'deleted') => void }) {
  const [busy, setBusy] = useState(false);
  const { id, status } = listing;

  async function run(what: 'sold' | 'renewed' | 'deleted', request: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await request();
      toast(done);
      changed(what);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {status !== 'sold' && (
        <Link href={`/anunt/${id}/modifica`} className="btn-quiet btn-small">
          <PenLine className="size-4" /> Modifică
        </Link>
      )}
      {status === 'active' && (
        <button
          type="button"
          className="btn-quiet btn-small"
          disabled={busy}
          onClick={() => void run('sold', () => api(`/listings/${id}/mark-sold`, { method: 'POST' }), 'Felicitări! Anunțul apare ca vândut.')}
        >
          <CheckCheck className="size-4" /> S-a vândut
        </button>
      )}
      {status === 'expired' && (
        <button
          type="button"
          className="btn-primary btn-small"
          disabled={busy}
          onClick={() => void run('renewed', () => api(`/listings/${id}/renew`, { method: 'POST' }), 'Anunțul este din nou activ.')}
        >
          <RotateCw className="size-4" /> Reactivează
        </button>
      )}
      <button
        type="button"
        className="btn-danger btn-small"
        disabled={busy}
        onClick={() => {
          if (window.confirm('Ștergi anunțul? Nu se poate reveni.')) {
            void run('deleted', () => api(`/listings/${id}`, { method: 'DELETE' }), 'Anunț șters.');
          }
        }}
      >
        <Trash2 className="size-4" /> Șterge
      </button>
    </div>
  );
}

export function OwnerPanel({ listing }: { listing: Listing }) {
  const { user } = useSession();
  const router = useRouter();
  if (user?.id !== listing.seller_id) return null;
  return (
    <section aria-label="Anunțul tău" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-card bg-brand-soft p-4">
      <p className="font-semibold text-brand-strong">Acesta este anunțul tău.</p>
      <OwnerButtons listing={listing} changed={(what) => (what === 'deleted' ? router.push('/cont') : router.refresh())} />
    </section>
  );
}
