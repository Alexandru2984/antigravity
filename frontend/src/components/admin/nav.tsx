'use client';

import { ChartColumn, Flag, Megaphone, UsersRound } from 'lucide-react';
import { SideNav } from '../account-nav';

const LINKS = [
  { href: '/admin', label: 'Statistici', icon: ChartColumn },
  { href: '/admin/raportari', label: 'Raportări', icon: Flag },
  { href: '/admin/utilizatori', label: 'Utilizatori', icon: UsersRound },
  { href: '/admin/setari', label: 'Setări', icon: Megaphone },
];

export function AdminNav() {
  return <SideNav label="Administrare" links={LINKS} />;
}
