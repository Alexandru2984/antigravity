import type { MetadataRoute } from 'next';
import { SITE_DESCRIPTION, SITE_NAME } from '@/lib/site';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} – anunțuri gratuite`,
    short_name: SITE_NAME,
    description: SITE_DESCRIPTION,
    lang: 'ro',
    start_url: '/',
    display: 'standalone',
    background_color: '#f6f8f4',
    theme_color: '#ffffff',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Pune un anunț', url: '/vinde' },
      { name: 'Mesaje', url: '/mesaje' },
    ],
  };
}
