'use client';

import { FlaskConical } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { errorText } from '@/lib/errors';
import { number } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useCatalog } from './catalog';
import { Alert, cx, Field } from './ui';

interface Node {
  name: string;
  language: string;
  description: string;
}
interface Report {
  service: string;
  status: 'online' | 'offline' | 'error';
  durationMs: number;
  data: Record<string, unknown>;
}

/** What each one does. The API describes them in English. */
const ABOUT: Record<string, string> = {
  'Haskell-Validator': 'Verifică anunțul față de contractul lui',
  'Prolog-Fraud': 'Caută semne de înșelătorie cu reguli logice',
  'Clojure-Rules': 'Notează calitatea anunțului',
  'Nim-Optimizer': 'Curăță textul și scoate cuvinte de căutare',
  'Julia-Stats': 'Compară prețul cu anunțurile active din categorie',
  'R-Regression': 'Trage o dreaptă printr-o scădere de 3% pe lună',
  'Python-ML': 'Spune ce s-ar potrivi alături',
  'COBOL-Ledger': 'Calculează TVA-ul, ca la bancă',
  'Assembly-Fibo': 'Calculează un număr Fibonacci din preț',
  'Zig-Crypto': 'Ia amprenta SHA-256 a anunțului',
  'Brainfuck-Crypt': 'Amestecă o sumă de control cu opt instrucțiuni',
  'Odin-Speed': 'Răspunde direct dintr-un socket TCP',
  'PHP-Legacy': 'Salută ca în 1995',
  'Swift-Mobile': 'Rulează departe de orice telefon',
  'Scala-Stream': 'Răspunde cu actori Pekko',
  'Lua-Customizer': 'Alege insigne și culori pentru anunț',
  'Elixir-Broker': 'Anunță publicarea; aici stă deoparte',
};
/** Says something only once an ad is really published. */
const IDLE = 'Elixir-Broker';

function show(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'da' : 'nu';
  if (typeof value === 'number') return value.toLocaleString('ro-RO');
  if (Array.isArray(value)) return value.map(show).join(', ') || '–';
  if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}: ${show(item)}`).join('; ');
  return value === null || value === '' ? '–' : String(value);
}

export function Lab({ enabled, nodes }: { enabled: boolean; nodes: Node[] }) {
  const { status } = useSession();
  const router = useRouter();
  const categories = useCatalog();
  const [reports, setReports] = useState<Map<string, Report> | null>(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status !== 'user') {
      router.push('/autentificare?spre=/laborator');
      return;
    }
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const answer = await api<{ durationMs: number; nodeReports: Report[] }>('/polyglot-mesh/transaction', {
        json: { title: form.get('title'), category: form.get('category'), price: Number(form.get('price')) },
      });
      setReports(new Map(answer.nodeReports.map((report) => [report.service, report])));
      setTotal(answer.durationMs);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const online = [...(reports?.values() ?? [])].filter((report) => report.status === 'online').length;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[20rem_1fr]">
      <form onSubmit={(event) => void run(event)} className="card space-y-4 p-5 lg:sticky lg:top-20">
        <Field id="lab-title" label="Titlu">
          {(field) => <input {...field} name="title" className="input" required minLength={3} maxLength={120} defaultValue="Bicicletă de oraș, revizuită" />}
        </Field>
        <Field id="lab-category" label="Categorie">
          {(field) => (
            <select {...field} name="category" className="input" defaultValue="sport">
              {categories.map(({ slug, name }) => (
                <option key={slug} value={slug}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field id="lab-price" label="Preț (lei)">
          {(field) => <input {...field} name="price" type="number" className="input" required min={1} max={1000000} defaultValue={850} />}
        </Field>
        <Alert>{error}</Alert>
        <button className="btn-tag w-full" disabled={busy || !enabled}>
          <FlaskConical className="size-5" /> {busy ? 'Se analizează…' : 'Trimite prin toate'}
        </button>
        {!enabled && <p className="text-sm text-muted">Laboratorul este oprit pe acest server.</p>}
        {reports && (
          <p role="status" className="text-sm">
            Au răspuns {number(online)} în {number(total)} ms.
          </p>
        )}
      </form>

      <ul className={cx('grid gap-3 transition-opacity sm:grid-cols-2 xl:grid-cols-3', busy && 'opacity-50')}>
        {nodes.map(({ name, language, description }) => {
          const report = reports?.get(name);
          return (
            <li key={name} className="card min-w-0 p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-lg">{language}</h2>
                {report && (
                  <span className={cx('text-sm', report.status === 'online' ? 'text-muted' : 'font-medium text-danger')}>
                    {report.status === 'online' ? `${number(report.durationMs)} ms` : 'nu răspunde'}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted">{ABOUT[name] ?? description}</p>
              {report?.status === 'online' && (
                <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                  {Object.entries(report.data).map(([key, value]) => (
                    <div key={key} className="flex gap-2">
                      <dt className="shrink-0 text-muted">{key.replaceAll('_', ' ')}</dt>
                      <dd className="min-w-0 flex-1 text-right font-medium break-words">{show(value)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {reports && !report && name === IDLE && <p className="mt-3 border-t border-line pt-3 text-sm text-muted">Nu a fost nevoie de el.</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
