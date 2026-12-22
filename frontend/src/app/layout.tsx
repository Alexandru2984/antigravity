import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Figtree } from 'next/font/google';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { BottomNav } from '@/components/bottom-nav';
import { CatalogProvider } from '@/components/catalog';
import { CompareBar } from '@/components/compare-bar';
import { Footer } from '@/components/footer';
import { Header } from '@/components/header';
import { SessionStart } from '@/components/session-start';
import { THEME_SCRIPT } from '@/components/theme-script';
import { Toaster } from '@/components/toaster';
import { getAnnouncement, getCategories } from '@/lib/server';
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from '@/lib/site';
import './globals.css';

const title = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], variable: '--font-title', display: 'swap' });
const body = Figtree({ subsets: ['latin', 'latin-ext'], variable: '--font-body', display: 'swap' });

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(siteUrl()),
    title: { template: `%s | ${SITE_NAME}`, default: `${SITE_NAME} – anunțuri gratuite din România` },
    description: SITE_DESCRIPTION,
    applicationName: SITE_NAME,
    openGraph: { type: 'website', siteName: SITE_NAME, locale: 'ro_RO' },
    twitter: { card: 'summary_large_image' },
    appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: 'default' },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#171e1a' },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const [categories, announcement] = await Promise.all([getCategories(), getAnnouncement()]);
  return (
    <html lang="ro" className={`${title.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <CatalogProvider categories={categories}>
          <a href="#continut" className="btn-primary sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50">
            Sari la conținut
          </a>
          {announcement && (
            <p className="bg-tag px-4 py-2 text-center text-sm font-semibold text-on-tag">{announcement}</p>
          )}
          <Header />
          <main id="continut" className="flex-1">
            {children}
          </main>
          <Footer />
          <CompareBar />
          <BottomNav />
          <Toaster />
          <SessionStart />
        </CatalogProvider>
      </body>
    </html>
  );
}
