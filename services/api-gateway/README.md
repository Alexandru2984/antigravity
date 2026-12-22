# api-gateway

The only backend service reachable from the public edge (NestJS on Fastify, port 4000).

- **Authentication** – verifies RS256 access tokens issued by `auth-service` (pinned
  algorithm, issuer and token type). Public routes still attach the caller's identity
  when a valid token is present.
- **Authorisation** – `@Roles('admin')` guards moderation and analytics.
- **Rate limiting** – per client address (IPv6 grouped by /64), applied before
  authentication. The address comes from the trusted proxy chain only.
- **Proxying** – strips client-supplied identity headers, injects the verified identity and
  the internal service token, re-encodes every path segment and filters response headers.
- **Polyglot mesh** – orchestrates the demo workers under `/api/v1/polyglot-mesh`.

## Configuration

| Variable | Required | Purpose |
|---|---|---|
| `JWT_PUBLIC_KEY` | yes | PEM used to verify access tokens |
| `INTERNAL_SERVICE_TOKEN` | yes | Shared secret proving a request came through the gateway |
| `CORS_ORIGINS` | no | Comma-separated allowed origins |
| `TRUSTED_PROXIES` | no | Proxies allowed to set `X-Forwarded-For` (default: private networks) |
| `GATEWAY_BODY_LIMIT_MB` | no | Request body cap, 1–50 (default 10) |
| `*_SERVICE_URL` | no | Upstream locations; defaults match the Compose network |

## Development

```bash
npm ci
npm test
npm run lint && npm run typecheck
```
