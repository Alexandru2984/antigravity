'use client';

import { Camera } from 'lucide-react';
import Link from '@/components/link';
import { useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { ApiError, errorText } from '@/lib/errors';
import { ACCEPTED, uploadImage } from '@/lib/images';
import { useSession } from '@/lib/session';
import { toast, toastError } from '@/lib/toast';
import { useMyProfile, type MyProfile } from './my-profile';
import { Alert, Avatar, Field, Rows, Title } from './ui';

export function ProfileForm() {
  const { user } = useSession();
  const { data, mutate } = useMyProfile();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string[]>([]);

  async function save(change: Record<string, string | null>) {
    setBusy(true);
    setError(null);
    setWrong([]);
    try {
      await mutate(await api<MyProfile>('/me/profile', { method: 'PUT', json: change }), { revalidate: false });
      toast('Profil salvat.');
    } catch (failure) {
      setError(errorText(failure));
      if (failure instanceof ApiError) setWrong(Object.keys(failure.details ?? {}));
    } finally {
      setBusy(false);
    }
  }

  async function changePicture(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const { thumbnail } = await uploadImage(file);
      await save({ avatar_url: thumbnail });
    } catch (failure) {
      toastError(failure);
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save(Object.fromEntries(['display_name', 'location', 'phone', 'bio'].map((name) => [name, String(form.get(name)).trim() || null])));
  }

  if (!data) return <Rows />;
  const { profile, phone } = data;
  const invalid = (name: string, text: string) => (wrong.includes(name) ? text : undefined);
  return (
    <>
      <Title
        aside={
          <Link href={`/vanzator/${user?.id}`} className="link text-sm">
            Cum îl văd ceilalți
          </Link>
        }
      >
        Profilul meu
      </Title>
      <div className="card p-5 sm:p-6">
        <div className="mb-6 flex items-center gap-4">
          <Avatar src={profile.avatar_url} name={profile.display_name ?? user?.email ?? ''} className="size-20 text-2xl" />
          <button type="button" className="btn-quiet btn-small" disabled={busy} onClick={() => picker.current?.click()}>
            <Camera className="size-4" /> Schimbă poza
          </button>
          <input ref={picker} type="file" accept={ACCEPTED} hidden onChange={(event) => void changePicture(event.target.files?.[0])} />
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field id="display_name" label="Nume" hint="Așa te văd cumpărătorii și vânzătorii" error={invalid('display_name', 'Numele are între 2 și 60 de caractere.')}>
            {(field) => <input {...field} name="display_name" className="input" minLength={2} maxLength={60} autoComplete="name" defaultValue={profile.display_name ?? ''} />}
          </Field>
          <Field id="location" label="Localitate" error={invalid('location', 'Localitatea este prea lungă.')}>
            {(field) => <input {...field} name="location" className="input" maxLength={100} autoComplete="address-level2" defaultValue={profile.location ?? ''} />}
          </Field>
          <Field id="phone" label="Telefon" hint="Îl văd doar utilizatorii conectați, când apasă „Arată telefonul”" error={invalid('phone', 'Scrie un număr valid, de exemplu 0712 345 678.')}>
            {(field) => <input {...field} name="phone" type="tel" className="input" maxLength={20} autoComplete="tel" defaultValue={phone ?? ''} />}
          </Field>
          <Field id="bio" label="Despre mine" error={invalid('bio', 'Descrierea este prea lungă.')}>
            {(field) => <textarea {...field} name="bio" className="input min-h-28" maxLength={1000} defaultValue={profile.bio ?? ''} />}
          </Field>
          <Alert>{error}</Alert>
          <button className="btn-primary" disabled={busy}>
            Salvează
          </button>
        </form>
      </div>
    </>
  );
}
