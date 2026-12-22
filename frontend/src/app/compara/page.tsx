import type { Metadata } from 'next';
import { Comparison } from '@/components/comparison';

export const metadata: Metadata = {
  title: 'Compară anunțuri',
  description: 'Pune până la patru anunțuri unul lângă altul și vezi diferențele.',
  alternates: { canonical: '/compara' },
};

export default function ComparePage() {
  return <Comparison />;
}
