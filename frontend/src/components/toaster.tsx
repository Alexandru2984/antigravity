'use client';

import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { dismiss, useToasts } from '@/lib/toast';

export function Toaster() {
  const toasts = useToasts();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4 md:bottom-6"
    >
      {toasts.map(({ id, text, tone }) => (
        <div
          key={id}
          className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl bg-ink py-2 pr-1 pl-4 text-sm font-medium text-bg shadow-card"
        >
          {tone === 'ok' ? <CircleCheck className="size-5 shrink-0" /> : <CircleAlert className="size-5 shrink-0" />}
          <p className="flex-1 py-1.5">{text}</p>
          <button type="button" className="inline-flex size-10 items-center justify-center" onClick={() => dismiss(id)} aria-label="Închide mesajul">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
