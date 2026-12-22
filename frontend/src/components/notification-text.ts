import { money } from '@/lib/format';
import type { Currency, Notification } from '@/lib/types';

/** What happened, and where to go from there. */
export function describeNotification({ type, data }: Notification): { text: string; href: string } {
  const title = data.title ? `„${data.title}”` : 'un anunț';
  const listing = data.listing_id ? `/anunt/${data.listing_id}` : '/notificari';
  const sum = (value = data.amount) =>
    typeof value === 'number' ? money(value, (data.currency as Currency) ?? 'RON') : '';
  switch (type) {
    case 'welcome':
      return { text: 'Bine ai venit! Completează-ți profilul, ca lumea să știe cu cine vorbește.', href: '/cont/profil' };
    case 'saved_search_match':
      return { text: `Anunț nou pentru căutarea „${data.search}”: ${title}, ${sum(data.price)}`, href: listing };
    case 'price_drop':
      return { text: `${title} s-a ieftinit de la ${sum(data.old_price)} la ${sum(data.price)}`, href: listing };
    case 'listing_removed':
      return { text: `Anunțul ${title} a fost scos de un moderator, pentru că nu respecta regulile.`, href: '/siguranta' };
    case 'offer_received':
      return { text: `Ai primit o ofertă de ${sum()} pentru ${title}`, href: '/cont/oferte?ca=vanzator' };
    case 'offer_accepted':
      return { text: `Oferta ta de ${sum()} pentru ${title} a fost acceptată`, href: '/cont/oferte' };
    case 'offer_rejected':
      return { text: `Oferta ta de ${sum()} pentru ${title} a fost refuzată`, href: '/cont/oferte' };
    case 'offer_withdrawn':
      return { text: `Oferta pentru ${title} a fost retrasă`, href: '/cont/oferte?ca=vanzator' };
    case 'offer_closed':
      return { text: `${title} nu mai este disponibil, așa că oferta ta s-a închis`, href: '/cont/oferte' };
    case 'message_received':
      return {
        text: `Mesaj nou despre ${title}: ${data.preview ?? ''}`,
        href: data.conversation_id ? `/mesaje/${data.conversation_id}` : '/mesaje',
      };
    case 'followed_seller_listing':
      return { text: `Un vânzător pe care îl urmărești a publicat ${title}`, href: listing };
    case 'review_received':
      return { text: `Ai primit o recenzie de ${data.rating} din 5 pentru ${title}`, href: '/cont/profil' };
    case 'payment_confirmed':
      return { text: `Plata de ${sum()} pentru ${title} a fost confirmată`, href: `/plati/${data.transaction_id}` };
    case 'payment_received':
      return { text: `${title} s-a vândut online cu ${sum()}`, href: `/plati/${data.transaction_id}` };
    case 'payment_refunded':
      return { text: `Plata de ${sum()} pentru ${title} ți-a fost returnată`, href: `/plati/${data.transaction_id}` };
    default:
      return { text: data.title ? `Noutăți despre ${title}` : 'Ai o notificare nouă', href: listing };
  }
}
