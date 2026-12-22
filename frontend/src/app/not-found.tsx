import { SearchX } from 'lucide-react';
import Link from '@/components/link';
import { Empty } from '@/components/ui';

export default function NotFound() {
  return (
    <div className="page">
      <Empty
        icon={<SearchX />}
        title="Pagina nu există"
        action={
          <Link href="/anunturi" className="btn-primary">
            Vezi anunțurile
          </Link>
        }
      >
        Poate anunțul a fost vândut sau linkul e greșit.
      </Empty>
    </div>
  );
}
