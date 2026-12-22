'use client';

import { ArrowLeft, Check, CheckCheck, SearchX, SendHorizontal } from 'lucide-react';
import Link from '@/components/link';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useSWRConfig } from 'swr';
import { api, useMine } from '@/lib/api';
import { date, sellerName, time } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useChannel } from '@/lib/socket';
import { toastError } from '@/lib/toast';
import type { Conversation, Message } from '@/lib/types';
import { useProfiles } from './reviews';
import { cx, Empty, Rows } from './ui';

interface MessagePage {
  data: Message[];
  has_more: boolean;
}

/** Newest first, each message once, whichever way it arrived. */
export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  const byId = new Map([...current, ...incoming].map((message) => [message.id, message]));
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

export function Chat({ id }: { id: string }) {
  const { user } = useSession();
  const { mutate: mutateAll } = useSWRConfig();
  const conversation = useMine<Conversation>(`/conversations/${id}`);
  const { data, error, mutate } = useMine<MessagePage>(`/conversations/${id}/messages`, {
    refreshInterval: 60_000,
  });
  const [older, setOlder] = useState<MessagePage | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const end = useRef<HTMLDivElement>(null);

  const other = conversation.data?.other_user_id;
  const profile = useProfiles(other ? [other] : []).get(other ?? '');
  const messages = mergeMessages(older?.data ?? [], data?.data ?? []);
  const newest = messages[0];
  const hasMore = older ? older.has_more : (data?.has_more ?? false);

  const refreshLists = () =>
    void mutateAll((key) => Array.isArray(key) && /^\/conversations(\?|\/unread|$)/.test(String(key[0])));

  const push = useChannel('chat', `conversation:${id}`, {
    new_message: (message: Message) => {
      if (message.sender_id !== user?.id) setTyping(false);
      void mutate((page) => page && { ...page, data: mergeMessages(page.data, [message]) }, { revalidate: false });
    },
    read: ({ user_id }: { user_id: string }) => {
      if (user_id === user?.id) return;
      const read = (list: Message[]) => list.map((message) => (message.sender_id === user?.id ? { ...message, read: true } : message));
      void mutate((page) => page && { ...page, data: read(page.data) }, { revalidate: false });
      setOlder((page) => page && { ...page, data: read(page.data) });
    },
    typing: () => {
      setTyping(true);
      clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 3000);
    },
  });

  useEffect(() => () => clearTimeout(typingTimer.current), []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [newest?.id, typing]);

  // Whatever is on the screen counts as read.
  const unreadId = newest && newest.sender_id !== user?.id && !newest.read ? newest.id : null;
  useEffect(() => {
    if (!unreadId) return;
    const markRead = () => {
      if (document.visibilityState !== 'visible') return;
      api(`/conversations/${id}/read`, { method: 'POST' }).then(refreshLists, () => undefined);
    };
    markRead();
    document.addEventListener('visibilitychange', markRead);
    return () => document.removeEventListener('visibilitychange', markRead);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, unreadId]);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const message = await api<Message>(`/conversations/${id}/messages`, { json: { body } });
      setText('');
      await mutate((page) => page && { ...page, data: mergeMessages(page.data, [message]) }, { revalidate: false });
      refreshLists();
    } catch (failure) {
      toastError(failure);
    } finally {
      setSending(false);
    }
  }

  async function loadOlder() {
    const last = messages.at(-1);
    if (!last) return;
    try {
      const page = await api<MessagePage>(`/conversations/${id}/messages?before=${last.id}`);
      setOlder((current) => ({ data: mergeMessages(current?.data ?? [], page.data), has_more: page.has_more }));
    } catch (failure) {
      toastError(failure);
    }
  }

  async function toggleBlock() {
    const blocked = conversation.data?.blocked;
    if (!blocked && !window.confirm('Îl blochezi? Nu îți va mai putea scrie.')) return;
    try {
      await api(`/conversations/${id}/block`, { method: blocked ? 'DELETE' : 'PUT' });
      await conversation.mutate();
    } catch (failure) {
      toastError(failure);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    // On phones Enter makes a new line, as people expect there.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;
    event.preventDefault();
    void send();
  }

  if (error || conversation.error) {
    return (
      <Empty icon={<SearchX />} title="Nu am găsit conversația">
        <Link href="/mesaje" className="link">
          Înapoi la mesaje
        </Link>
      </Empty>
    );
  }
  if (!conversation.data || !data) return <div className="p-4"><Rows /></div>;

  const { listing, blocked } = conversation.data;
  const name = sellerName(profile?.display_name);
  return (
    <section
      aria-label={`Conversație cu ${name}`}
      className="flex h-[calc(100dvh-11rem-env(safe-area-inset-bottom))] flex-col bg-surface md:h-[calc(100dvh-8rem)] md:rounded-card md:border md:border-line"
    >
      <header className="flex items-center gap-2 border-b border-line p-2.5">
        <Link href="/mesaje" className="icon-btn lg:hidden" aria-label="Înapoi la mesaje">
          <ArrowLeft className="size-5" />
        </Link>
        <img src={listing.image ?? '/icon.svg'} alt="" className="size-11 rounded-xl bg-sunken object-cover" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-sans text-base font-semibold tracking-normal">
            <Link href={`/vanzator/${other}`}>{name}</Link>
          </h1>
          <Link href={`/anunt/${listing.id}`} className="block truncate text-sm text-muted hover:text-brand">
            {listing.title}
          </Link>
        </div>
        <button type="button" className="min-h-11 px-3 text-sm font-medium text-muted hover:text-ink" onClick={() => void toggleBlock()}>
          {blocked ? 'Deblochează' : 'Blochează'}
        </button>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain p-4" role="log" aria-label="Mesaje">
        {hasMore && (
          <button type="button" className="chip mx-auto mb-4 flex" onClick={() => void loadOlder()}>
            Mesaje mai vechi
          </button>
        )}
        <ol className="space-y-1.5">
          {[...messages].reverse().map((message, index, all) => {
            const mine = message.sender_id === user?.id;
            const day = date(message.created_at);
            const previous = all[index - 1];
            const newDay = !previous || date(previous.created_at) !== day;
            return (
              <li key={message.id}>
                {newDay && <p className="py-3 text-center text-xs font-semibold text-muted">{day}</p>}
                <div className={cx('flex', mine && 'justify-end')}>
                  <div className={cx('max-w-[80%] rounded-2xl px-3.5 py-2 break-words whitespace-pre-line', mine ? 'rounded-br-md bg-brand text-on-brand' : 'rounded-bl-md bg-sunken')}>
                    {message.body}
                    <span className={cx('float-right mt-1.5 ml-2 inline-flex items-center gap-1 text-xs leading-4', mine ? 'opacity-80' : 'text-muted')}>
                      {time(message.created_at)}
                      {mine && (message.read ? <CheckCheck className="size-3.5" aria-label="Citit" /> : <Check className="size-3.5" aria-label="Trimis" />)}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <p className="h-6 pt-1 text-sm text-muted" aria-live="polite">
          {typing && `${name} scrie…`}
        </p>
        <div ref={end} />
      </div>

      <form onSubmit={(event) => void send(event)} className="flex items-end gap-2 border-t border-line p-2.5">
        <textarea
          className="input max-h-32 min-h-11 resize-none [field-sizing:content]"
          rows={1}
          maxLength={2000}
          value={text}
          disabled={blocked}
          placeholder={blocked ? 'Ai blocat această persoană' : 'Scrie un mesaj…'}
          aria-label="Mesaj"
          onKeyDown={onKeyDown}
          onChange={(event) => {
            setText(event.target.value);
            push.current('typing');
          }}
        />
        <button className="btn-primary size-11 px-0" disabled={sending || blocked || !text.trim()} aria-label="Trimite">
          <SendHorizontal className="size-5" />
        </button>
      </form>
    </section>
  );
}
