'use client';

import { useEffect } from 'react';
import { useSWRConfig } from 'swr';
import { useChannel, closeSockets } from '@/lib/socket';
import { startSession, useSession } from '@/lib/session';
import { toast } from '@/lib/toast';
import type { Notification } from '@/lib/types';
import { describeNotification } from './notification-text';

/** Restores the session after a page load and listens for live notifications. */
export function SessionStart() {
  const { user, status } = useSession();
  const { mutate } = useSWRConfig();

  useEffect(startSession, []);
  useEffect(() => {
    if (status === 'guest') closeSockets();
  }, [status]);

  useChannel('notifications', user ? `notifications:${user.id}` : null, {
    notification: (notification: Notification) => {
      const about = notification.type === 'message_received' ? '/conversations' : '/notifications';
      void mutate((key) => Array.isArray(key) && String(key[0]).startsWith(about));
      const open = window.location.pathname;
      if (notification.type === 'message_received' && open.startsWith('/mesaje')) return;
      toast(describeNotification(notification).text);
    },
  });
  return null;
}
