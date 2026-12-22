import { NextResponse, type NextRequest } from 'next/server';

const DEVELOPMENT = process.env.NODE_ENV === 'development';

/** Gives every page a Content-Security-Policy with a nonce for its own scripts. */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  // Older Safari versions do not count wss: as part of 'self'.
  const host = request.headers.get('host') ?? '';
  const socket = /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? `wss://${host}` : '';
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${DEVELOPMENT ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' ${DEVELOPMENT ? 'ws:' : socket}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  // Next.js reads the nonce from here and puts it on the scripts it adds.
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|api/|.*\\.(?:png|svg|ico|webmanifest|xml|txt)$).*)'],
};
