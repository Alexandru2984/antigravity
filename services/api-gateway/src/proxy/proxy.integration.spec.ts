import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { generateKeyPairSync } from 'crypto';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ProxyController, SERVICE_MAP } from './proxy.controller';

const USER_ID = '33333333-3333-4333-8333-333333333333';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

interface SeenRequest {
  method?: string;
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/**
 * Boots the real Fastify stack in front of a real upstream socket, because the
 * bugs guarded here (path normalisation, lost response headers) are invisible
 * to tests that stub proxyRequest.
 */
describe('ProxyController against a live upstream', () => {
  let app: NestFastifyApplication;
  let upstream: http.Server;
  let baseUrl: string;
  let jwt: JwtService;
  let seen: SeenRequest[] = [];
  const originalServiceMap = { ...SERVICE_MAP };

  beforeAll(async () => {
    process.env.INTERNAL_SERVICE_TOKEN = 'internal-test-token';
    upstream = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        seen.push({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks).toString(),
        });
        res.writeHead(201, {
          'content-type': 'image/webp',
          'cache-control': 'public, max-age=60',
          'set-cookie': 'upstream=1',
          'access-control-allow-origin': '*',
          'x-powered-by': 'upstream-framework',
        });
        res.end('payload');
      });
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
    const upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    Object.keys(SERVICE_MAP).forEach((key) => {
      SERVICE_MAP[key] = upstreamUrl;
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          privateKey,
          publicKey,
          signOptions: { algorithm: 'RS256' },
        }),
      ],
      controllers: [ProxyController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { rawBody: true },
    );
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    jwt = moduleRef.get(JwtService);
  });

  beforeEach(() => {
    seen = [];
  });

  afterAll(async () => {
    Object.assign(SERVICE_MAP, originalServiceMap);
    delete process.env.INTERNAL_SERVICE_TOKEN;
    await app.close();
    await new Promise((resolve) => upstream.close(resolve));
  });

  /** Raw request: fetch() would normalise the path before sending it. */
  function send(
    path: string,
    options: { method?: string; headers?: Record<string, string> } = {},
    body?: string,
  ): Promise<{
    status?: number;
    headers: http.IncomingHttpHeaders;
    body: string;
  }> {
    const { hostname, port } = new URL(baseUrl);
    return new Promise((resolve, reject) => {
      const req = http.request(
        { hostname, port, path, method: options.method ?? 'GET', ...options },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks).toString(),
            }),
          );
        },
      );
      req.on('error', reject);
      req.end(body);
    });
  }

  const bearer = (claims: object = {}) => ({
    authorization: `Bearer ${jwt.sign({ sub: USER_ID, roles: ['user'], ...claims }, { expiresIn: '5m', issuer: 'polymarket' })}`,
  });

  it.each([
    '/api/v1/images/..%2Fadmin%2Fsecret',
    '/api/v1/listings/..%2f..%2finternal',
    '/api/v1/images/%2e%2e/private-docs/x',
    '/api/v1/images/a%5c..%5cb',
    '/api/v1/images/a%00b',
  ])('never lets %s escape the service prefix', async (path) => {
    const response = await send(path);

    expect(response.status).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it('does not let an encoded question mark smuggle query parameters', async () => {
    await send('/api/v1/images/x%3Flist-type=2');

    expect(seen[0].url).toBe('/images/x%3Flist-type%3D2');
  });

  it('relays upstream status, body and safe headers', async () => {
    const response = await send('/api/v1/images/abc.webp');

    expect(response.status).toBe(201);
    expect(response.body).toBe('payload');
    expect(response.headers['content-type']).toBe('image/webp');
    expect(response.headers['cache-control']).toBe('public, max-age=60');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('forwards JSON bodies byte for byte with the verified identity', async () => {
    const body = '{"title":  "Bicicletă"}';
    await send(
      '/api/v1/listings',
      {
        method: 'POST',
        headers: {
          ...bearer(),
          'content-type': 'application/json',
          'x-user-id': 'attacker',
          cookie: 'pm_refresh=secret',
        },
      },
      body,
    );

    expect(seen[0].body).toBe(body);
    expect(seen[0].headers['x-user-id']).toBe(USER_ID);
    expect(seen[0].headers['x-internal-service-token']).toBe(
      'internal-test-token',
    );
    expect(seen[0].headers.cookie).toBeUndefined();
  });

  it('attaches identity on public routes when a valid token is present', async () => {
    await send('/api/v1/feed', { headers: bearer() });
    await send('/api/v1/feed');

    expect(seen[0].headers['x-user-id']).toBe(USER_ID);
    expect(seen[1].headers['x-user-id']).toBeUndefined();
  });

  it('keeps search read-only for anonymous callers', async () => {
    const response = await send('/api/v1/search/reindex', { method: 'POST' });

    expect([401, 404]).toContain(response.status);
    expect(seen).toHaveLength(0);
  });

  it.each([
    ['PUT', 'listings/1', '/listings/1'],
    ['DELETE', 'listings/1', '/listings/1'],
    ['DELETE', 'listings/1/favorite', '/listings/1/favorite'],
    ['POST', 'listings/1/renew', '/listings/1/renew'],
    ['POST', 'feed/follow/1', '/feed/follow/1'],
    ['DELETE', 'feed/follow/1', '/feed/follow/1'],
    ['POST', 'reviews/1/reply', '/api/reviews/1/reply'],
    ['PUT', 'reviews/1', '/api/reviews/1'],
    ['DELETE', 'reviews/1', '/api/reviews/1'],
    ['PUT', 'conversations/1/block', '/conversations/1/block'],
    ['DELETE', 'saved-searches/1', '/saved-searches/1'],
    ['DELETE', 'notifications', '/notifications'],
    ['PUT', 'me/profile', '/me/profile'],
  ])(
    '%s %s reaches its service, signed in only',
    async (method, path, target) => {
      const anonymous = await send('/api/v1/' + path, { method });
      expect(anonymous.status).toBe(401);
      expect(seen).toHaveLength(0);

      await send('/api/v1/' + path, { method, headers: bearer() });
      expect(seen).toHaveLength(1);
      expect([seen[0].method, seen[0].url]).toEqual([method, target]);
    },
  );

  it('serves several public profiles at once', async () => {
    await send('/api/v1/profiles?ids=a,b');
    expect(seen[0].url).toBe('/profiles?ids=a,b');
  });

  it('counts visits of guests but keeps other writes for members', async () => {
    const post = (path: string) => send(path, { method: 'POST' });
    const id = '66f0c0ffee00112233445566';
    expect((await post(`/api/v1/listings/${id}/view`)).status).toBe(201);
    expect(seen[0]).toMatchObject({
      method: 'POST',
      url: `/listings/${id}/view`,
    });
    expect((await post(`/api/v1/listings/${id}/renew`)).status).toBe(401);
    expect(
      (await post(`/api/v1/listings/..%2Foffers/view`)).status,
    ).toBeGreaterThanOrEqual(400);
    expect(seen).toHaveLength(1);
  });

  it('opens flags to everybody but lets only admins change them', async () => {
    expect((await send('/api/v1/flags')).status).toBe(201);
    expect(seen[0].url).toBe('/config/flags');

    const put = (headers: Record<string, string>, name = 'announcement') =>
      send(
        `/api/v1/flags/${name}`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json', ...headers },
        },
        '{"enabled":true}',
      );
    expect((await put({})).status).toBe(401);
    expect((await put(bearer())).status).toBe(403);
    expect((await put(bearer({ roles: ['admin'] }))).status).toBe(201);
    expect(seen[1]).toMatchObject({
      method: 'PUT',
      url: '/config/flags/announcement',
    });
    expect(seen[1].headers['x-user-roles']).toBe('admin');
    expect(seen[1].headers['x-internal-service-token']).toBe(
      'internal-test-token',
    );
    const escape = await put(bearer({ roles: ['admin'] }), '..%2F..%2Fx');
    expect(escape.status).toBe(400);
    expect(seen).toHaveLength(2);
  });

  it('tells anonymous visitors whether payments work, and nothing else', async () => {
    expect((await send('/api/v1/payments/config')).status).toBe(201);
    expect((await send('/api/v1/payments')).status).toBe(401);
    await send('/api/v1/payments?page=2', { headers: bearer() });
    expect(seen.map((request) => request.url)).toEqual([
      '/payments/config',
      '/payments?page=2',
    ]);
  });
});
