'use client';

import { Scale } from 'lucide-react';
import Link from '@/components/link';
import { usePathname } from 'next/navigation';
import { count } from '@/lib/format';
import { useCompared } from '@/lib/local';

export function CompareBar() {
  const compared = useCompared();
  const path = usePathname();
  if (compared.length < 2 || path === '/compara') return null;
  return (
    <Link
      href="/compara"
      className="btn-primary fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 shadow-card md:right-6 md:bottom-6"
    >
      <Scale className="size-5" /> Compară {count(compared.length, 'anunț', 'anunțuri')}
    </Link>
  );
}
