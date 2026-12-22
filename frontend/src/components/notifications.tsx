'use client';

import { BellOff } from 'lucide-react';
import Link from '@/components/link';
import { useEffect } from 'react';
import { api, useMine } from '@/lib/api';
import { toastError } from '@/lib/toast';
import type { Notification } from '@/lib/types';
import { describeNotification } from './notification-text';
import { Ago, cx, Empty, Rows, Title } from './ui';

export function Notifications() {
  const { data, mutate } = useMine<{ data: Notification[]; unread: number }>('/notifications');
  const unread = data?.unread ?? 0;

  // They stay marked as new on the screen, but the badge is gone.
  useEffect(() => {
    if (unread === 0) return;
    api('/notifications/read', { method: 'POST' }).then(
      () => mutate((current) => current && { ...current, unread: 0 }, { revalidate: false }),
      () => undefined,
    );
  }, [unread, mutate]);

  async function clear() {
    try {
      await api('/notifications', { method: 'DELETE' });
      await mutate();
    } catch (error) {
      toastError(error);
    }
  }

  return (
    <div className="page-narrow">
      <Title
        aside={
          Boolean(data?.data.length) && (
            <button type="button" className="link min-h-11 text-sm" onClick={() => void clear()}>
              Șterge tot
            </button>
          )
        }
      >
        Notificări
      </Title>
      {!data ? (
        <Rows className="h-16" />
      ) : data.data.length === 0 ? (
        <Empty icon={<BellOff />} title="Nimic nou">
          Te anunțăm când scade un preț, primești o ofertă sau apare ceva ce cauți.
        </Empty>
      ) : (
        <ul className="space-y-2">
          {data.data.map((notification) => {
            const { text, href } = describeNotification(notification);
            return (
              <li key={notification.id}>
                <Link href={href} className={cx('card flex gap-3 p-4 hover:border-brand', !notification.read && 'border-brand bg-brand-soft')}>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words">{text}</span>
                    <span className="text-sm text-muted">
                      <Ago value={notification.created_at} />
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
