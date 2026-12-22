import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  images: { unoptimized: true },
  async redirects() {
    return [
      { source: '/search', destination: '/anunturi', permanent: true },
      { source: '/polyglot', destination: '/laborator', permanent: true },
      { source: '/listings/:id', destination: '/anunt/:id', permanent: true },
    ];
  },
  // `next dev` has no nginx in front of it.
  async rewrites() {
    const api = process.env.API_URL;
    if (process.env.NODE_ENV === 'production' || !api) return [];
    return [{ source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` }];
  },
};

export default config;
