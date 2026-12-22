import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Post,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import axios from 'axios';
import { Public } from './auth/auth.guard';
import type { FastifyRequest } from 'fastify';
import {
  ask,
  ELIXIR_NODE,
  LUA_NODE,
  NODES,
  type Answers,
  type Draft,
  type NodeReport,
} from './mesh/nodes';
import { POLYGLOT_TRANSACTION_RATE_LIMIT } from './rate-limit/rate-limit';

const INTERNAL_SERVICE_TOKEN_HEADER = 'x-internal-service-token';
const DEFAULT_MAX_CONCURRENT_TRANSACTIONS = 2;
const MAX_STRING_LENGTH = 160;
const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_IMAGE_IDS = 10;
const MAX_ATTRIBUTES_BYTES = 4096;

interface MeshTransactionRequest {
  title?: string;
  description?: string;
  price?: number;
  category?: string;
  location?: string;
  currency?: string;
  subcategory?: string;
  county?: string;
  lat?: number;
  lng?: number;
  imageIds?: string[];
  attributes?: Record<string, unknown>;
  /** Only then is the ad saved; otherwise the nodes just look at it. */
  publish?: boolean;
}

interface PersistReport {
  service: 'Rust-Persist-Core';
  status: 'online' | 'error';
  durationMs: number;
  data: Record<string, unknown>;
}

@Controller('api/v1/polyglot-mesh')
export class ComputeController {
  private activeTransactions = 0;

  @Public()
  @Get('nodes')
  getMeshNodes() {
    return {
      enabled: this.isMeshEnabled(),
      nodes: [...NODES, LUA_NODE, ELIXIR_NODE].map(
        ({ name, language, description }) => ({ name, language, description }),
      ),
    };
  }

  /** Lets every language have a look at an ad, and saves it if asked to. */
  @Post('transaction')
  @Throttle({ default: POLYGLOT_TRANSACTION_RATE_LIMIT })
  async executeTransaction(@Req() req: FastifyRequest, @Body() body: unknown) {
    if (!this.isMeshEnabled()) {
      throw new ServiceUnavailableException('Polyglot mesh is disabled');
    }

    const sellerId = this.authenticatedUserId(req);
    const releaseSlot = this.acquireTransactionSlot();
    try {
      return await this.executeTransactionCore(
        this.normalizeBody(body),
        sellerId,
      );
    } finally {
      releaseSlot();
    }
  }

  private async executeTransactionCore(
    body: MeshTransactionRequest,
    sellerId: string,
  ) {
    if (!body.title || !body.price || !body.category) {
      throw new BadRequestException('title, price and category are required');
    }
    const draft: Draft = {
      title: body.title,
      description: body.description ?? '',
      price: body.price,
      category: body.category,
      location: body.location || 'Bucuresti',
      seller_id: sellerId,
      imageCount: body.imageIds?.length ?? 0,
      marketPrices: [],
    };

    const startedAt = Date.now();
    draft.marketPrices = await this.marketPrices(
      draft.category,
      body.currency || 'RON',
    );
    const reports: (NodeReport | PersistReport)[] = await Promise.all(
      NODES.map((node) => ask(node, draft)),
    );
    const answers = this.answers(reports);
    reports.push(await ask(LUA_NODE, draft, answers));

    let listingId: unknown = null;
    if (body.publish && answers['Haskell-Validator']?.valid === true) {
      const saved = await this.persist(body, draft);
      reports.push(saved);
      if (saved.status === 'online') {
        listingId = saved.data.id;
        reports.push(await ask(ELIXIR_NODE, draft, this.answers(reports)));
      }
    }

    return {
      status: listingId ? 'PUBLISHED' : 'ANALYZED',
      listingId,
      durationMs: Date.now() - startedAt,
      nodeReports: reports,
    };
  }

  private answers(reports: (NodeReport | PersistReport)[]): Answers {
    return Object.fromEntries(
      reports
        .filter((report) => report.status === 'online')
        .map((report) => [report.service, report.data]),
    );
  }

  /** Prices of live ads to compare with. The analysis can do without them. */
  private async marketPrices(
    category: string,
    currency: string,
  ): Promise<number[]> {
    try {
      const { data } = await axios.get<{ data: { price: number }[] }>(
        `${this.listingServiceUrl()}/listings`,
        {
          params: { category, currency, min_price: 1, limit: 100 },
          timeout: 1500,
        },
      );
      return data.data.map(({ price }) => price / 100);
    } catch {
      return [];
    }
  }

  private listingServiceUrl(): string {
    return process.env.LISTING_SERVICE_URL || 'http://listing-service:4002';
  }

  /** Saves the ad through listing-service, which applies its usual checks. */
  private async persist(
    body: MeshTransactionRequest,
    draft: Draft,
  ): Promise<PersistReport> {
    const startedAt = Date.now();
    const report = (
      status: PersistReport['status'],
      data: Record<string, unknown>,
    ): PersistReport => ({
      service: 'Rust-Persist-Core',
      status,
      durationMs: Date.now() - startedAt,
      data,
    });
    const token = process.env.INTERNAL_SERVICE_TOKEN;
    if (!token) {
      throw new ServiceUnavailableException('Publishing is not configured');
    }

    try {
      const { data } = await axios.post<{ id: string }>(
        `${this.listingServiceUrl()}/listings`,
        {
          title: draft.title,
          description: draft.description,
          price: Math.round(draft.price * 100),
          currency: body.currency || 'RON',
          category: draft.category,
          subcategory: body.subcategory,
          location: {
            city: draft.location,
            county: body.county || draft.location,
            lat: body.lat,
            lng: body.lng,
          },
          image_ids: body.imageIds || [],
          attributes: body.attributes || {},
        },
        {
          headers: {
            'x-user-id': draft.seller_id,
            [INTERNAL_SERVICE_TOKEN_HEADER]: token,
          },
          timeout: 3000,
        },
      );
      return report('online', { id: data.id });
    } catch (error) {
      const refusal: unknown = axios.isAxiosError(error)
        ? error.response?.data
        : undefined;
      return report('error', { details: refusal ?? null });
    }
  }

  private isMeshEnabled(): boolean {
    return process.env.POLYGLOT_MESH_ENABLED === 'true';
  }

  private acquireTransactionSlot(): () => void {
    const maxConcurrent = this.maxConcurrentTransactions();
    if (this.activeTransactions >= maxConcurrent) {
      throw new HttpException(
        'Polyglot mesh concurrency limit reached',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    this.activeTransactions += 1;
    return () => {
      this.activeTransactions = Math.max(0, this.activeTransactions - 1);
    };
  }

  private maxConcurrentTransactions(): number {
    const raw = Number(process.env.POLYGLOT_MESH_MAX_CONCURRENCY);
    if (!Number.isInteger(raw) || raw < 1) {
      return DEFAULT_MAX_CONCURRENT_TRANSACTIONS;
    }

    return Math.min(raw, 10);
  }

  private normalizeBody(body: unknown): MeshTransactionRequest {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Request body must be a JSON object');
    }

    const input = body as Record<string, unknown>;
    const normalized: MeshTransactionRequest = {
      title: this.optionalString(input.title, 'title', MAX_STRING_LENGTH),
      description: this.optionalString(
        input.description,
        'description',
        MAX_DESCRIPTION_LENGTH,
      ),
      price: this.optionalPrice(input.price),
      category: this.optionalString(input.category, 'category', 64),
      location: this.optionalString(input.location, 'location', 80),
      currency: this.optionalString(input.currency, 'currency', 8),
      subcategory: this.optionalString(input.subcategory, 'subcategory', 64),
      county: this.optionalString(input.county, 'county', 80),
      lat: this.optionalCoordinate(input.lat, 'lat', -90, 90),
      lng: this.optionalCoordinate(input.lng, 'lng', -180, 180),
      imageIds: this.optionalStringArray(input.imageIds, 'imageIds'),
      attributes: this.optionalAttributes(input.attributes),
      publish: input.publish === true,
    };

    if (input.publish !== undefined && typeof input.publish !== 'boolean') {
      throw new BadRequestException('publish must be true or false');
    }

    if (input.sellerId !== undefined && input.sellerId !== null) {
      throw new BadRequestException('sellerId is derived from the auth token');
    }

    return normalized;
  }

  private authenticatedUserId(req: FastifyRequest): string {
    const user = (
      req as FastifyRequest & {
        user?: { sub?: string };
      }
    ).user;
    const sellerId = user?.sub;
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!sellerId || !uuidRegex.test(sellerId)) {
      throw new BadRequestException('Authenticated user id must be a UUID');
    }

    return sellerId;
  }

  private optionalString(
    value: unknown,
    field: string,
    maxLength: number,
  ): string | undefined {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }

    if (typeof value !== 'string') {
      throw new BadRequestException(`${field} must be a string`);
    }

    const trimmed = value.trim();
    if (trimmed.length > maxLength) {
      throw new BadRequestException(`${field} is too long`);
    }

    return trimmed;
  }

  private optionalPrice(value: unknown): number | undefined {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }

    const price = Number(value);
    if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) {
      throw new BadRequestException('price must be between 0 and 1000000');
    }

    return price;
  }

  private optionalCoordinate(
    value: unknown,
    field: string,
    min: number,
    max: number,
  ): number | undefined {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }

    const coordinate = Number(value);
    if (!Number.isFinite(coordinate) || coordinate < min || coordinate > max) {
      throw new BadRequestException(`${field} is out of range`);
    }

    return coordinate;
  }

  private optionalStringArray(
    value: unknown,
    field: string,
  ): string[] | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }

    if (!Array.isArray(value) || value.length > MAX_IMAGE_IDS) {
      throw new BadRequestException(`${field} must be a small string array`);
    }

    return value.map((item) => {
      if (typeof item !== 'string' || item.length > MAX_STRING_LENGTH) {
        throw new BadRequestException(`${field} contains an invalid item`);
      }
      return item;
    });
  }

  private optionalAttributes(
    value: unknown,
  ): Record<string, unknown> | undefined {
    if (value === undefined || value === null) {
      return undefined;
    }

    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('attributes must be an object');
    }

    if (JSON.stringify(value).length > MAX_ATTRIBUTES_BYTES) {
      throw new BadRequestException('attributes payload is too large');
    }

    return value as Record<string, unknown>;
  }
}
