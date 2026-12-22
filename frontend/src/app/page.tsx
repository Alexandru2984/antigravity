import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/link';
import { CategoryIcon } from '@/components/catalog';
import { ForYou, RecentlyViewed } from '@/components/for-you';
import { ListingGrid } from '@/components/listing-card';
import { Empty } from '@/components/ui';
import { count, number } from '@/lib/format';
import { getCategories, getListings } from '@/lib/server';
import { JsonLd } from '@/components/json-ld';
import { SITE_NAME, siteUrl } from '@/lib/site';
import type { Listing } from '@/lib/types';

export const metadata: Metadata = { alternates: { canonical: '/' } };

function Section({ title, href, listings, eager }: { title: string; href: string; listings: Listing[]; eager?: number }) {
  if (listings.length === 0) return null;
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-end justify-between gap-4">
        <h2 className="text-xl sm:text-2xl">{title}</h2>
        <Link href={href} className="link inline-flex min-h-11 items-center gap-1 text-sm">
          Vezi toate <ArrowRight className="size-4" />
        </Link>
      </div>
      <ListingGrid listings={listings} eager={eager} />
    </section>
  );
}

export default async function Home() {
  const [categories, newest, popular] = await Promise.all([
    getCategories(),
    getListings('sort=newest&limit=12'),
    getListings('sort=popular&limit=8'),
  ]);
  return (
    <div className="page">
      <JsonLd
        data={{
          '@type': 'WebSite',
          name: SITE_NAME,
          url: siteUrl(),
          inLanguage: 'ro',
          potentialAction: {
            '@type': 'SearchAction',
            target: `${siteUrl()}/anunturi?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        }}
      />
      <section className="grid items-center gap-6 py-4 md:grid-cols-[1fr_auto] lg:py-8">
        <div>
          <h1 className="max-w-2xl text-3xl leading-[1.05] sm:text-5xl">Ce nu mai folosești tu caută altcineva.</h1>
          <p className="mt-3 max-w-xl text-lg text-muted">
            {newest.total > 0 ? `${count(newest.total, 'anunț activ', 'anunțuri active')}, direct de la oameni. ` : ''}
            Publici gratuit, în două minute.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/vinde" className="btn-tag">
            Pune un anunț
          </Link>
          <Link href="/anunturi" className="btn-quiet">
            Răsfoiește
          </Link>
        </div>
      </section>

      <nav aria-label="Categorii">
        {/* Two rows that slide sideways on phones, so that listings are in sight. */}
        <ul className="no-scrollbar -mx-4 grid snap-x scroll-px-4 auto-cols-[44%] grid-flow-col grid-rows-2 gap-2.5 overflow-x-auto px-4 sm:mx-0 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-3 sm:grid-rows-none sm:overflow-visible sm:px-0 lg:grid-cols-5">
          {categories.map(({ slug, name, count: listed }) => (
            <li key={slug} className="snap-start">
              <Link
                href={`/anunturi/${slug}`}
                className="card flex h-full items-center gap-3 p-3 transition-colors hover:border-brand hover:bg-brand-soft"
              >
                <CategoryIcon slug={slug} className="size-6 shrink-0 text-brand" />
                <span className="min-w-0 text-sm leading-tight font-semibold">
                  {name}
                  <span className="block pt-0.5 text-xs font-normal text-muted">{number(listed)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <ForYou />
      <Section title="Proaspăt adăugate" href="/anunturi" listings={newest.data} eager={4} />
      <RecentlyViewed />
      {newest.total > 12 && <Section title="Cele mai căutate" href="/anunturi" listings={popular.data} />}
      {newest.data.length === 0 && (
        <Empty
          icon={<CategoryIcon slug="" />}
          title="Încă nu e niciun anunț"
          action={
            <Link href="/vinde" className="btn-tag">
              Fii primul care vinde
            </Link>
          }
        />
      )}
    </div>
  );
}
