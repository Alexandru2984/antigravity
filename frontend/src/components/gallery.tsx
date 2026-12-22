'use client';

import { ChevronLeft, ChevronRight, Expand, ImageOff, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ListingImage } from '@/lib/types';
import { cx } from './ui';

export function Gallery({ images, title }: { images: ListingImage[]; title: string }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const many = images.length > 1;

  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function show(next: number) {
    const target = (next + images.length) % images.length;
    setIndex(target);
    const element = strip.current;
    element?.scrollTo({ left: target * element.clientWidth, behavior: 'smooth' });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
  }

  if (images.length === 0) {
    return (
      <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-card bg-sunken text-muted">
        <ImageOff className="size-10" /> Fără poze
      </div>
    );
  }

  const arrow = 'absolute top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 shadow-sm md:inline-flex';
  const current = images[index];
  return (
    <section aria-label="Poze" className="-mx-4 sm:mx-0" onKeyDown={onKeyDown}>
      <div className="relative overflow-hidden bg-sunken sm:rounded-card">
        <div
          ref={strip}
          className="no-scrollbar flex aspect-[4/3] snap-x snap-mandatory overflow-x-auto"
          onScroll={({ currentTarget: { scrollLeft, clientWidth } }) => {
            const settled = scrollLeft / clientWidth;
            if (Math.abs(settled - Math.round(settled)) < 0.02) setIndex(Math.round(settled));
          }}
        >
          {images.map((image, i) => (
            <button key={image.key} type="button" onClick={() => setOpen(true)} className="size-full shrink-0 snap-center" aria-label={`Mărește poza ${i + 1} din ${images.length}`}>
              <img
                src={image.medium}
                srcSet={`${image.medium} 800w, ${image.url} 1600w`}
                sizes="(min-width: 1024px) 52rem, 100vw"
                alt={many ? `${title}, poza ${i + 1}` : title}
                loading={i === 0 ? 'eager' : 'lazy'}
                fetchPriority={i === 0 ? 'high' : undefined}
                className="size-full object-contain"
              />
            </button>
          ))}
        </div>
        {many && (
          <>
            <button type="button" className={cx(arrow, 'left-3')} onClick={() => show(index - 1)} aria-label="Poza anterioară">
              <ChevronLeft className="size-5" />
            </button>
            <button type="button" className={cx(arrow, 'right-3')} onClick={() => show(index + 1)} aria-label="Poza următoare">
              <ChevronRight className="size-5" />
            </button>
          </>
        )}
        <p className="pointer-events-none absolute right-3 bottom-3 flex items-center gap-1.5 rounded-full bg-ink/80 px-3 py-1 text-xs font-bold text-bg">
          <Expand aria-hidden className="size-3.5" /> {index + 1} / {images.length}
        </p>
      </div>
      {many && (
        <div className="no-scrollbar mt-2 hidden gap-2 overflow-x-auto p-1 sm:flex">
          {images.map((image, i) => (
            <button
              key={image.key}
              type="button"
              onClick={() => show(i)}
              aria-label={`Arată poza ${i + 1}`}
              aria-current={i === index ? 'true' : undefined}
              className={cx('size-18 shrink-0 overflow-hidden rounded-xl border-2', i === index ? 'border-brand' : 'border-transparent opacity-70 hover:opacity-100')}
            >
              <img src={image.thumbnail} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {open && current && (
        <dialog ref={dialog} aria-label={title} onClose={() => setOpen(false)} className="m-0 size-full max-h-none max-w-none bg-black text-white">
          <img src={current.url} alt={`${title}, poza ${index + 1}`} className="size-full object-contain" />
          <button type="button" autoFocus onClick={() => dialog.current?.close()} aria-label="Închide" className="absolute top-3 right-3 inline-flex size-12 items-center justify-center rounded-full bg-black/60">
            <X className="size-6" />
          </button>
          {many && (
            <div className="absolute inset-x-0 bottom-4 flex items-center justify-center gap-6">
              <button type="button" onClick={() => show(index - 1)} aria-label="Poza anterioară" className="inline-flex size-12 items-center justify-center rounded-full bg-black/60">
                <ChevronLeft className="size-6" />
              </button>
              <span className="font-bold tabular-nums">
                {index + 1} / {images.length}
              </span>
              <button type="button" onClick={() => show(index + 1)} aria-label="Poza următoare" className="inline-flex size-12 items-center justify-center rounded-full bg-black/60">
                <ChevronRight className="size-6" />
              </button>
            </div>
          )}
        </dialog>
      )}
    </section>
  );
}
