import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from '@/components/link';

/** First, last and the neighbours of the current page. */
export function pageNumbers(page: number, pages: number): (number | null)[] {
  const wanted = [1, page - 1, page, page + 1, pages].filter((n) => n >= 1 && n <= pages);
  const sorted = [...new Set(wanted)].sort((a, b) => a - b);
  return sorted.flatMap((n, index) => {
    const previous = sorted[index - 1];
    return previous && n - previous > 1 ? [null, n] : [n];
  });
}

export function Pagination({ page, pages, href }: { page: number; pages: number; href: (page: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pagini" className="mt-8 flex items-center justify-center gap-1">
      {page > 1 && (
        <Link href={href(page - 1)} rel="prev" className="icon-btn" aria-label="Pagina anterioară">
          <ChevronLeft className="size-5" />
        </Link>
      )}
      {pageNumbers(page, pages).map((n, index) =>
        n === null ? (
          <span key={`gap-${index}`} className="px-1 text-muted">
            …
          </span>
        ) : (
          <Link
            key={n}
            href={href(n)}
            aria-label={`Pagina ${n}`}
            aria-current={n === page ? 'page' : undefined}
            className="inline-flex size-11 items-center justify-center rounded-full font-semibold hover:bg-sunken aria-[current]:bg-brand aria-[current]:text-on-brand"
          >
            {n}
          </Link>
        ),
      )}
      {page < pages && (
        <Link href={href(page + 1)} rel="next" className="icon-btn" aria-label="Pagina următoare">
          <ChevronRight className="size-5" />
        </Link>
      )}
    </nav>
  );
}
