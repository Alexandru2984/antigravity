import type { MetadataRoute } from 'next';
import { listingPath } from '@/lib/format';
import { getCategories, getListings } from '@/lib/server';
import { siteUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** The newest thousand listings; older ones are linked from the category pages. */
const PAGES = 10;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = siteUrl();
  const categories = await getCategories();
  const listings = [];
  for (let page = 1; page <= PAGES; page++) {
    const { data, has_next } = await getListings(`sort=newest&limit=100&page=${page}`);
    listings.push(...data);
    if (!has_next) break;
  }
  return [
    ...['', '/anunturi', '/vinde', '/siguranta', '/despre', '/laborator'].map((path) => ({ url: site + path })),
    ...categories.flatMap(({ slug, subcategories }) => [
      { url: `${site}/anunturi/${slug}` },
      ...subcategories.map((sub) => ({ url: `${site}/anunturi/${slug}/${sub.slug}` })),
    ]),
    ...listings.map((listing) => ({
      url: site + listingPath(listing),
      lastModified: listing.updated_at,
      images: listing.images.slice(0, 1).map(({ url }) => site + url),
    })),
  ];
}
