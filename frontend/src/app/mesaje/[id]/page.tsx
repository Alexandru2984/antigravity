import { Chat } from '@/components/chat';
import { Conversations } from '@/components/conversations';

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto w-full max-w-7xl md:px-6 md:py-6 lg:grid lg:grid-cols-[22rem_1fr] lg:gap-6">
      <aside aria-label="Conversații" className="card hidden max-h-[calc(100dvh-8rem)] overflow-y-auto p-2 lg:block">
        <Conversations />
      </aside>
      <Chat key={id} id={encodeURIComponent(id)} />
    </div>
  );
}
