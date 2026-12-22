import { Star, UserRound } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { ago, date, price } from '@/lib/format';
import type { Currency } from '@/lib/types';

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}

export function PriceTag(props: { amount: number; currency: Currency; className?: string }) {
  return <span className={cx('price-tag', props.className)}>{price(props.amount, props.currency)}</span>;
}

/** The text depends on the reader's clock, so the server's version may differ. */
export function Ago({ value }: { value: string }) {
  return (
    <time dateTime={value} title={date(value)} suppressHydrationWarning>
      {ago(value)}
    </time>
  );
}

export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cx('inline-flex', className)} role="img" aria-label={`${value} din 5 stele`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          aria-hidden
          className={cx('size-4', star <= Math.round(value) ? 'fill-tag text-tag' : 'text-line')}
        />
      ))}
    </span>
  );
}

export function Avatar({ src, name, className }: { src?: string | null; name: string; className?: string }) {
  const box = cx('size-11 shrink-0 rounded-full bg-brand-soft object-cover', className);
  if (src) return <img src={src} alt="" className={box} loading="lazy" />;
  const initial = name.trim().charAt(0).toUpperCase();
  return (
    <span aria-hidden className={cx(box, 'inline-flex items-center justify-center font-bold text-brand-strong')}>
      {initial || <UserRound className="size-5" />}
    </span>
  );
}

export function Empty(props: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-14 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong [&_svg]:size-7">
        {props.icon}
      </span>
      <h2 className="text-xl">{props.title}</h2>
      {props.children && <p className="text-muted">{props.children}</p>}
      {props.action && <div className="mt-2">{props.action}</div>}
    </div>
  );
}

export function Alert({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'brand' }) {
  if (!children) return null;
  const colors = tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand-strong';
  return (
    <p role={tone === 'danger' ? 'alert' : 'status'} className={cx('rounded-xl px-4 py-3 text-sm font-medium', colors)}>
      {children}
    </p>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode;
  id: string;
}

export function Field({ label, hint, error, children, id }: FieldProps) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        {label}
      </label>
      {children({ id, ...(error && { 'aria-invalid': true }), 'aria-describedby': describedBy })}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-sm text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('skeleton', className)} />;
}

export function Rows({ count = 4, className = 'h-24' }: { count?: number; className?: string }) {
  return (
    <div className="space-y-3" role="status" aria-label="Se încarcă">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className={className} />
      ))}
    </div>
  );
}

export function Title({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl sm:text-3xl">{children}</h1>
      {aside}
    </div>
  );
}

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cx('card p-4 sm:p-5', className)} {...props} />;
}
