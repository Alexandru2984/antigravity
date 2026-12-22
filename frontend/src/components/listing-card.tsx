import { ImageOff, MapPin } from 'lucide-react';
import Link from '@/components/link';
import { CONDITIONS, listingPath } from '@/lib/format';
import type { Listing } from '@/lib/types';
import { FavoriteButton } from './favorite-button';
import { Ago, cx, PriceTag } from './ui';

export function ListingCard({ listing, eager = false }: { listing: Listing; eager?: boolean }) {
  const { title, price, currency, images, location, status, condition, created_at, price_history } = listing;
  const image = images[0];
  const before = price_history.at(-2); // The last one is the current price.
  const cheaper = before?.currency === currency && before.price > price;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-card border border-line bg-surface transition-shadow hover:shadow-card">
      <div className="relative aspect-[4/3] overflow-hidden bg-sunken">
        {image ? (
          <img
            src={image.thumbnail}
            srcSet={`${image.thumbnail} 320w, ${image.medium} 800w`}
            sizes="(min-width: 1024px) 17rem, (min-width: 640px) 33vw, 50vw"
            alt=""
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : undefined}
            className={cx(
              'size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]',
              status !== 'active' && 'opacity-50 grayscale',
            )}
          />
        ) : (
          <span className="flex size-full items-center justify-center text-muted">
            <ImageOff aria-hidden className="size-8" />
          </span>
        )}
        {status !== 'active' && (
          <span className="absolute top-3 left-3 rounded-full bg-ink px-3 py-1 text-xs font-bold text-bg">
            {status === 'sold' ? 'Vândut' : 'Expirat'}
          </span>
        )}
        <PriceTag amount={price} currency={currency} className="absolute bottom-2.5 left-2 text-base sm:text-lg" />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h3 className="line-clamp-2 font-sans text-[0.95rem] leading-snug font-semibold tracking-normal">
          <Link href={listingPath(listing)} className="after:absolute after:inset-0">
            {title}
          </Link>
        </h3>
        {cheaper && <p className="text-xs font-bold text-brand">Preț redus</p>}
        <p className="mt-auto flex items-center gap-1 pt-1 text-xs text-muted">
          <MapPin aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{location.city}</span>
        </p>
        <p className="text-xs text-muted">
          {condition && `${CONDITIONS[condition]} · `}
          <Ago value={created_at} />
        </p>
      </div>
      <FavoriteButton id={listing.id} className="absolute top-2 right-2" />
    </article>
  );
}

export function ListingGrid({ listings, eager = 0 }: { listings: Listing[]; eager?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
      {listings.map((listing, index) => (
        <li key={listing.id} className="grid">
          <ListingCard listing={listing} eager={index < eager} />
        </li>
      ))}
    </ul>
  );
}
