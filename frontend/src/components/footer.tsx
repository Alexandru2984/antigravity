'use client';

import Link from '@/components/link';
import { SITE_NAME } from '@/lib/site';
import { useCatalog } from './catalog';

const LINKS = [
  { href: '/siguranta', label: 'Cumpără și vinde în siguranță' },
  { href: '/despre', label: `Despre ${SITE_NAME}` },
  { href: '/laborator', label: 'Laboratorul poliglot' },
  { href: '/compara', label: 'Compară anunțuri' },
];

export function Footer() {
  const categories = useCatalog();
  return (
    <footer className="mt-12 border-t border-line bg-surface">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[2fr_1fr]">
        <nav aria-label="Categorii">
          <h2 className="mb-3 text-base">Categorii</h2>
          <ul className="grid grid-cols-2 gap-x-4 text-sm lg:grid-cols-3">
            {categories.map(({ slug, name }) => (
              <li key={slug}>
                <Link href={`/anunturi/${slug}`} className="inline-block py-1.5 text-muted hover:text-brand">
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Informații">
          <h2 className="mb-3 text-base">Informații</h2>
          <ul className="text-sm">
            {LINKS.map(({ href, label }) => (
              <li key={href}>
                <Link href={href} className="inline-block py-1.5 text-muted hover:text-brand">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <p className="mx-auto max-w-7xl px-4 pb-8 text-sm text-muted sm:px-6">
        {SITE_NAME} – anunțuri gratuite, direct între oameni.
      </p>
    </footer>
  );
}
