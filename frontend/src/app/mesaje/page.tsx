import { Conversations } from '@/components/conversations';
import { Title } from '@/components/ui';

export default function MessagesPage() {
  return (
    <div className="page-narrow">
      <Title>Mesaje</Title>
      <Conversations />
    </div>
  );
}
