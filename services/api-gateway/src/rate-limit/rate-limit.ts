import type { ExecutionContext } from '@nestjs/common';
import { isIPv6 } from 'net';

type GatewayRequest = {
  /** Resolved by Fastify from the trusted proxy chain (see trustedProxies). */
  ip?: string;
};

export const DEFAULT_RATE_LIMIT = {
  ttl: 60_000,
  limit: 300,
};

export const AUTH_RATE_LIMIT = {
  ttl: 60_000,
  limit: 30,
};

/** A page of results shows dozens of pictures at once. */
export const IMAGE_RATE_LIMIT = {
  ttl: 60_000,
  limit: 1500,
};

export const UPLOAD_RATE_LIMIT = {
  ttl: 60_000,
  limit: 20,
};

export const POLYGLOT_TRANSACTION_RATE_LIMIT = {
  ttl: 60_000,
  limit: 10,
};

/**
 * Buckets requests per client address. X-Forwarded-For is deliberately not read
 * here: its left-most entry is whatever the client typed.
 */
export function gatewayRateLimitTracker(req: GatewayRequest): string {
  return `ip:${addressBucket(req.ip?.trim() || 'unknown')}`;
}

export function throttlerTracker(req: Record<string, unknown>): string {
  return gatewayRateLimitTracker(req);
}

export function gatewayBodyLimitBytes(): number {
  return megabytesToBytes(envInt('GATEWAY_BODY_LIMIT_MB', 10, 1, 50));
}

export function throttlerOptions() {
  return {
    getTracker: (
      req: Record<string, unknown>,
      _context: ExecutionContext,
    ): string => throttlerTracker(req),
    throttlers: [DEFAULT_RATE_LIMIT],
  };
}

/** One IPv6 customer owns at least a /64, so a single address is no identity. */
function addressBucket(ip: string): string {
  if (!isIPv6(ip)) return ip;

  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];

  const [head, tail = ''] = ip.split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const missing = Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}

/**
 * Proxies allowed to set X-Forwarded-For. Defaults to private networks, where
 * nginx lives; override with a comma-separated list of addresses or CIDRs.
 */
export function trustedProxies(): string[] {
  return (process.env.TRUSTED_PROXIES ?? 'loopback,linklocal,uniquelocal')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function envInt(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = process.env[key];
  if (!raw) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return fallback;
  }

  return parsed;
}

function megabytesToBytes(megabytes: number): number {
  return megabytes * 1024 * 1024;
}
