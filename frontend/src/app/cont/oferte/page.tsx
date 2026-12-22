import { Offers } from '@/components/offers';

export default async function OffersPage({ searchParams }: { searchParams: Promise<{ ca?: string }> }) {
  const role = (await searchParams).ca === 'vanzator' ? 'seller' : 'buyer';
  return <Offers key={role} role={role} />;
}
