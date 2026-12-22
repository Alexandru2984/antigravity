'use client';

import { CloudOff } from 'lucide-react';
import { useEffect } from 'react';
import { Empty } from '@/components/ui';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="page">
      <Empty
        icon={<CloudOff />}
        title="Ceva nu a mers"
        action={
          <button type="button" className="btn-primary" onClick={reset}>
            Încearcă din nou
          </button>
        }
      >
        Serverul nu a răspuns la timp. De obicei trece într-un minut.
      </Empty>
    </div>
  );
}
