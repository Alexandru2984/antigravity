import { BadgeCheck, MapPin } from 'lucide-react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FollowButton } from '@/components/follow-button';
import { ListingGrid } from '@/components/listing-card';
import { Pagination } from '@/components/pagination';
import { Reviews } from '@/components/reviews';
import { Avatar, Stars } from '@/components/ui';
import { count, monthYear, number, sellerName } from '@/lib/format';
import { getFollowers, getListings, getProfile, getSellerCard, PAGE_SIZE } from '@/lib/server';

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pagina?: string }>;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function read({ params }: Props) {
  const { id } = await params;
  const profile = UUID.test(id) ? await getProfile(id) : null;
  if (!profile) notFound();
  return profile;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const profile = await read(props);
  const name = sellerName(profile.display_name);
  return {
    title: `Anunțurile lui ${name}`,
    description: `${name} vinde pe PolyMarket din ${monthYear(profile.member_since)}. Vezi anunțurile și recenziile.`,
    alternates: { canonical: `/vanzator/${profile.id}` },
  };
}

export default async function SellerPage(props: Props) {
  const profile = await read(props);
  const page = Math.max(1, Number.parseInt((await props.searchParams).pagina ?? '1', 10) || 1);
  const [{ reviews }, followers, listings] = await Promise.all([
    getSellerCard(profile.id),
    getFollowers(profile.id),
    getListings(`seller_id=${profile.id}&limit=${PAGE_SIZE}&page=${page}`),
  ]);
  const name = sellerName(profile.display_name);
  return (
    <div className="page">
      <section className="card flex flex-wrap items-center gap-5 p-5 sm:p-7">
        <Avatar src={profile.avatar_url} name={name} className="size-20 text-3xl" />
        <div className="min-w-0 flex-1 basis-60">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl break-words">
            {name}
            {profile.is_verified && <BadgeCheck className="size-6 text-brand" aria-label="Identitate verificată" />}
          </h1>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {profile.location && (
              <span className="flex items-center gap-1">
                <MapPin aria-hidden className="size-4" /> {profile.location}
              </span>
            )}
            <span>Membru din {monthYear(profile.member_since)}</span>
            <span>{count(followers, 'urmăritor', 'urmăritori')}</span>
          </p>
          {reviews?.summary.average && (
            <p className="mt-1.5 flex items-center gap-2 text-sm">
              <Stars value={reviews.summary.average} />
              <a href="#recenzii" className="link">
                {reviews.summary.average.toLocaleString('ro-RO')} din {count(reviews.summary.count, 'recenzie', 'recenzii')}
              </a>
            </p>
          )}
        </div>
        <FollowButton sellerId={profile.id} />
        {profile.bio && <p className="w-full break-words whitespace-pre-line">{profile.bio}</p>}
      </section>

      <section className="mt-8">
        <h2 className="mb-4 text-xl">De vânzare acum ({number(listings.total)})</h2>
        {listings.data.length ? <ListingGrid listings={listings.data} /> : <p className="text-muted">Nu are anunțuri active.</p>}
        <Pagination page={page} pages={Math.ceil(listings.total / PAGE_SIZE)} href={(n) => `/vanzator/${profile.id}?pagina=${n}`} />
      </section>

      <section id="recenzii" className="card mt-8 p-5 sm:p-7">
        <h2 className="mb-4 text-xl">Recenzii</h2>
        <Reviews sellerId={profile.id} />
      </section>
    </div>
  );
}
