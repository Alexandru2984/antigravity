import { SITE_NAME } from '@/lib/site';

/** The brand mark is the tag that prices are written on. */
export function Logo() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-xl font-extrabold tracking-tight">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <path d="M2 16 11 4h16a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H11z" fill="var(--c-tag)" />
        <circle cx="11" cy="16" r="2.6" fill="var(--c-on-tag)" />
        <path d="M18 11.5h6M18 16h6M18 20.5h4" stroke="var(--c-on-tag)" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span>{SITE_NAME}</span>
    </span>
  );
}
