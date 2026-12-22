'use client';

import { MonitorSmartphone } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, useMine } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { forgetSession } from '@/lib/session';
import { toast, toastError } from '@/lib/toast';
import { LogoutButton } from './account-nav';
import { Ago, Alert, Field, Rows, Title } from './ui';

interface DeviceSession {
  id: string;
  user_agent: string | null;
  created_at: string;
  last_used_at?: string;
  current: boolean;
}

/** "Chrome pe Android" says more than the whole header. */
export function deviceName(userAgent: string | null): string {
  const agent = userAgent ?? '';
  const browser = [
    ['Edg', 'Edge'], ['OPR', 'Opera'], ['SamsungBrowser', 'Samsung Internet'], ['Firefox', 'Firefox'],
    ['Chrome', 'Chrome'], ['Safari', 'Safari'],
  ].find(([token]) => token && agent.includes(token))?.[1];
  const system = [
    ['Android', 'Android'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Windows', 'Windows'],
    ['Mac OS', 'Mac'], ['Linux', 'Linux'],
  ].find(([token]) => token && agent.includes(token))?.[1];
  if (!browser && !system) return 'Dispozitiv necunoscut';
  return [browser ?? 'Browser', system].filter(Boolean).join(' pe ');
}

export function Security() {
  const sessions = useMine<{ data: DeviceSession[] }>('/auth/sessions');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(true);
    setPasswordError(null);
    try {
      await api('/auth/password', {
        method: 'PUT',
        json: { current_password: form.get('current'), new_password: form.get('new') },
      });
      element.reset();
      toast('Parola a fost schimbată. Celelalte dispozitive au fost deconectate.');
      await sessions.mutate();
    } catch (error) {
      setPasswordError(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string | null) {
    try {
      await api(id ? `/auth/sessions/${id}` : '/auth/sessions', { method: 'DELETE' });
      await sessions.mutate();
    } catch (error) {
      toastError(error);
    }
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!window.confirm('Sigur ștergi contul? Dispar anunțurile, mesajele și profilul tău. Nu se poate reveni.')) return;
    setBusy(true);
    setDeleteError(null);
    try {
      await api('/auth/me', { method: 'DELETE', json: { password: form.get('password') } });
      toast('Contul a fost șters.');
      forgetSession();
    } catch (error) {
      setDeleteError(errorText(error));
      setBusy(false);
    }
  }

  const others = sessions.data?.data.some(({ current }) => !current);
  return (
    <div className="space-y-5">
      <Title aside={<LogoutButton />}>Securitate</Title>
      <section className="card p-5 sm:p-6">
        <h2 className="mb-4 text-lg">Schimbă parola</h2>
        <form onSubmit={(event) => void changePassword(event)} className="space-y-4">
          <Field id="current" label="Parola actuală">
            {(field) => <input {...field} name="current" type="password" className="input" autoComplete="current-password" required />}
          </Field>
          <Field id="new" label="Parola nouă" hint="Cel puțin 8 caractere">
            {(field) => <input {...field} name="new" type="password" className="input" autoComplete="new-password" required minLength={8} maxLength={72} />}
          </Field>
          <Alert>{passwordError}</Alert>
          <button className="btn-primary" disabled={busy}>
            Schimbă parola
          </button>
        </form>
      </section>

      <section className="card p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg">Dispozitive conectate</h2>
          {others && (
            <button type="button" className="link min-h-11 text-sm" onClick={() => void revoke(null)}>
              Deconectează-le pe celelalte
            </button>
          )}
        </div>
        {!sessions.data ? (
          <Rows count={2} className="h-14" />
        ) : (
          <ul className="divide-y divide-line">
            {sessions.data.data.map(({ id, user_agent, created_at, last_used_at, current }) => (
              <li key={id} className="flex items-center gap-3 py-3">
                <MonitorSmartphone aria-hidden className="size-5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{deviceName(user_agent)}</span>
                  <span className="text-sm text-muted">{current ? 'acest dispozitiv' : <Ago value={last_used_at ?? created_at} />}</span>
                </span>
                {!current && (
                  <button type="button" className="btn-quiet btn-small" onClick={() => void revoke(id)}>
                    Deconectează
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card border-danger p-5 sm:p-6">
        <h2 className="text-lg">Șterge contul</h2>
        <p className="mt-1 mb-4 text-muted">Ștergem anunțurile, mesajele, profilul și istoricul tău. Nu se poate reveni.</p>
        <form onSubmit={(event) => void deleteAccount(event)} className="space-y-4">
          <Field id="password" label="Parola ta">
            {(field) => <input {...field} name="password" type="password" className="input" autoComplete="current-password" required />}
          </Field>
          <Alert>{deleteError}</Alert>
          <button className="btn-danger" disabled={busy}>
            Șterge contul definitiv
          </button>
        </form>
      </section>
    </div>
  );
}
