'use client';

import { Heart } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useSWRConfig } from 'swr';
import { api, useMine } from '@/lib/api';
import { useSession } from '@/lib/session';
import { toast, toastError } from '@/lib/toast';
import { cx } from './ui';

export const useFavoriteIds = () => useMine<{ data: string[] }>('/listings/favorites/ids');

export function FavoriteButton({ id, className, wide }: { id: string; className?: string; wide?: boolean }) {
  const { user } = useSession();
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const favorites = useFavoriteIds();
  const saved = favorites.data?.data.includes(id) ?? false;

  async function toggle() {
    if (!user) {
      router.push(`/autentificare?spre=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    const change = (current?: { data: string[] }) => {
      const others = (current?.data ?? []).filter((other) => other !== id);
      return { data: saved ? others : [...others, id] };
    };
    const send = async (current?: { data: string[] }) => {
      await api(`/listings/${id}/favorite`, { method: saved ? 'DELETE' : 'PUT' });
      return change(current);
    };
    try {
      await favorites.mutate(send, { optimisticData: change, rollbackOnError: true, revalidate: false });
      if (!saved) toast('Salvat la favorite. Te anunțăm dacă scade prețul.');
      void mutate((key) => Array.isArray(key) && String(key[0]).startsWith('/listings/favorites?'));
    } catch (error) {
      toastError(error);
    }
  }

  const icon = <Heart className={cx('size-5', saved && 'fill-danger text-danger')} />;
  if (wide) {
    return (
      <button type="button" className="btn-quiet flex-1" aria-pressed={saved} onClick={() => void toggle()}>
        {icon} {saved ? 'Salvat' : 'Salvează'}
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? 'Scoate de la favorite' : 'Adaugă la favorite'}
      onClick={() => void toggle()}
      className={cx('inline-flex size-10 items-center justify-center rounded-full bg-surface/90 text-ink shadow-sm hover:bg-surface', className)}
    >
      {icon}
    </button>
  );
}
