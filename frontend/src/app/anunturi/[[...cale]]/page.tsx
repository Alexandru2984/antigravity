import { SearchX } from 'lucide-react';
import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { ActiveFilters, FilterPanel, FilterSheet, SortMenu } from '@/components/filters';
import { ListingGrid } from '@/components/listing-card';
import { Pagination } from '@/components/pagination';
import { SaveSearch } from '@/components/save-search';
import { Empty } from '@/components/ui';
import { browsePath, parseBrowse, type Browse } from '@/lib/filters';
import { count } from '@/lib/format';
import { getCategories, PAGE_SIZE, search } from '@/lib/server';
import type { Category } from '@/lib/types';

interface Props {
  params: Promise<{ cale?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

async function read({ params, searchParams }: Props) {
  const [{ cale = [] }, query, categories] = await Promise.all([params, searchParams, getCategories()]);
  const browse = parseBrowse(cale, query);
  const category = categories.find(({ slug }) => slug === browse.category);
  const subcategory = category?.subcategories.find(({ slug }) => slug === browse.subcategory);
  // Without a catalog (the API is down) nothing can be said about the address.
  const unknown = categories.length > 0 && ((browse.category && !category) || (browse.subcategory && !subcategory));
  if (cale.length > 2 || unknown) notFound();
  return { browse, category, subcategory };
}

function heading(browse: Browse, category?: Category, subcategory?: { name: string }) {
  const what = subcategory?.name ?? category?.name;
  const place = browse.county ? ` în ${browse.county}` : '';
  if (browse.q) return `„${browse.q}”${what ? ` în ${what}` : ''}${place}`;
  return `${what ?? 'Toate anunțurile'}${place}`;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { browse, category, subcategory } = await read(props);
  const { q, county, page } = browse;
  const title = heading(browse, category, subcategory);
  const filtered = Boolean(q || browse.condition || browse.min_price || browse.max_price || browse.near);
  return {
    title: page > 1 ? `${title} – pagina ${page}` : title,
    description: `Anunțuri ${title}: prețuri, poze și contact direct cu vânzătorul. Fără comisioane.`,
    alternates: {
      canonical: browsePath({ category: browse.category, subcategory: browse.subcategory, county, page }),
    },
    // Endless filter combinations are of no use in search engines.
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function BrowsePage(props: Props) {
  const { browse, category, subcategory } = await read(props);
  const found = await search(browse);
  const title = heading(browse, category, subcategory);
  return (
    <div className="page">
      <Breadcrumbs
        items={[
          { name: 'Anunțuri', href: '/anunturi' },
          ...(category ? [{ name: category.name, href: `/anunturi/${category.slug}` }] : []),
          ...(category && subcategory
            ? [{ name: subcategory.name, href: `/anunturi/${category.slug}/${subcategory.slug}` }]
            : []),
        ]}
      />
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl break-words sm:text-3xl">{title}</h1>
          <p className="mt-1 text-muted">{count(found.total, 'anunț', 'anunțuri')}</p>
        </div>
        <SaveSearch browse={browse} name={title.replace(/[„”]/g, '')} />
      </div>

      <div className="mt-4 lg:grid lg:grid-cols-[16.5rem_1fr] lg:gap-8">
        <aside aria-label="Filtre" className="hidden lg:block">
          <div className="card sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto p-4">
            <FilterPanel browse={browse} facets={found.facets} />
          </div>
        </aside>
        <div className="min-w-0">
          <div className="mb-4 flex items-center gap-2">
            <FilterSheet browse={browse} facets={found.facets} />
            <SortMenu browse={browse} />
          </div>
          <ActiveFilters browse={browse} />
          {found.data.length > 0 ? (
            <>
              <ListingGrid listings={found.data} eager={4} />
              <Pagination
                page={browse.page}
                pages={Math.ceil(found.total / PAGE_SIZE)}
                href={(page) => browsePath({ ...browse, page })}
              />
            </>
          ) : (
            <Empty
              icon={<SearchX />}
              title="Nu am găsit nimic"
              action={
                <Link href="/anunturi" className="btn-quiet">
                  Vezi toate anunțurile
                </Link>
              }
            >
              Scoate din filtre sau salvează căutarea: te anunțăm imediat ce apare ceva potrivit.
            </Empty>
          )}
        </div>
      </div>
    </div>
  );
}
