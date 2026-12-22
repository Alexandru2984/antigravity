import { BadgePercent, BookmarkCheck, CreditCard, LayoutList, ShieldCheck, UserRound, UsersRound } from 'lucide-react';

export const ACCOUNT_LINKS = [
  { href: '/cont', label: 'Anunțurile mele', icon: LayoutList },
  { href: '/cont/oferte', label: 'Oferte', icon: BadgePercent },
  { href: '/cont/cautari', label: 'Căutări salvate', icon: BookmarkCheck },
  { href: '/urmariti', label: 'Vânzători urmăriți', icon: UsersRound },
  { href: '/cont/plati', label: 'Plăți', icon: CreditCard },
  { href: '/cont/profil', label: 'Profilul meu', icon: UserRound },
  { href: '/cont/securitate', label: 'Securitate', icon: ShieldCheck },
];
