import {
  All,
  Controller,
  Delete,
  Get,
  Logger,
  Post,
  Put,
  Req,
  Res,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/auth.guard';
import type { FastifyRequest, FastifyReply } from 'fastify';
import * as http from 'http';
import * as https from 'https';
import {
  AUTH_RATE_LIMIT,
  IMAGE_RATE_LIMIT,
  UPLOAD_RATE_LIMIT,
} from '../rate-limit/rate-limit';
import { Roles } from '../auth/roles.guard';
import {
  requestHeadersForUpstream,
  responseHeadersForClient,
} from './proxy-headers';
import { buildUpstreamPath } from './upstream-path';

const INTERNAL_SERVICE_TOKEN_HEADER = 'x-internal-service-token';
const UPSTREAM_TIMEOUT_MS = 30_000;
const INTERNAL_TOKEN_SERVICES = new Set([
  'listings',
  'images',
  'payments',
  'feed',
  'reviews',
  'chat',
  'notifications',
  'ml',
  'analytics',
  'config',
]);

// ── Service route map ──────────────────────────────────────────
export const SERVICE_MAP: Record<string, string> = {
  auth: process.env.AUTH_SERVICE_URL ?? 'http://auth-service:4001',
  listings: process.env.LISTING_SERVICE_URL ?? 'http://listing-service:4002',
  search: process.env.SEARCH_SERVICE_URL ?? 'http://search-service:4003',
  images: process.env.IMAGE_SERVICE_URL ?? 'http://image-service:4004',
  notifications:
    process.env.NOTIFICATION_SERVICE_URL ?? 'http://notification-service:4005',
  payments: process.env.PAYMENT_SERVICE_URL ?? 'http://payment-service:4006',
  profiles: process.env.PROFILE_SERVICE_URL ?? 'http://profile-service:4007',
  feed: process.env.FEED_SERVICE_URL ?? 'http://feed-service:4008',
  reviews: process.env.REVIEW_SERVICE_URL ?? 'http://review-service:4009',
  analytics:
    process.env.ANALYTICS_SERVICE_URL ?? 'http://analytics-service:4010',
  chat: process.env.CHAT_SERVICE_URL ?? 'http://chat-service:4011',
  ml: process.env.ML_SERVICE_URL ?? 'http://ml-service:4012',
  config: process.env.CONFIG_SERVICE_URL ?? 'http://config-service:4014',
};

// ── Helper to extract wildcard path from Fastify params ────────
function wildcardPath(req: FastifyRequest): string {
  return (req.params as Record<string, string>)['*'] ?? '';
}

@Controller('api/v1')
export class ProxyController {
  private readonly logger = new Logger(ProxyController.name);

  // ── Auth (public — login/register/refresh) ───────────────────
  @Public()
  @Throttle({ default: AUTH_RATE_LIMIT })
  @All('auth/*')
  proxyAuth(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    // auth-service routes live under /auth/*, so keep the prefix when proxying.
    return this.proxyRequest(req, res, 'auth', 'auth/' + wildcardPath(req));
  }

  // ── Listings ─────────────────────────────────────────────────
  @Public()
  @Get('listings/*')
  proxyListingsRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'listings',
      'listings/' + wildcardPath(req),
    );
  }

  @Public()
  @Get('listings')
  proxyListingsRootRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'listings', 'listings');
  }

  @Post('listings')
  proxyListingsRootCreate(
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
  ) {
    return this.proxyRequest(req, res, 'listings', 'listings');
  }

  @Public()
  @Post('listings/:id/view')
  proxyListingView(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    const { id } = req.params as { id: string };
    return this.proxyRequest(req, res, 'listings', `listings/${id}/view`);
  }

  @Post('listings/*')
  proxyListingsPost(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'listings',
      'listings/' + wildcardPath(req),
    );
  }

  @Put('listings/*')
  proxyListingsPut(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'listings',
      'listings/' + wildcardPath(req),
    );
  }

  @Delete('listings/*')
  proxyListingsDelete(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'listings',
      'listings/' + wildcardPath(req),
    );
  }

  // ── Offers, saved searches, moderation (listing-service) ─────
  @All('offers')
  proxyOffersRoot(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'listings', 'offers');
  }

  @All('offers/*')
  proxyOffers(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'listings',
      'offers/' + wildcardPath(req),
    );
  }

  @All('saved-searches')
  proxySavedSearchesRoot(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'listings', 'saved-searches');
  }

  @All('saved-searches/*')
  proxySavedSearches(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'listings',
      'saved-searches/' + wildcardPath(req),
    );
  }

  @Roles('admin')
  @All('moderation/*')
  proxyModeration(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'listings',
      'moderation/' + wildcardPath(req),
    );
  }

  // ── Search (public, read-only) ───────────────────────────────
  @Public()
  @Get('search')
  proxySearchRoot(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'search', 'api/search');
  }

  @Public()
  @Get('search/suggest')
  proxySearchSuggest(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'search', 'api/search/suggest');
  }

  // ── Images ───────────────────────────────────────────────────
  @Public()
  @Throttle({ default: IMAGE_RATE_LIMIT })
  @Get('images/*')
  proxyImagesRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'images', 'images/' + wildcardPath(req));
  }

  @Post('images/upload')
  @Throttle({ default: UPLOAD_RATE_LIMIT })
  proxyImagesUpload(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'images', 'images/upload');
  }

  // ── Notifications ────────────────────────────────────────────
  @All('notifications')
  proxyNotificationsRoot(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'notifications', 'notifications');
  }

  @All('notifications/*')
  proxyNotifications(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'notifications',
      'notifications/' + wildcardPath(req),
    );
  }

  // ── Payments ─────────────────────────────────────────────────
  @Public()
  @Post('payments/webhook')
  proxyPaymentsWebhook(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'payments', 'payments/webhook');
  }

  @Public()
  @Get('payments/config')
  proxyPaymentsConfig(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'payments', 'payments/config');
  }

  @Get('payments')
  proxyPaymentsList(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'payments', 'payments');
  }

  @All('payments/*')
  proxyPayments(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'payments',
      'payments/' + wildcardPath(req),
    );
  }

  // ── Profiles (public read, owner write) ──────────────────────
  @Public()
  @Get('profiles')
  proxyProfilesBatchRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'profiles', 'profiles');
  }

  @Public()
  @Get('profiles/*')
  proxyProfilesRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'profiles',
      'profiles/' + wildcardPath(req),
    );
  }

  @Put('profiles/*')
  proxyProfiles(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'profiles',
      'profiles/' + wildcardPath(req),
    );
  }

  @All('me/profile')
  proxyMyProfile(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'profiles', 'me/profile');
  }

  // ── Feed ─────────────────────────────────────────────────────
  @Public()
  @Get('feed')
  proxyFeedRootRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'feed', 'feed/');
  }

  @Public()
  @Get('feed/*')
  proxyFeedRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'feed', 'feed/' + wildcardPath(req));
  }

  @Post('feed/*')
  proxyFeedPost(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'feed', 'feed/' + wildcardPath(req));
  }

  @Delete('feed/*')
  proxyFeedDelete(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'feed', 'feed/' + wildcardPath(req));
  }

  // ── Reviews ──────────────────────────────────────────────────
  @Public()
  @Get('reviews')
  proxyReviewsRootRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'reviews', 'api/reviews');
  }

  @Public()
  @Get('reviews/*')
  proxyReviewsRead(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'reviews',
      'api/reviews/' + wildcardPath(req),
    );
  }

  @Post('reviews')
  proxyReviewsRootCreate(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'reviews', 'api/reviews');
  }

  @Post('reviews/*')
  proxyReviewsPost(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'reviews',
      'api/reviews/' + wildcardPath(req),
    );
  }

  @Put('reviews/*')
  proxyReviewsPut(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'reviews',
      'api/reviews/' + wildcardPath(req),
    );
  }

  @Delete('reviews/*')
  proxyReviewsDelete(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'reviews',
      'api/reviews/' + wildcardPath(req),
    );
  }

  // ── Chat (REST part; the WebSocket goes straight through nginx) ─
  @All('conversations')
  proxyConversationsRoot(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'chat', 'conversations');
  }

  @All('conversations/*')
  proxyConversations(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'chat',
      'conversations/' + wildcardPath(req),
    );
  }

  // ── Recommendations ──────────────────────────────────────────
  // The user id always comes from the verified token, never from the URL.
  @Get('recommendations')
  proxyRecommendations(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'ml', 'ml/recommendations');
  }

  @Post('recommendations/views')
  proxyRecommendationViews(
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
  ) {
    return this.proxyRequest(req, res, 'ml', 'ml/events/view');
  }

  // ── Analytics (admin only) ───────────────────────────────────
  @Roles('admin')
  @Get('analytics/*')
  proxyAnalytics(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(
      req,
      res,
      'analytics',
      'analytics/' + wildcardPath(req),
    );
  }

  // ── Feature flags (public read, admin write) ─────────────────
  @Public()
  @Get('flags')
  proxyFlags(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.proxyRequest(req, res, 'config', 'config/flags');
  }

  @Roles('admin')
  @Put('flags/:name')
  proxyFlagUpdate(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    const { name } = req.params as { name: string };
    return this.proxyRequest(req, res, 'config', 'config/flags/' + name);
  }

  // ── Core proxy logic ─────────────────────────────────────────
  private async proxyRequest(
    req: FastifyRequest,
    res: FastifyReply,
    service: string,
    path: string,
  ): Promise<void> {
    const targetBase = SERVICE_MAP[service];
    if (!targetBase) {
      throw new HttpException(
        `Unknown service: ${service}`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    const queryStart = req.url.indexOf('?');
    const targetUrl = new URL(buildUpstreamPath(path), targetBase);
    targetUrl.search = queryStart === -1 ? '' : req.url.slice(queryStart);

    const headers = this.buildProxyHeaders(req, service, targetUrl);

    return new Promise((resolve) => {
      const protocol = targetUrl.protocol === 'https:' ? https : http;
      const options: http.RequestOptions = {
        hostname: targetUrl.hostname,
        port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
        path: targetUrl.pathname + targetUrl.search,
        method: req.method,
        headers,
        timeout: UPSTREAM_TIMEOUT_MS,
      };

      const proxyReq = protocol.request(options, (proxyRes) => {
        proxyRes.on('close', resolve);
        // Hand the stream to Fastify instead of piping into res.raw: piping
        // bypasses the reply and silently drops every header set on it.
        void res
          .status(proxyRes.statusCode ?? 502)
          .headers(responseHeadersForClient(proxyRes.headers, service))
          .send(proxyRes);
      });

      let timedOut = false;
      proxyReq.on('timeout', () => {
        timedOut = true;
        proxyReq.destroy(new Error('upstream timed out'));
      });

      // Stop work upstream when the browser goes away.
      res.raw.on('close', () => proxyReq.destroy());

      proxyReq.on('error', (err) => {
        if (!res.sent && !res.raw.destroyed) {
          this.logger.error(`Proxy error for ${service}: ${err.message}`);
          void res.status(timedOut ? 504 : 502).send({
            statusCode: timedOut ? 504 : 502,
            error: timedOut ? 'Gateway Timeout' : 'Bad Gateway',
            message: `Service ${service} is unavailable`,
          });
        }
        resolve();
      });

      // rawBody is set for JSON/text/urlencoded; binary/multipart bodies are
      // buffered by the custom content-type parser and land on req.body.
      const rawBody = (req as unknown as Record<string, unknown>).rawBody;
      const bodyBuf = Buffer.isBuffer((req as { body?: unknown }).body)
        ? ((req as { body?: unknown }).body as Buffer)
        : undefined;
      const forwardBody = (rawBody as Buffer) ?? bodyBuf;
      if (forwardBody) {
        proxyReq.write(forwardBody);
        proxyReq.end();
        return;
      }

      if (this.hasRequestBody(req)) {
        req.raw.pipe(proxyReq);
        return;
      }

      proxyReq.end();
    });
  }

  private hasRequestBody(req: FastifyRequest): boolean {
    return !['GET', 'HEAD'].includes(req.method.toUpperCase());
  }

  private buildProxyHeaders(
    req: FastifyRequest,
    service: string,
    targetUrl: URL,
  ): http.OutgoingHttpHeaders {
    const headers = requestHeadersForUpstream(req.headers, service);

    headers.host = targetUrl.host;
    headers['x-forwarded-for'] = req.ip ?? '';
    headers['x-request-id'] = req.headers['x-request-id'] ?? '';

    const user = (
      req as FastifyRequest & {
        user?: { sub?: string; email?: string; roles?: string[] };
      }
    ).user;
    if (user?.sub) {
      headers['x-user-id'] = user.sub;
      if (user.email) {
        headers['x-user-email'] = user.email;
      }
      if (Array.isArray(user.roles)) {
        headers['x-user-roles'] = user.roles.join(',');
      }
    }

    if (INTERNAL_TOKEN_SERVICES.has(service)) {
      const token = process.env.INTERNAL_SERVICE_TOKEN;
      if (!token) {
        throw new HttpException(
          'INTERNAL_SERVICE_TOKEN is not configured',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      headers[INTERNAL_SERVICE_TOKEN_HEADER] = token;
    }

    return headers;
  }
}
