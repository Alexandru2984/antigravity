'use client';

import { Moon, Sun } from 'lucide-react';
import { THEME_KEY } from './theme-script';

export function ThemeButton() {
  function toggle() {
    const { dataset } = document.documentElement;
    dataset.theme = dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, dataset.theme);
  }

  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label="Schimbă între temă luminoasă și întunecată">
      <Moon className="size-5 dark:hidden" />
      <Sun className="hidden size-5 dark:block" />
    </button>
  );
}
