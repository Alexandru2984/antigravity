'use client';

import { useMine } from '@/lib/api';
import type { Notification } from '@/lib/types';

/** Live updates refresh these; the interval covers a lost connection. */
const OPTIONS = { refreshInterval: 60_000 };

export function useUnread() {
  const { data: messages } = useMine<{ unread: number }>('/conversations/unread', OPTIONS);
  const { data: notifications } = useMine<{ data: Notification[]; unread: number }>('/notifications', OPTIONS);
  return { messages: messages?.unread ?? 0, notifications: notifications?.unread ?? 0 };
}
