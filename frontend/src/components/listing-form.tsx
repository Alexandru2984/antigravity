'use client';

import { ArrowLeft, ArrowRight, ImagePlus, LoaderCircle, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { api, useApi } from '@/lib/api';
import { attributeFields } from '@/lib/attributes';
import { COUNTIES } from '@/lib/counties';
import { errorText } from '@/lib/errors';
import { CURRENCIES } from '@/lib/filters';
import { CONDITIONS, listingPath, money, parsePrice } from '@/lib/format';
import { ACCEPTED, uploadImage, type UploadedImage } from '@/lib/images';
import { toast, toastError } from '@/lib/toast';
import type { Condition, Currency, Listing } from '@/lib/types';
import { CategoryIcon, useCatalog } from './catalog';
import { Alert, Field } from './ui';

const DRAFT = 'pm_draft';
const MAX_IMAGES = 12;
/** What a new or used thing can be; jobs and services are neither. */
const WITHOUT_CONDITION = ['servicii', 'locuri-munca', 'imobiliare', 'animale'];

interface Draft {
  title: string;
  description: string;
  price: string;
  free: boolean;
  currency: Currency;
  negotiable: boolean;
  condition: Condition | '';
  category: string;
  subcategory: string;
  city: string;
  county: string;
  attributes: Record<string, string>;
  images: Pick<UploadedImage, 'key' | 'thumbnail'>[];
}

const EMPTY: Draft = {
  title: '', description: '', price: '', free: false, currency: 'RON', negotiable: false, condition: '',
  category: '', subcategory: '', city: '', county: '', attributes: {}, images: [],
};

function fromListing(listing: Listing): Draft {
  const { price, condition, subcategory, location, attributes, images } = listing;
  return {
    title: listing.title,
    description: listing.description,
    price: price ? String(price / 100).replace('.', ',') : '',
    free: price === 0,
    currency: listing.currency,
    negotiable: listing.negotiable,
    condition: condition ?? '',
    category: listing.category,
    subcategory: subcategory ?? '',
    city: location.city,
    county: location.county,
    attributes: Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, String(value)])),
    images: images.map(({ key, thumbnail }) => ({ key, thumbnail })),
  };
}

function readDraft(): Draft {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(DRAFT) ?? '{}');
    return { ...EMPTY, ...(saved as Partial<Draft>) };
  } catch {
    return EMPTY;
  }
}

interface PriceGuide {
  count: number;
  low: number | null;
  high: number | null;
}

/** What people ask for the same kind of thing right now. */
function usePriceGuide({ category, subcategory, condition, currency, free }: Draft): string | undefined {
  const query = new URLSearchParams({ category, currency });
  if (subcategory) query.set('subcategory', subcategory);
  if (condition) query.set('condition', condition);
  const { data } = useApi<PriceGuide>(category && !free ? `/listings/price-guide?${query}` : null);
  if (!data?.low || !data.high) return undefined;
  return `Anunțurile asemănătoare cer între ${money(data.low, currency)} și ${money(data.high, currency)}.`;
}

type Errors = Partial<Record<keyof Draft, string>>;

function validate(draft: Draft): Errors {
  const errors: Errors = {};
  if (!draft.category) errors.category = 'Alege o categorie.';
  if (draft.title.trim().length < 5) errors.title = 'Titlul are nevoie de cel puțin 5 caractere.';
  if (!draft.free && !parsePrice(draft.price)) errors.price = 'Scrie un preț sau alege „Ofer gratuit”.';
  if (!draft.city.trim()) errors.city = 'Scrie localitatea.';
  if (!draft.county) errors.county = 'Alege județul.';
  return errors;
}

export function ListingForm({ listing }: { listing?: Listing }) {
  const router = useRouter();
  const categories = useCatalog();
  const [draft, setDraft] = useState<Draft>(() => (listing ? fromListing(listing) : readDraft()));
  const [uploading, setUploading] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const category = categories.find(({ slug }) => slug === draft.category);
  const fields = attributeFields(draft.category, draft.subcategory);
  const guide = usePriceGuide(draft);
  const full = draft.images.length + uploading >= MAX_IMAGES;

  function set(change: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...change }));
    setErrors((current) => {
      const left = { ...current };
      for (const key of Object.keys(change)) delete left[key as keyof Draft];
      return left;
    });
  }

  // A phone call in the middle of it must not cost anybody their text.
  useEffect(() => {
    if (listing || busy) return;
    const timer = setTimeout(() => localStorage.setItem(DRAFT, JSON.stringify(draft)), 400);
    return () => clearTimeout(timer);
  }, [draft, listing, busy]);

  async function addImages(files: Iterable<File>) {
    const room = MAX_IMAGES - draft.images.length - uploading;
    const chosen = [...files].filter((file) => file.type.startsWith('image/'));
    if (chosen.length > room) toast(`Un anunț poate avea cel mult ${MAX_IMAGES} poze.`, 'error');
    const accepted = chosen.slice(0, room);
    setUploading((count) => count + accepted.length);
    // One after the other, so that they keep their order.
    for (const file of accepted) {
      try {
        const { key, thumbnail } = await uploadImage(file);
        setDraft((current) => ({ ...current, images: [...current.images, { key, thumbnail }] }));
      } catch (error) {
        toastError(error);
      } finally {
        setUploading((count) => count - 1);
      }
    }
  }

  function moveImage(from: number, to: number) {
    const images = [...draft.images];
    images.splice(to, 0, ...images.splice(from, 1));
    set({ images });
  }

  async function publish(event: FormEvent) {
    event.preventDefault();
    const found = validate(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setTimeout(() => form.current?.querySelector<HTMLElement>('[aria-invalid], [data-invalid]')?.focus());
      return;
    }
    const known = new Set(fields.map(({ key }) => key));
    const attributes = Object.entries(draft.attributes)
      // Fields of a category that was changed afterwards are gone from the form.
      .filter(([key, value]) => value.trim() && (known.has(key) || (listing && key in listing.attributes)))
      .map(([key, value]) => {
        const numeric = fields.find((field) => field.key === key)?.numeric;
        const digits = value.replace(/[.\s]/g, '').replace(',', '.');
        return [key, numeric && /^\d+(\.\d+)?$/.test(digits) ? Number(digits) : value.trim()];
      });
    setBusy(true);
    setFailure(null);
    try {
      const saved = await api<Listing>(listing ? `/listings/${listing.id}` : '/listings', {
        method: listing ? 'PUT' : 'POST',
        json: {
          title: draft.title.trim(),
          description: draft.description.trim(),
          price: draft.free ? 0 : parsePrice(draft.price),
          currency: draft.currency,
          negotiable: draft.negotiable && !draft.free,
          condition: WITHOUT_CONDITION.includes(draft.category) ? undefined : draft.condition || undefined,
          category: draft.category,
          subcategory: draft.subcategory || undefined,
          location: { city: draft.city.trim(), county: draft.county },
          image_ids: draft.images.map(({ key }) => key),
          attributes: Object.fromEntries(attributes),
        },
      });
      if (!listing) localStorage.removeItem(DRAFT);
      toast(listing ? 'Modificările au fost salvate.' : 'Anunțul tău este online!');
      router.push(listingPath(saved));
      router.refresh();
    } catch (error) {
      setFailure(errorText(error));
      setBusy(false);
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    void addImages(event.dataTransfer.files);
  }

  return (
    <form ref={form} onSubmit={(event) => void publish(event)} noValidate className="space-y-5">
      <section className="card p-4 sm:p-5" onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
        <h2 className="text-lg">Poze</h2>
        <p className="mb-3 text-sm text-muted">Prima poză este coperta. Anunțurile cu poze se vând mult mai repede.</p>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {draft.images.map(({ key, thumbnail }, index) => (
            <li key={key} className="relative aspect-square overflow-hidden rounded-xl bg-sunken">
              <img src={thumbnail} alt={`Poza ${index + 1}`} className="size-full object-cover" />
              {index === 0 && <span className="absolute top-1.5 left-1.5 rounded-full bg-tag px-2 text-xs font-bold text-on-tag">Copertă</span>}
              <button type="button" className="absolute top-0 right-0 p-1.5" onClick={() => set({ images: draft.images.filter((image) => image.key !== key) })} aria-label={`Șterge poza ${index + 1}`}>
                <span className="flex size-7 items-center justify-center rounded-full bg-surface/90">
                  <X className="size-4" />
                </span>
              </button>
              <span className="absolute inset-x-0 bottom-0 flex justify-between p-1.5">
                <button type="button" disabled={index === 0} onClick={() => moveImage(index, index - 1)} aria-label={`Mută poza ${index + 1} mai în față`} className="flex size-8 items-center justify-center rounded-full bg-surface/90 disabled:invisible">
                  <ArrowLeft className="size-4" />
                </button>
                <button type="button" disabled={index === draft.images.length - 1} onClick={() => moveImage(index, index + 1)} aria-label={`Mută poza ${index + 1} mai în spate`} className="flex size-8 items-center justify-center rounded-full bg-surface/90 disabled:invisible">
                  <ArrowRight className="size-4" />
                </button>
              </span>
            </li>
          ))}
          {Array.from({ length: uploading }, (_, index) => (
            <li key={`uploading-${index}`} className="flex aspect-square items-center justify-center rounded-xl bg-sunken">
              <LoaderCircle className="size-6 animate-spin text-brand" aria-label="Se încarcă poza" />
            </li>
          ))}
          {!full && (
            <li>
              <button type="button" onClick={() => picker.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line text-sm font-semibold text-brand hover:border-brand">
                <ImagePlus className="size-7" /> Adaugă
              </button>
            </li>
          )}
        </ul>
        <input
          ref={picker}
          type="file"
          accept={ACCEPTED}
          multiple
          hidden
          data-testid="poze"
          onChange={(event) => {
            void addImages(event.target.files ?? []);
            event.target.value = '';
          }}
        />
      </section>

      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="text-lg">Ce vinzi?</h2>
        <Field id="title" label="Titlu" error={errors.title} hint={`${draft.title.length}/120 · marca, modelul și ce îl face special`}>
          {(field) => <input {...field} className="input" maxLength={120} value={draft.title} onChange={(event) => set({ title: event.target.value })} />}
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Categorie</legend>
          <div className="flex flex-wrap gap-2">
            {categories.map(({ slug, name }) => (
              <button
                key={slug}
                type="button"
                className="chip"
                aria-pressed={draft.category === slug}
                data-invalid={errors.category ? true : undefined}
                onClick={() => set({ category: slug, subcategory: '' })}
              >
                <CategoryIcon slug={slug} className="size-4" /> {name}
              </button>
            ))}
          </div>
          {errors.category && <p className="mt-1.5 text-sm font-medium text-danger">{errors.category}</p>}
        </fieldset>
        {category && (
          <Field id="subcategory" label="Subcategorie">
            {(field) => (
              <select {...field} className="input" value={draft.subcategory} onChange={(event) => set({ subcategory: event.target.value })}>
                <option value="">Altceva din {category.name}</option>
                {category.subcategories.map(({ slug, name }) => (
                  <option key={slug} value={slug}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {category && !WITHOUT_CONDITION.includes(draft.category) && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Stare</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(CONDITIONS) as Condition[]).map((condition) => (
                <button key={condition} type="button" className="chip" aria-pressed={draft.condition === condition} onClick={() => set({ condition: draft.condition === condition ? '' : condition })}>
                  {CONDITIONS[condition]}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {fields.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map(({ key, label, unit, numeric, options }) => {
              const value = draft.attributes[key] ?? '';
              const change = (text: string) => set({ attributes: { ...draft.attributes, [key]: text } });
              return (
                <Field key={key} id={`attribute-${key}`} label={unit ? `${label} (${unit})` : label}>
                  {(field) =>
                    options ? (
                      <select {...field} className="input" value={value} onChange={(event) => change(event.target.value)}>
                        <option value="">Nu precizez</option>
                        {options.map((option) => (
                          <option key={option}>{option}</option>
                        ))}
                      </select>
                    ) : (
                      <input {...field} className="input" maxLength={100} inputMode={numeric ? 'numeric' : undefined} value={value} onChange={(event) => change(event.target.value)} />
                    )
                  }
                </Field>
              );
            })}
          </div>
        )}
        <Field id="description" label="Descriere" hint={`${draft.description.length}/5000 · spune și ce nu e perfect, economisești timp amândoi`}>
          {(field) => <textarea {...field} className="input min-h-36" maxLength={5000} value={draft.description} onChange={(event) => set({ description: event.target.value })} />}
        </Field>
      </section>

      <section className="card space-y-3 p-4 sm:p-5">
        <h2 className="text-lg">Preț</h2>
        {!draft.free && (
          <div className="grid grid-cols-[1fr_7rem] items-start gap-2">
            <Field id="price" label="Suma" error={errors.price}>
              {(field) => <input {...field} className="input text-lg font-semibold" inputMode="decimal" maxLength={14} value={draft.price} onChange={(event) => set({ price: event.target.value })} />}
            </Field>
            <Field id="currency" label="Moneda">
              {(field) => (
                <select {...field} className="input" value={draft.currency} onChange={(event) => set({ currency: event.target.value as Currency })}>
                  {CURRENCIES.map((currency) => (
                    <option key={currency} value={currency}>
                      {currency === 'RON' ? 'lei' : currency}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        )}
        {guide && <p className="text-sm text-muted">{guide}</p>}
        <div className="flex flex-wrap gap-x-6">
          {!draft.free && (
            <label className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="size-5 accent-brand" checked={draft.negotiable} onChange={(event) => set({ negotiable: event.target.checked })} />
              Negociabil, primesc oferte
            </label>
          )}
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" className="size-5 accent-brand" checked={draft.free} onChange={(event) => set({ free: event.target.checked, price: draft.price })} />
            Ofer gratuit
          </label>
        </div>
      </section>

      <section className="card space-y-4 p-4 sm:p-5">
        <h2 className="text-lg">Unde se află?</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="city" label="Localitate" error={errors.city} hint="Fără adresa exactă">
            {(field) => <input {...field} className="input" maxLength={80} autoComplete="address-level2" value={draft.city} onChange={(event) => set({ city: event.target.value })} />}
          </Field>
          <Field id="county" label="Județ" error={errors.county}>
            {(field) => (
              <select {...field} className="input" value={draft.county} onChange={(event) => set({ county: event.target.value })}>
                <option value="">Alege…</option>
                {COUNTIES.map((county) => (
                  <option key={county}>{county}</option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </section>

      <Alert>{failure}</Alert>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-tag flex-1 sm:flex-none sm:px-10" disabled={busy || uploading > 0}>
          {uploading > 0 ? 'Se încarcă pozele…' : listing ? 'Salvează' : 'Publică anunțul'}
        </button>
        {!listing && <p className="text-sm text-muted">Gratuit. Activ 30 de zile, apoi îl poți reactiva.</p>}
      </div>
    </form>
  );
}
