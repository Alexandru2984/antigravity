'use client';

import { Eye, EyeOff } from 'lucide-react';
import Link from '@/components/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, errorText } from '@/lib/errors';
import { login, register, useSession } from '@/lib/session';
import { Alert, Field } from './ui';

export function AuthForm({ mode, next }: { mode: 'login' | 'register'; next: string }) {
  const { status } = useSession();
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<{ email?: string; password?: string }>({});
  const joining = mode === 'register';
  const other = `/${joining ? 'autentificare' : 'inregistrare'}${next === '/cont' ? '' : `?spre=${encodeURIComponent(next)}`}`;

  useEffect(() => {
    if (status === 'user') router.replace(next);
  }, [status, next, router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [email, password] = [String(form.get('email')).trim(), String(form.get('password'))];
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await (joining ? register : login)(email, password);
    } catch (failure) {
      const details = failure instanceof ApiError ? failure.details : undefined;
      if (details?.email || details?.password) {
        const taken = JSON.stringify(details.email ?? '').includes('taken');
        setFields({
          email: details.email ? (taken ? 'Există deja un cont cu acest e-mail.' : 'Adresa de e-mail nu este validă.') : undefined,
          password: details.password ? 'Alege o parolă mai greu de ghicit, de cel puțin 8 caractere.' : undefined,
        });
      } else {
        setError(errorText(failure));
      }
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <div className="card p-6 sm:p-8">
        <h1 className="text-2xl">{joining ? 'Fă-ți cont' : 'Bine ai revenit'}</h1>
        <p className="mt-1 mb-6 text-muted">
          {joining ? 'Gratuit. Doar un e-mail și o parolă.' : 'Intră ca să scrii vânzătorilor și să publici anunțuri.'}
        </p>
        <form method="post" onSubmit={(event) => void onSubmit(event)} className="space-y-4">
          <Field id="email" label="E-mail" error={fields.email}>
            {(field) => <input {...field} name="email" type="email" className="input" autoComplete="email" required maxLength={160} />}
          </Field>
          <Field id="password" label="Parolă" error={fields.password} hint={joining ? 'Cel puțin 8 caractere. O propoziție scurtă e ideală.' : undefined}>
            {(field) => (
              <div className="relative">
                <input
                  {...field}
                  name="password"
                  type={visible ? 'text' : 'password'}
                  className="input pr-12"
                  autoComplete={joining ? 'new-password' : 'current-password'}
                  required
                  minLength={joining ? 8 : undefined}
                  maxLength={72}
                />
                <button type="button" className="absolute top-0 right-0 flex size-11 items-center justify-center text-muted" onClick={() => setVisible(!visible)} aria-pressed={visible} aria-label="Arată parola">
                  {visible ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
                </button>
              </div>
            )}
          </Field>
          <Alert>{error}</Alert>
          <button className="btn-primary w-full" disabled={busy || status === 'loading'}>
            {joining ? 'Creează contul' : 'Intră în cont'}
          </button>
        </form>
        <p className="mt-6 text-center text-sm">
          {joining ? 'Ai deja cont?' : 'Nu ai cont?'}{' '}
          <Link href={other} className="link">
            {joining ? 'Intră aici' : 'Fă-ți unul acum'}
          </Link>
        </p>
      </div>
    </div>
  );
}
