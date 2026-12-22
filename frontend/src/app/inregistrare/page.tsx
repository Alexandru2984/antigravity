import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth-form';
import { safeNext } from '@/lib/safe-next';

export const metadata: Metadata = { title: 'Creează cont gratuit', alternates: { canonical: '/inregistrare' } };

export default async function Page({ searchParams }: { searchParams: Promise<{ spre?: string | string[] }> }) {
  const { spre } = await searchParams;
  return <AuthForm mode="register" next={safeNext(spre)} />;
}
