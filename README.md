# PolyMarket

A classifieds marketplace built as a set of small services in many languages. People publish
listings, search, chat, make offers, review each other and get notified live. The interface is
in Romanian.

## What it does

- **Listings**: category fields, up to 12 pictures, price history, price suggestions from
  comparable listings, renewal after 30 days
- **Search**: typo tolerant, suggestions while typing, filters with counts, distance, saved
  searches that announce new matches
- **People**: public profiles, following, favourites, private live chat with read receipts and
  blocking, offers, reviews after an agreed deal
- **Payments**: Stripe Checkout, confirmed by signed webhooks
- **Accounts**: sessions per device, password change, erasure across all services
- **Moderation**: reports, account suspension, a site-wide message, statistics
- **Site**: server rendered, responsive, dark mode, installable, structured data and sitemap
- **Polyglot lab**: one draft listing passes through 17 nodes in 17 languages (`/laborator`)

## Architecture

```
            Browser
               │ HTTPS, WebSocket
             Nginx ─────────────── only published ports
      ┌────────┼───────────────┐
   Next.js  API gateway   chat / notifications (WebSocket)
               │  verifies the JWT, attaches identity + internal token
   ┌───────────┴──────────── services ─────────────┐
   └──────── Kafka ──── events between services ───┘
```

| Service | Built with | Stores data in |
|---|---|---|
| `frontend` | TypeScript, Next.js | – |
| `api-gateway` | TypeScript, NestJS | – |
| `auth-service` | Elixir, Phoenix | PostgreSQL, Redis |
| `listing-service` | Rust, Axum | MongoDB |
| `search-service` | Java, Spring Boot | OpenSearch |
| `image-service` | C++, Drogon, libvips | MinIO |
| `chat-service`, `notification-service` | Elixir, Phoenix Channels | PostgreSQL |
| `payment-service` | C#, ASP.NET Core | PostgreSQL |
| `profile-service` | Kotlin, Ktor | PostgreSQL |
| `feed-service` | Go, chi | Redis |
| `review-service` | PHP, Laravel | MySQL |
| `analytics-service` | Python, FastAPI | ClickHouse (reads) |
| `stream-processor` | Scala, Pekko Streams | ClickHouse (writes) |
| `ml-service` | Python, FastAPI | Neo4j |
| `config-service` | F#, Giraffe | PostgreSQL |
| `admin-panel` | Ruby, Rails | read only, not published |
| `contract-validator` | Haskell, Servant | – |

The other nodes of the lab: Prolog, Clojure, Nim, Julia, R, COBOL, x86-64 assembly, Zig,
Brainfuck, Odin, PHP, Swift, Scala, Lua and Elixir. Switch them off with
`POLYGLOT_MESH_ENABLED=false`.

## Run it

Needs Docker with Compose v2, about 16 GB of free memory and `make`.

```bash
cp .env.example .env      # fill in every value; the script refuses placeholders
mkdir -p infra/nginx/ssl  # fullchain.pem and privkey.pem, for example from mkcert
POLYMARKET_SEED_CONFIRM=add-demo-data make quickstart
```

`quickstart` creates the JWT key pair in `infra/keys/` when it is missing, builds and starts
everything, then adds demo accounts and listings through the public API. Without demo data, run
`bash scripts/deploy.sh`. The site answers on `https://localhost`, bound to loopback unless
`NGINX_BIND` says otherwise.

```bash
make admin EMAIL=you@example.com   # make a registered account an administrator
bash scripts/health-check.sh       # state of every container
make help                          # everything else
```

Stripe needs `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`; the webhook address is
`/api/v1/payments/webhook`. Without them the rest of the site works and payments are refused.

### Frontend only

```bash
cd frontend && npm ci
API_URL=http://localhost:4000 npm run dev
```

## Tests

```bash
make test                   # every service; needs their toolchains and databases
make test-listing-service   # one service
make test-e2e               # the site in a real browser, on top of a made-up API
```

`frontend/e2e/live.spec.ts` follows two people from sign-up to review on a running installation:

```bash
cd frontend && PLAYWRIGHT_BASE_URL=https://localhost npx playwright test live.spec.ts
```

It creates accounts and a listing, then deletes the accounts. Each service also has its own
workflow in `.github/workflows/`, next to dependency, secret and static analysis scans.

## Security

- Only Nginx is published. Containers run unprivileged, without capabilities, mostly read-only.
- Access tokens are RS256 and short lived. Refresh tokens rotate, are stored hashed, and reuse
  signs the session out.
- The gateway drops identity headers sent by clients and proves itself to services with
  `INTERNAL_SERVICE_TOKEN`.
- Pictures are re-encoded, which removes location and camera data.
- Secrets live in `.env` or, encrypted with SOPS, in `deploy/secrets/`.

The last audit, with what is still open, is in [`docs/audits/`](docs/audits/).

## Layout

```
frontend/    site                       contracts/  OpenAPI and Protobuf
services/    one folder per service     deploy/     Kubernetes chart, backups, schemas, secrets
infra/       Compose files, Nginx, DBs  scripts/    deploy, health check, seed, tests
libs/        perf-lib (Zig, C, WASM), an experiment that no service uses yet
```

## License

Made for learning; no licence is granted yet.
