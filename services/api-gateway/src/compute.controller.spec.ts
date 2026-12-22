import axios from 'axios';
import { HttpStatus } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ComputeController } from './compute.controller';
import { IS_PUBLIC_KEY } from './auth/auth.guard';
import { POLYGLOT_TRANSACTION_RATE_LIMIT } from './rate-limit/rate-limit';

jest.mock('axios');

const mockedAxios = axios as jest.Mocked<typeof axios>;
const AUTH_USER_ID = '33333333-3333-4333-8333-333333333333';
const THROTTLER_LIMIT_DEFAULT = 'THROTTLER:LIMITdefault';
const THROTTLER_TTL_DEFAULT = 'THROTTLER:TTLdefault';

function authenticatedRequest(
  userId = AUTH_USER_ID,
): FastifyRequest & { user: { sub: string } } {
  return {
    user: { sub: userId },
  } as FastifyRequest & { user: { sub: string } };
}

describe('ComputeController', () => {
  let controller: ComputeController;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.POLYGLOT_MESH_ENABLED = 'true';
    process.env.INTERNAL_SERVICE_TOKEN = 'test-internal-token';
    process.env.CONTRACT_VALIDATOR_URL = 'http://contract-validator.test';
    process.env.PROLOG_SERVICE_URL = 'http://prolog.test';
    process.env.CLOJURE_SERVICE_URL = 'http://clojure.test';
    process.env.NIM_SERVICE_URL = 'http://nim.test';
    process.env.LUA_SERVICE_URL = 'http://lua.test';
    process.env.ELIXIR_SERVICE_URL = 'http://elixir.test';
    process.env.SCALA_SERVICE_URL = 'http://scala.test';
    process.env.JULIA_SERVICE_URL = 'http://julia.test';
    process.env.R_SERVICE_URL = 'http://r.test';
    process.env.PHP_SERVICE_URL = 'http://php.test';
    process.env.ML_SERVICE_URL = 'http://ml.test';
    process.env.COBOL_SERVICE_URL = 'http://cobol.test';
    process.env.ASSEMBLY_SERVICE_URL = 'http://assembly.test';
    process.env.ZIG_SERVICE_URL = 'http://zig.test';
    process.env.SWIFT_SERVICE_URL = 'http://swift.test';
    process.env.BRAINFUCK_SERVICE_URL = 'http://brainfuck.test';
    process.env.ODIN_SERVICE_URL = 'http://odin.test';
    process.env.LISTING_SERVICE_URL = 'http://listing.test';
    controller = new ComputeController();
  });

  afterEach(() => {
    delete process.env.POLYGLOT_MESH_ENABLED;
    delete process.env.POLYGLOT_MESH_MAX_CONCURRENCY;
    delete process.env.INTERNAL_SERVICE_TOKEN;
    delete process.env.CONTRACT_VALIDATOR_URL;
    delete process.env.PROLOG_SERVICE_URL;
    delete process.env.CLOJURE_SERVICE_URL;
    delete process.env.NIM_SERVICE_URL;
    delete process.env.LUA_SERVICE_URL;
    delete process.env.ELIXIR_SERVICE_URL;
    delete process.env.SCALA_SERVICE_URL;
    delete process.env.JULIA_SERVICE_URL;
    delete process.env.R_SERVICE_URL;
    delete process.env.PHP_SERVICE_URL;
    delete process.env.ML_SERVICE_URL;
    delete process.env.COBOL_SERVICE_URL;
    delete process.env.ASSEMBLY_SERVICE_URL;
    delete process.env.ZIG_SERVICE_URL;
    delete process.env.SWIFT_SERVICE_URL;
    delete process.env.BRAINFUCK_SERVICE_URL;
    delete process.env.ODIN_SERVICE_URL;
    delete process.env.LISTING_SERVICE_URL;
  });

  function controllerMethod(methodName: keyof ComputeController): object {
    const descriptor = Object.getOwnPropertyDescriptor(
      ComputeController.prototype,
      methodName,
    );
    return descriptor?.value as object;
  }

  function publicMetadata(methodName: keyof ComputeController) {
    return Reflect.getMetadata(IS_PUBLIC_KEY, controllerMethod(methodName));
  }

  function throttleMetadata(methodName: keyof ComputeController) {
    const method = controllerMethod(methodName);
    return {
      limit: Reflect.getMetadata(THROTTLER_LIMIT_DEFAULT, method),
      ttl: Reflect.getMetadata(THROTTLER_TTL_DEFAULT, method),
    };
  }

  it('keeps mesh node discovery public but requires auth for transactions', () => {
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, ComputeController),
    ).toBeUndefined();
    expect(publicMetadata('getMeshNodes')).toBe(true);
    expect(publicMetadata('executeTransaction')).toBeUndefined();
  });

  it('lists the nodes without their internal addresses', () => {
    const { nodes, enabled } = controller.getMeshNodes();

    expect(enabled).toBe(true);
    expect(nodes).toHaveLength(17);
    expect(nodes[0]).toEqual({
      name: 'Haskell-Validator',
      language: 'Haskell',
      description: expect.any(String),
    });
  });

  it('rate limits polyglot transactions', () => {
    expect(throttleMetadata('executeTransaction')).toEqual(
      POLYGLOT_TRANSACTION_RATE_LIMIT,
    );
  });

  const ad = { title: 'MacBook Pro M3', price: 1200, category: 'electronics' };

  function answer(responses: Record<string, unknown>) {
    const reply = (url: string) =>
      url in responses
        ? Promise.resolve({ data: responses[url] })
        : Promise.reject(new Error(`offline: ${url}`));
    mockedAxios.get.mockImplementation(reply);
    mockedAxios.post.mockImplementation(reply);
  }

  function sentTo(url: string): unknown {
    return mockedAxios.post.mock.calls.find((call) => call[0] === url)?.[1];
  }

  it('compares the price with what live ads cost', async () => {
    answer({
      'http://listing.test/listings': {
        data: [{ price: 100_000 }, { price: 130_050 }],
      },
    });
    await controller.executeTransaction(authenticatedRequest(), ad);

    expect(mockedAxios.get.mock.calls[0]).toEqual([
      'http://listing.test/listings',
      expect.objectContaining({
        params: {
          category: 'electronics',
          currency: 'RON',
          min_price: 1,
          limit: 100,
        },
      }),
    ]);
    expect(sentTo('http://julia.test')).toEqual({
      price: 1200,
      comparables: [1000, 1300.5],
    });
  });

  it('collects what the nodes say without saving anything', async () => {
    answer({
      'http://contract-validator.test/validate': { valid: true, errors: [] },
      'http://prolog.test/check_fraud': { risk_score: 45 },
      'http://clojure.test/rules': { quality_score: 70 },
      'http://cobol.test/ledger?amount_cents=120000': { tax_cents: 22800 },
      'http://assembly.test/verify?n=12': { result: 144 },
      'http://r.test/forecast?price=1200': { forecast_price_45_days: 1115.83 },
      'http://odin.test/speed': 'Active\n',
      'http://lua.test/ui-rules': { trust_badge: 'premium' },
    });

    const result = await controller.executeTransaction(
      authenticatedRequest(),
      ad,
    );

    expect(result).toMatchObject({ status: 'ANALYZED', listingId: null });
    const report = (name: string) =>
      result.nodeReports.find(({ service }) => service === name);
    expect(report('COBOL-Ledger')).toMatchObject({
      status: 'online',
      data: { tax_cents: 22800 },
    });
    expect(report('Odin-Speed')?.data.signal).toBe('Active');
    expect(report('Julia-Stats')).toMatchObject({
      status: 'offline',
      data: {},
    });
    expect(sentTo('http://lua.test/ui-rules')).toEqual({
      ...ad,
      risk_score: 0.45,
      quality_score: 70,
      image_count: 0,
    });
    expect(sentTo('http://listing.test/listings')).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('.test');
  });

  it('publishes only a valid ad, and only when asked to', async () => {
    delete process.env.LISTING_SERVICE_URL;
    const responses: Record<string, unknown> = {
      'http://contract-validator.test/validate': { valid: false },
      'http://listing-service:4002/listings': { id: 'mongo123' },
      'http://elixir.test/events': { event_type: 'listing.created' },
    };
    answer(responses);
    const publish = () =>
      controller.executeTransaction(authenticatedRequest(), {
        ...ad,
        publish: true,
      });

    expect((await publish()).status).toBe('ANALYZED');
    expect(sentTo('http://listing-service:4002/listings')).toBeUndefined();

    responses['http://contract-validator.test/validate'] = { valid: true };
    expect(await publish()).toMatchObject({
      status: 'PUBLISHED',
      listingId: 'mongo123',
    });
    expect(mockedAxios.post.mock.calls).toContainEqual([
      'http://listing-service:4002/listings',
      expect.objectContaining({ title: 'MacBook Pro M3', price: 120000 }),
      expect.objectContaining({
        headers: {
          'x-user-id': AUTH_USER_ID,
          'x-internal-service-token': 'test-internal-token',
        },
      }),
    ]);
    expect(sentTo('http://elixir.test/events')).toMatchObject({
      listing_id: 'mongo123',
      price_cents: 120000,
    });
  });

  it.each([{}, { ...ad, price: 'x' }, { ...ad, publish: 'yes' }, [], null])(
    'refuses %j',
    async (body) => {
      await expect(
        controller.executeTransaction(authenticatedRequest(), body),
      ).rejects.toMatchObject({ status: HttpStatus.BAD_REQUEST });
      expect(mockedAxios.post.mock.calls).toEqual([]);
    },
  );

  it('rejects client-supplied seller ids', async () => {
    await expect(
      controller.executeTransaction(authenticatedRequest(), {
        title: 'MacBook Pro M3',
        price: 1200,
        category: 'electronics',
        sellerId: '22222222-2222-2222-2222-222222222222',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
    });
  });

  it('rejects invalid authenticated user ids', async () => {
    await expect(
      controller.executeTransaction(authenticatedRequest('not-a-uuid'), {
        title: 'MacBook Pro M3',
        price: 1200,
        category: 'electronics',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
    });
  });

  it('rejects concurrent mesh transactions over the configured limit', async () => {
    process.env.POLYGLOT_MESH_MAX_CONCURRENCY = '1';

    let releaseContractValidator: () => void = () => undefined;
    mockedAxios.post.mockImplementation((url: string) => {
      if (url === 'http://contract-validator.test/validate') {
        return new Promise((resolve) => {
          releaseContractValidator = () => {
            resolve({ data: { valid: true, errors: [] } });
          };
        });
      }
      return Promise.resolve({ data: {} });
    });
    mockedAxios.get.mockResolvedValue({ data: {} });

    const first = controller.executeTransaction(authenticatedRequest(), {
      title: 'MacBook Pro M3',
      price: 1200,
      category: 'electronics',
    });
    await Promise.resolve();

    await expect(
      controller.executeTransaction(authenticatedRequest(), {
        title: 'iPhone 15',
        price: 700,
        category: 'electronics',
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });

    releaseContractValidator();
    await expect(first).resolves.toMatchObject({
      status: expect.any(String),
    });
  });
});
