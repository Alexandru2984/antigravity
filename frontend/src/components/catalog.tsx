'use client';

import {
  Baby, Bike, BriefcaseBusiness, Car, House, Package, PawPrint, Shirt, Smartphone, Sofa, Wrench,
  type LucideIcon,
} from 'lucide-react';
import { createContext, useContext, type ReactNode } from 'react';
import type { Category } from '@/lib/types';

const CatalogContext = createContext<Category[]>([]);

export function CatalogProvider({ categories, children }: { categories: Category[]; children: ReactNode }) {
  return <CatalogContext value={categories}>{children}</CatalogContext>;
}

export const useCatalog = () => useContext(CatalogContext);

const ICONS: Record<string, LucideIcon> = {
  auto: Car,
  imobiliare: House,
  electronice: Smartphone,
  moda: Shirt,
  casa: Sofa,
  copii: Baby,
  sport: Bike,
  animale: PawPrint,
  servicii: Wrench,
  'locuri-munca': BriefcaseBusiness,
};

export function CategoryIcon({ slug, className }: { slug: string; className?: string }) {
  const Icon = ICONS[slug] ?? Package;
  return <Icon aria-hidden className={className} />;
}
