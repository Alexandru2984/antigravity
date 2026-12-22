import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth-form';
import { safeNext } from '@/lib/safe-next';

export const metadata: Metadata = { title: 'Intră în cont', alternates: { canonical: '/autentificare' } };

export default async function Page({ searchParams }: { searchParams: Promise<{ spre?: string | string[] }> }) {
  const { spre } = await searchParams;
  return <AuthForm mode="login" next={safeNext(spre)} />;
}
