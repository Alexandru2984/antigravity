import type { Metadata } from 'next';
import Link from '@/components/link';
import { Title } from '@/components/ui';
import { SITE_NAME } from '@/lib/site';

export const metadata: Metadata = {
  title: `Despre ${SITE_NAME}`,
  description: `${SITE_NAME} este o piață de anunțuri gratuite, construită din servicii scrise în peste douăzeci de limbaje.`,
  alternates: { canonical: '/despre' },
};

export default function AboutPage() {
  return (
    <article className="page-narrow space-y-4 text-[1.05rem] leading-relaxed">
      <Title>Despre {SITE_NAME}</Title>
      <p>
        {SITE_NAME} este un loc unde oamenii își vând lucrurile direct între ei. Publicarea e gratuită și nu luăm comision
        din vânzările făcute față în față.
      </p>
      <h2 className="pt-2 text-xl">Ce poți face aici</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>publici un anunț cu până la 12 poze și îl reactivezi când expiră</li>
        <li>propui un preț și negociezi fără zeci de mesaje</li>
        <li>salvezi o căutare și afli primul când apare ceva potrivit</li>
        <li>vezi istoricul prețului și compari anunțurile între ele</li>
        <li>citești recenzii scrise doar de oameni care chiar au cumpărat</li>
      </ul>
      <h2 className="pt-2 text-xl">Ce știm despre tine</h2>
      <p>
        E-mailul tău nu apare nicăieri. Numărul de telefon îl văd doar utilizatorii conectați, dacă alegi să îl adaugi. Din
        poze ștergem automat locația și modelul telefonului. Când îți ștergi contul, dispar și anunțurile, mesajele și
        istoricul.
      </p>
      <h2 className="pt-2 text-xl">Cum e construit</h2>
      <p>
        În spate lucrează servicii scrise în Rust, Go, Elixir, Kotlin, Haskell, chiar și COBOL. Le poți vedea la treabă în{' '}
        <Link href="/laborator" className="link">
          laboratorul poliglot
        </Link>
        .
      </p>
    </article>
  );
}
