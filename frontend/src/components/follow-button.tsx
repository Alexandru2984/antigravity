'use client';

import { UserRoundCheck, UserRoundPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useMine } from '@/lib/api';
import { useSession } from '@/lib/session';
import { toast, toastError } from '@/lib/toast';

export const useFollowing = () => useMine<{ data: string[] }>('/feed/following');

export function FollowButton({ sellerId }: { sellerId: string }) {
  const { user } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const { data, mutate } = useFollowing();
  const following = data?.data.includes(sellerId) ?? false;
  if (user?.id === sellerId) return null;

  async function toggle() {
    if (!user) {
      router.push(`/autentificare?spre=/vanzator/${sellerId}`);
      return;
    }
    setBusy(true);
    try {
      await api(`/feed/follow/${sellerId}`, { method: following ? 'DELETE' : 'POST' });
      await mutate();
      if (!following) toast('Te anunțăm când publică ceva nou.');
      router.refresh();
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className={following ? 'btn-quiet' : 'btn-primary'} aria-pressed={following} disabled={busy} onClick={() => void toggle()}>
      {following ? <UserRoundCheck className="size-5" /> : <UserRoundPlus className="size-5" />}
      {following ? 'Urmărești' : 'Urmărește'}
    </button>
  );
}
