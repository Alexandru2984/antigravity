import type { Metadata } from 'next';
import { Lab } from '@/components/lab';
import { Title } from '@/components/ui';
import { count } from '@/lib/format';
import { getMeshNodes } from '@/lib/server';

export const metadata: Metadata = {
  title: 'Laboratorul poliglot',
  description: 'Trimite un anunț prin servicii scrise în limbaje diferite, de la Haskell la COBOL, și vezi ce răspunde fiecare.',
  alternates: { canonical: '/laborator' },
};

export default async function LabPage() {
  const { enabled, nodes } = await getMeshNodes();
  return (
    <div className="page">
      <Title>Laboratorul poliglot</Title>
      <p className="mb-6 max-w-2xl text-lg text-muted">
        Același anunț trece prin {nodes.length ? count(nodes.length, 'serviciu', 'servicii') : 'servicii'} scrise în limbaje diferite. Unele îl
        verifică, altele îl semnează, iar câteva sunt aici doar de plăcere. Nimic nu se publică.
      </p>
      <Lab enabled={enabled} nodes={nodes} />
    </div>
  );
}
