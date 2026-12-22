import type { Metadata } from 'next';
import { MembersOnly } from '@/components/members-only';
import { Notifications } from '@/components/notifications';

export const metadata: Metadata = { title: 'Notificări', robots: { index: false } };

export default function NotificationsPage() {
  return (
    <MembersOnly>
      <Notifications />
    </MembersOnly>
  );
}
