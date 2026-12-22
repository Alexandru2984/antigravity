'use client';

import { useState, type FormEvent } from 'react';
import { api, useMine } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { toast } from '@/lib/toast';
import type { Flag } from '@/lib/types';
import { Alert, Field, Rows, Title } from '../ui';

/** The banner shown on top of every page. */
export function Settings() {
  const { data, error } = useMine<{ data: Flag[] }>('/flags', { revalidateOnFocus: false });
  return (
    <>
      <Title>Setări</Title>
      {error ? <Alert>{errorText(error)}</Alert> : data ? <Banner flag={data.data.find(({ name }) => name === 'announcement')} /> : <Rows count={1} className="h-48" />}
    </>
  );
}

function Banner({ flag }: { flag?: Flag }) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailure(null);
    try {
      await api('/flags/announcement', {
        method: 'PUT',
        json: { enabled: form.get('enabled') === 'on', description: String(form.get('text')).trim() },
      });
      toast('Salvat. Apare pe site în cel mult un minut.');
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="card space-y-4 p-5">
      <Field id="banner-text" label="Mesaj pentru toți vizitatorii" hint="Apare pe o bandă deasupra fiecărei pagini">
        {(field) => <textarea {...field} name="text" className="input" rows={2} maxLength={300} defaultValue={flag?.description ?? ''} />}
      </Field>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" name="enabled" className="size-5 accent-brand" defaultChecked={flag?.enabled} /> Arată mesajul
      </label>
      <Alert>{failure}</Alert>
      <button className="btn-primary" disabled={busy}>
        Salvează
      </button>
    </form>
  );
}
