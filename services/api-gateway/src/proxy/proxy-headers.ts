import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'http';

const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

const NOT_FORWARDED_UPSTREAM = new Set([
  ...HOP_BY_HOP,
  'expect',
  'host',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-internal-service-token',
  'x-user-id',
  'x-user-email',
  'x-user-roles',
]);

const NOT_RELAYED_TO_CLIENT = new Set([
  ...HOP_BY_HOP,
  'server',
  'x-powered-by',
  'x-internal-service-token',
]);

/** Only auth-service owns browser cookies; nobody else needs to see them. */
const COOKIE_SERVICE = 'auth';

export function requestHeadersForUpstream(
  incoming: IncomingHttpHeaders,
  service: string,
): OutgoingHttpHeaders {
  return Object.fromEntries(
    Object.entries(incoming).filter(([name]) => {
      const key = name.toLowerCase();
      if (key === 'cookie') return service === COOKIE_SERVICE;
      return !NOT_FORWARDED_UPSTREAM.has(key);
    }),
  );
}

export function responseHeadersForClient(
  upstream: IncomingHttpHeaders,
  service: string,
): Record<string, string | string[]> {
  const relayed: Record<string, string | string[]> = {};
  Object.entries(upstream).forEach(([name, value]) => {
    const key = name.toLowerCase();
    // CORS is decided once, at the gateway.
    if (
      value === undefined ||
      NOT_RELAYED_TO_CLIENT.has(key) ||
      key.startsWith('access-control-') ||
      (key === 'set-cookie' && service !== COOKIE_SERVICE)
    ) {
      return;
    }
    relayed[key] = value;
  });
  return relayed;
}
