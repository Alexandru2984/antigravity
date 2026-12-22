import { ChevronRight } from 'lucide-react';
import Link from '@/components/link';
import { siteUrl } from '@/lib/site';
import { JsonLd } from './json-ld';

export function Breadcrumbs({ items }: { items: { name: string; href: string }[] }) {
  const all = [{ name: 'Acasă', href: '/' }, ...items];
  return (
    <nav aria-label="Ești aici" className="no-scrollbar -mx-4 overflow-x-auto px-4">
      <JsonLd
        data={{
          '@type': 'BreadcrumbList',
          itemListElement: all.map(({ name, href }, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name,
            item: siteUrl() + href,
          })),
        }}
      />
      <ol className="flex items-center gap-1 text-sm whitespace-nowrap text-muted">
        {all.map(({ name, href }, index) => (
          <li key={href} className="flex items-center gap-1">
            {index > 0 && <ChevronRight aria-hidden className="size-3.5" />}
            <Link href={href} className="py-1.5 hover:text-brand">
              {name}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
