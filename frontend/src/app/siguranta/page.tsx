import type { Metadata } from 'next';
import { Title } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Cumpără și vinde în siguranță',
  description: 'Cum recunoști o înșelătorie, cum te întâlnești cu vânzătorul și ce să nu trimiți niciodată.',
  alternates: { canonical: '/siguranta' },
};

const RULES = [
  { title: 'Întâlniți-vă într-un loc public', text: 'Ziua, într-un loc cu oameni. Pentru lucruri scumpe, ia pe cineva cu tine.' },
  { title: 'Verifică înainte să plătești', text: 'Pornește telefonul, probează haina, citește actele mașinii. Plătești după ce vezi produsul.' },
  { title: 'Nu trimite avans prin transfer', text: 'Nici pentru „rezervare”, nici pentru „curier”. Banii trimiși unui necunoscut nu se mai întorc.' },
  { title: 'Nu da niciodată codul de pe card', text: 'Ca să primești bani e nevoie doar de IBAN. Cine cere codul CVV, PIN-ul sau un cod primit prin SMS te înșală.' },
  { title: 'Rămâi în conversația de pe site', text: 'Linkurile de „livrare” sau „confirmare plată” primite pe WhatsApp duc de obicei la pagini false.' },
  { title: 'Un preț prea bun e un semn', text: 'Compară cu anunțuri asemănătoare. Dacă e la jumătate și „trebuie să te hotărăști azi”, lasă-l.' },
  { title: 'Raportează', text: 'Pe pagina fiecărui anunț ai butonul „Raportează”. Un moderator verifică și scoate anunțul.' },
];

export default function SafetyPage() {
  return (
    <article className="page-narrow">
      <Title>Cumpără și vinde în siguranță</Title>
      <p className="mb-6 text-lg text-muted">Cei mai mulți oameni sunt de bună-credință. Regulile acestea te feresc de ceilalți.</p>
      <ul className="space-y-3">
        {RULES.map(({ title, text }) => (
          <li key={title} className="card p-5">
            <h2 className="text-lg">{title}</h2>
            <p className="mt-1">{text}</p>
          </li>
        ))}
      </ul>
    </article>
  );
}
