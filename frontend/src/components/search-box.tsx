'use client';

import { Search, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useApi } from '@/lib/api';
import { browsePath, parseBrowse } from '@/lib/filters';
import { cx } from './ui';

export function SearchBox({ large = false }: { large?: boolean }) {
  return (
    <Suspense fallback={<div className={large ? 'h-14' : 'h-11'} />}>
      <SearchField large={large} />
    </Suspense>
  );
}

function SearchField({ large }: { large: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const path = usePathname();
  const query = path.startsWith('/anunturi') ? (params.get('q') ?? '') : '';
  const [text, setText] = useState(query);
  const [shownQuery, setShownQuery] = useState(query);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Follows the address when it changes, without losing what is being typed.
  if (query !== shownQuery) {
    setShownQuery(query);
    setText(query);
  }

  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text.trim()), 180);
    return () => clearTimeout(timer);
  }, [text]);
  const prefix = useDeferredValue(settled);
  const { data } = useApi<{ data: string[] }>(
    open && prefix.length >= 2 ? `/search/suggest?q=${encodeURIComponent(prefix.slice(0, 60))}` : null,
    { keepPreviousData: true, shouldRetryOnError: false },
  );
  const suggestions = open && text.trim().length >= 2 ? (data?.data ?? []) : [];

  function go(q: string) {
    setText(q);
    setOpen(false);
    setActive(-1);
    input.current?.blur();
    // A new text keeps the category and the other filters of the current page.
    const here = path.startsWith('/anunturi')
      ? parseBrowse(path.split('/').slice(2), Object.fromEntries(params))
      : {};
    router.push(browsePath({ ...here, q: q.trim() || null, page: 1, sort: undefined }));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') setOpen(false);
    if (suggestions.length === 0 || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    // -1 is the text itself.
    const places = suggestions.length + 1;
    setActive(((active + 1 + step + places) % places) - 1);
  }

  return (
    <form
      role="search"
      className="relative"
      action="/anunturi"
      onSubmit={(event) => {
        event.preventDefault();
        go(suggestions[active] ?? text);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Search aria-hidden className={cx('absolute left-4 size-5 text-muted', large ? 'top-4.5' : 'top-3')} />
      <input
        ref={input}
        name="q"
        type="search"
        enterKeyHint="search"
        maxLength={100}
        value={text}
        placeholder="Caută telefon, bicicletă, apartament…"
        aria-label="Caută în anunțuri"
        role="combobox"
        aria-expanded={suggestions.length > 0}
        aria-controls={listId}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        onChange={(event) => {
          setText(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className={cx(
          'w-full rounded-full border border-transparent bg-sunken pr-12 pl-11.5 text-base placeholder:text-muted focus:border-brand focus:bg-surface focus:outline-none [&::-webkit-search-cancel-button]:hidden',
          large ? 'h-14' : 'h-11',
        )}
      />
      {text && (
        <button
          type="button"
          aria-label="Șterge textul"
          className={cx('absolute right-1 inline-flex size-10 items-center justify-center text-muted', large ? 'top-2' : 'top-0.5')}
          onClick={() => {
            setText('');
            input.current?.focus();
          }}
        >
          <X className="size-4" />
        </button>
      )}
      <ul
        id={listId}
        role="listbox"
        aria-label="Sugestii"
        hidden={suggestions.length === 0}
        className="card absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden py-1.5 shadow-card"
      >
        {suggestions.map((suggestion, index) => (
          <li
            key={suggestion}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === active}
            // Before the input loses its focus, which closes the list.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => go(suggestion)}
            className={cx(
              'flex min-h-11 cursor-pointer items-center gap-3 px-4 text-[0.95rem]',
              index === active ? 'bg-brand-soft' : 'hover:bg-sunken',
            )}
          >
            <Search aria-hidden className="size-4 text-muted" /> <span className="truncate">{suggestion}</span>
          </li>
        ))}
      </ul>
    </form>
  );
}
