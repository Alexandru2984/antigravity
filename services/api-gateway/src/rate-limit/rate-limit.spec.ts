import { gatewayBodyLimitBytes, gatewayRateLimitTracker } from './rate-limit';

describe('rate limit helpers', () => {
  afterEach(() => {
    delete process.env.GATEWAY_BODY_LIMIT_MB;
  });

  it('ignores a client-supplied X-Forwarded-For header', () => {
    expect(
      gatewayRateLimitTracker({
        ip: '203.0.113.10',
        headers: { 'x-forwarded-for': '198.51.100.1' },
      } as Parameters<typeof gatewayRateLimitTracker>[0]),
    ).toBe('ip:203.0.113.10');
  });

  it('groups IPv6 clients by /64 and unwraps mapped IPv4', () => {
    const bucket = (ip: string) => gatewayRateLimitTracker({ ip });

    expect(bucket('2001:db8:1:2:aaaa::1')).toBe('ip:2001:db8:1:2::/64');
    expect(bucket('2001:0db8:1:2::ffff')).toBe('ip:2001:db8:1:2::/64');
    expect(bucket('2001:db8:1:3::1')).not.toBe(bucket('2001:db8:1:2::1'));
    expect(bucket('::1')).toBe('ip:0:0:0:0::/64');
    expect(bucket('::ffff:203.0.113.9')).toBe('ip:203.0.113.9');
  });

  it('falls back to a shared bucket when no address is known', () => {
    expect(gatewayRateLimitTracker({})).toBe('ip:unknown');
  });

  it('caps gateway bodies to 10 MB by default', () => {
    expect(gatewayBodyLimitBytes()).toBe(10 * 1024 * 1024);
  });

  it('accepts valid body limit overrides', () => {
    process.env.GATEWAY_BODY_LIMIT_MB = '25';

    expect(gatewayBodyLimitBytes()).toBe(25 * 1024 * 1024);
  });

  it('rejects unsafe body limit overrides', () => {
    process.env.GATEWAY_BODY_LIMIT_MB = '500';

    expect(gatewayBodyLimitBytes()).toBe(10 * 1024 * 1024);
  });
});
