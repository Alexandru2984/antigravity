'use client';

import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { date, number } from '@/lib/format';

interface Point {
  day: string;
  value: number;
}

const WIDTH = 720;
const HEIGHT = 200;
const LEFT = 40;
const TOP = 12;
const BOTTOM = 24;

/** Rounds up to 1, 2 or 5 times a power of ten, so that ticks are clean. */
export function niceMax(value: number): number {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 4, 6, 8, 10].find((factor) => factor * power >= value) ?? 10;
  return step * power;
}

const shortDay = (day: string) => new Date(day).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** One column a day, with the exact numbers on hover, on arrow keys and in a table. */
export function Columns({ title, data }: { title: string; data: Point[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(0, ...data.map(({ value }) => value)));
  const plot = HEIGHT - TOP - BOTTOM;
  const band = (WIDTH - LEFT) / Math.max(1, data.length);
  const width = Math.min(24, Math.max(2, band - 2));
  const y = (value: number) => TOP + plot * (1 - value / max);
  const every = Math.ceil(data.length / 6);
  const point = active === null ? undefined : data[active];

  function onPointer(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * WIDTH - LEFT;
    const index = Math.floor(x / band);
    setActive(index >= 0 && index < data.length ? index : null);
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setActive((current) => Math.min(data.length - 1, Math.max(0, (current ?? (step > 0 ? -1 : data.length)) + step)));
  }

  return (
    <section className="card p-4 sm:p-5">
      <h2 className="text-lg">{title}</h2>
      <div className="relative mt-3">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="block h-52 w-full touch-pan-y"
          preserveAspectRatio="none"
          role="img"
          aria-label={`${title}. Numerele sunt în tabelul de mai jos.`}
          tabIndex={0}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
        >
          {[0, max / 2, max].map((tick) => (
            <line key={tick} x1={LEFT} x2={WIDTH} y1={y(tick)} y2={y(tick)} className="stroke-line" vectorEffect="non-scaling-stroke" />
          ))}
          {data.map(({ day, value }, index) => {
            if (value === 0) return null;
            const x = LEFT + index * band + (band - width) / 2;
            const radius = Math.min(4, width / 2, (plot * value) / max);
            return (
              <path
                key={day}
                d={`M${x} ${y(0)}V${y(value) + radius}Q${x} ${y(value)} ${x + radius} ${y(value)}H${x + width - radius}Q${x + width} ${y(value)} ${x + width} ${y(value) + radius}V${y(0)}Z`}
                className="fill-chart"
                opacity={active === null || active === index ? 1 : 0.45}
              />
            );
          })}
        </svg>
        {/* Text is laid over the drawing, so that it does not stretch with it. */}
        {[0, max / 2, max].map((tick) => (
          <span key={tick} aria-hidden className="pointer-events-none absolute left-0 -translate-y-1/2 text-xs text-muted tabular-nums" style={{ top: `${(y(tick) / HEIGHT) * 100}%` }}>
            {number(tick)}
          </span>
        ))}
        {data.map(({ day }, index) =>
          index % every === 0 ? (
            <span key={day} aria-hidden className="pointer-events-none absolute bottom-0 -translate-x-1/2 text-xs whitespace-nowrap text-muted" style={{ left: `${((LEFT + (index + 0.5) * band) / WIDTH) * 100}%` }}>
              {shortDay(day)}
            </span>
          ) : null,
        )}
        {point && active !== null && (
          <p
            role="status"
            className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-xl border border-line bg-surface px-3 py-1.5 text-center text-sm whitespace-nowrap shadow-card"
            style={{ left: `clamp(4rem, ${((LEFT + (active + 0.5) * band) / WIDTH) * 100}%, calc(100% - 4rem))` }}
          >
            <strong className="block text-base">{number(point.value)}</strong>
            <span className="text-muted">{date(point.day)}</span>
          </p>
        )}
      </div>
      <details className="mt-3 text-sm">
        <summary className="link inline-flex min-h-11 cursor-pointer items-center">Vezi ca tabel</summary>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full max-w-sm text-left">
            <thead className="text-muted">
              <tr>
                <th className="py-1.5 font-medium">Ziua</th>
                <th className="py-1.5 text-right font-medium">Număr</th>
              </tr>
            </thead>
            <tbody>
              {data.map(({ day, value }) => (
                <tr key={day} className="border-t border-line">
                  <th scope="row" className="py-1.5 font-normal">{date(day)}</th>
                  <td className="py-1.5 text-right tabular-nums">{number(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
