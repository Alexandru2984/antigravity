import { CalendarDays, Eye, Heart, MapPin, History } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { RecentlyViewed } from '@/components/for-you';
import { Gallery } from '@/components/gallery';
import { JsonLd } from '@/components/json-ld';
import { ListingActions, OwnerPanel } from '@/components/listing-actions';
import { ListingGrid } from '@/components/listing-card';
import { Viewed } from '@/components/viewed';
import { Ago, Avatar, cx, PriceTag, Stars } from '@/components/ui';
import { describeAttributes } from '@/lib/attributes';
import {
  CONDITIONS, count, listingIdFrom, listingPath, monthYear, number, price, sellerName, date,
} from '@/lib/format';
import { getCategories, getListing, getSellerCard, getSimilar } from '@/lib/server';
import { siteUrl } from '@/lib/site';
import type { Listing } from '@/lib/types';

interface Props {
  params: Promise<{ slug: string }>;
}

async function read({ params }: Props): Promise<Listing> {
  const { slug } = await params;
  const id = listingIdFrom(slug);
  const listing = id ? await getListing(id) : null;
  if (!listing) notFound();
  return listing;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const listing = await read(props);
  const { title, description, images, location, status } = listing;
  const cost = price(listing.price, listing.currency);
  const summary = `${cost} · ${location.city}. ${description}`.replace(/\s+/g, ' ').slice(0, 160);
  return {
    title: `${title} – ${cost}`,
    description: summary,
    alternates: { canonical: listingPath(listing) },
    openGraph: {
      title: `${title} – ${cost}`,
      description: summary,
      url: listingPath(listing),
      images: images[0] ? [{ url: images[0].medium }] : undefined,
    },
    robots: status === 'active' ? undefined : { index: false, follow: true },
  };
}

const SCHEMA_CONDITIONS = {
  new: 'NewCondition',
  used: 'UsedCondition',
  refurbished: 'RefurbishedCondition',
  damaged: 'DamagedCondition',
} as const;

function productData(listing: Listing, seller: string) {
  const { title, description, images, condition, currency, status } = listing;
  return {
    '@type': 'Product',
    name: title,
    description: description || title,
    image: images.map(({ url }) => siteUrl() + url),
    ...(condition && { itemCondition: `https://schema.org/${SCHEMA_CONDITIONS[condition]}` }),
    offers: {
      '@type': 'Offer',
      url: siteUrl() + listingPath(listing),
      price: (listing.price / 100).toFixed(2),
      priceCurrency: currency,
      availability: `https://schema.org/${status === 'active' ? 'InStock' : 'SoldOut'}`,
      priceValidUntil: listing.expires_at.slice(0, 10),
      seller: { '@type': 'Person', name: seller },
    },
  };
}

export default async function ListingPage(props: Props) {
  const listing = await read(props);
  const { slug } = await props.params;
  const path = listingPath(listing);
  if (`/anunt/${slug}` !== path) permanentRedirect(path);

  const [{ profile, reviews }, similar, categories] = await Promise.all([
    getSellerCard(listing.seller_id),
    getSimilar(listing.id),
    getCategories(),
  ]);
  const category = categories.find((entry) => entry.slug === listing.category);
  const subcategory = category?.subcategories.find((entry) => entry.slug === listing.subcategory);
  const seller = sellerName(profile?.display_name);
  const { location, price_history: history } = listing;
  const attributes = describeAttributes(listing.attributes);
  if (listing.condition) attributes.unshift(['Stare', CONDITIONS[listing.condition]]);
  const mapUrl =
    location.lat != null && location.lng != null
      ? `https://www.openstreetmap.org/?mlat=${location.lat}&mlon=${location.lng}#map=12/${location.lat}/${location.lng}`
      : `https://www.openstreetmap.org/search?query=${encodeURIComponent(`${location.city}, ${location.county}, România`)}`;

  return (
    <div className="page">
      <JsonLd data={productData(listing, seller)} />
      <Viewed id={listing.id} />
      <Breadcrumbs
        items={[
          { name: 'Anunțuri', href: '/anunturi' },
          ...(category ? [{ name: category.name, href: `/anunturi/${category.slug}` }] : []),
          ...(category && subcategory
            ? [{ name: subcategory.name, href: `/anunturi/${category.slug}/${subcategory.slug}` }]
            : []),
        ]}
      />
      <OwnerPanel listing={listing} />
      {/* One column on phones: picture, price, buttons, text, seller. */}
      <div className="mt-3 flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-[auto_1fr] lg:gap-x-8 lg:gap-y-6">
        <div className="order-1 min-w-0">
          <Gallery images={listing.images} title={listing.title} />
        </div>

        <div className="order-4 min-w-0 space-y-4 lg:col-start-1 lg:row-start-2 lg:space-y-6">
          {attributes.length > 0 && (
            <section className="card p-5">
              <h2 className="mb-3 text-lg">Detalii</h2>
              <dl className="grid gap-x-8 sm:grid-cols-2">
                {attributes.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 border-b border-line py-2.5 text-[0.95rem]">
                    <dt className="text-muted">{label}</dt>
                    <dd className="text-right font-semibold break-words">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {listing.description && (
            <section className="card p-5">
              <h2 className="mb-2 text-lg">Descriere</h2>
              <p className="leading-relaxed break-words whitespace-pre-line">{listing.description}</p>
            </section>
          )}

          {history.length > 1 && (
            <section className="card p-5">
              <h2 className="mb-2 flex items-center gap-2 text-lg">
                <History aria-hidden className="size-5 text-brand" /> Istoricul prețului
              </h2>
              <ol className="text-[0.95rem]">
                {history.map(({ at, price: value, currency }, index) => {
                  const current = index === history.length - 1;
                  return (
                    <li key={at} className={cx('flex justify-between py-2', current ? 'font-semibold' : 'border-b border-line text-muted')}>
                      <span>din {date(at)}</span>
                      {current ? <span>{price(value, currency)}</span> : <s>{price(value, currency)}</s>}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>

        <aside className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block">
          <div className="contents lg:sticky lg:top-20 lg:block lg:space-y-4">
            <section className="order-2 lg:rounded-card lg:border lg:border-line lg:bg-surface lg:p-5">
              <Summary listing={listing} />
            </section>
            <div className="order-3">
              <ListingActions listing={listing} hasPhone={profile?.has_phone ?? false} />
            </div>
            <section aria-label="Vânzător" className="card order-5 p-5">
              <Link href={`/vanzator/${listing.seller_id}`} className="flex items-center gap-3">
                <Avatar src={profile?.avatar_url} name={seller} className="size-13" />
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{seller}</span>
                  {reviews?.summary.average ? (
                    <span className="flex items-center gap-1.5 text-sm text-muted">
                      <Stars value={reviews.summary.average} />
                      {reviews.summary.average.toLocaleString('ro-RO')} ({number(reviews.summary.count)})
                    </span>
                  ) : (
                    <span className="text-sm text-muted">
                      {profile ? `Membru din ${monthYear(profile.member_since)}` : 'Vezi profilul'}
                    </span>
                  )}
                </span>
              </Link>
              {profile?.is_verified && <p className="mt-3 text-sm font-semibold text-brand">Identitate verificată</p>}
            </section>
            <a href={mapUrl} target="_blank" rel="noopener noreferrer nofollow" className="card order-6 flex items-center gap-3 p-5 hover:border-brand">
              <MapPin className="size-5 shrink-0 text-brand" />
              <span>
                <span className="block font-semibold">{location.city}</span>
                <span className="text-sm text-muted">Județul {location.county} · vezi pe hartă</span>
              </span>
            </a>
            <p className="order-7 px-1 text-sm text-muted">
              Plătești doar după ce vezi produsul.{' '}
              <Link href="/siguranta" className="link">
                Sfaturi de siguranță
              </Link>
            </p>
          </div>
        </aside>
      </div>

      {similar.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-4 text-xl sm:text-2xl">Anunțuri asemănătoare</h2>
          <ListingGrid listings={similar.slice(0, 8)} />
        </section>
      )}
      <RecentlyViewed except={listing.id} />
    </div>
  );
}

function Summary({ listing }: { listing: Listing }) {
  const { title, negotiable, status, created_at, views, favorites_count } = listing;
  return (
    <div>
      {status !== 'active' && (
        <p className="mb-3 inline-block rounded-full bg-ink px-3 py-1 text-sm font-bold text-bg">
          {status === 'sold' ? 'Vândut' : 'Expirat'}
        </p>
      )}
      <h1 className="text-2xl leading-tight break-words">{title}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <PriceTag amount={listing.price} currency={listing.currency} className="-ml-0.5 text-3xl" />
        {negotiable && <span className="text-sm font-semibold text-muted">negociabil</span>}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
        <li className="flex items-center gap-1.5">
          <CalendarDays aria-hidden className="size-4" /> <Ago value={created_at} />
        </li>
        <li className="flex items-center gap-1.5">
          <Eye aria-hidden className="size-4" /> {count(views, 'vizualizare', 'vizualizări')}
        </li>
        <li className="flex items-center gap-1.5">
          <Heart aria-hidden className="size-4" /> {count(favorites_count, 'salvare', 'salvări')}
        </li>
      </ul>
    </div>
  );
}
