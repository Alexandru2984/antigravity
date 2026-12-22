# Security and correctness audit, 22 December 2026

| | |
|---|---|
| Audited revision | `80f3ef0` (file and line references below point to it) |
| Fixed on top of it | `05958f0` and later, all dated 2026-12-22 |
| Scope | Gateway, frontend, every service in `services/`, Compose files, Nginx, scripts, CI, Kubernetes chart |
| Out of scope | The live host, the cluster, DNS, Cloudflare, the Stripe account |

## Method

1. Read each entry point and followed it to storage: validation, identity, authorization, events.
2. Reproduced problems on an isolated copy of the Compose stack, with its own network, volumes
   and secrets. No live service was touched.
3. Wrote a regression test for a fix wherever the service has a test suite.
4. Ran dependency audits: `npm audit`, `mix hex.audit`/advisories, `cargo audit`, `pip-audit`,
   `composer audit`, `bundler-audit`, `dotnet list package --vulnerable`.
5. Checked the result end to end in a real browser (`frontend/e2e/live.spec.ts`).

Severity reflects what an ordinary visitor or member could do on a public installation.

## Critical

| # | Finding | Where | Fix |
|---|---|---|---|
| C1 | Registration accepted `roles`, `is_active` and `email_verified`, so anybody could sign up as an administrator | `auth-service/lib/auth_service/accounts/user.ex:21` | Only e-mail and password are read · `4de2fb7` |
| C2 | Any member could join `room:<listing>` and read or write every private conversation about it | `chat-service/lib/chat_service_web/channels/room_channel.ex:6` | Conversations belong to a buyer and a seller; membership is checked on join and on every read · `809bbe1` |
| C3 | An encoded `..%2f` in a public address reached internal routes of the services, with the internal token attached | `api-gateway/src/proxy/proxy.controller.ts:52` | Paths are decoded, checked and rebuilt; dot segments and encoded separators are refused · `05958f0` |
| C4 | The buyer's browser chose the amount to pay | `payment-service/Endpoints/PaymentEndpoints.cs:32` | The amount comes from the listing or the accepted offer; payment happens in Stripe Checkout · `8ae9917` |
| C5 | The admin panel had authentication switched off | `admin-panel/config/initializers/active_admin.rb:5` | Replaced by a small read-only panel with a password, not published · `9afb464` |

## High

| # | Finding | Where | Fix |
|---|---|---|---|
| H1 | Uploaded pictures kept GPS position and camera data | `image-service/src/ImageController.cpp` | Pictures are re-encoded in three sizes without metadata · `f07d2e5` |
| H2 | The object store was used with root credentials, and unchecked keys became part of its address | `image-service/src/MinioClient.cpp:48` | Keys must match the generated format; the bucket is private · `f07d2e5` |
| H3 | Refresh tokens were stored in clear, could be used twice in a race and survived suspension | `auth-service` sessions | Hashed, rotated atomically, reuse ends the session, suspension revokes all · `4de2fb7` |
| H4 | No limit on password guessing per account | `auth-service` login | Lockout per account and address · `4de2fb7` |
| H5 | Rate limits trusted the first `X-Forwarded-For` value, which the client writes | `api-gateway/src/rate-limit/rate-limit.ts:59`, `infra/nginx/nginx.conf:81` | Only the known proxy chain is trusted; Nginx overwrites the header · `05958f0`, `f757cec` |
| H6 | Feature flags could be changed without signing in | `config-service/Program.fs:70` | Administrators only · `9c64577` |
| H7 | Recommendations, reports and statistics of other people were readable by id or without an account | `ml-service/ml_service/routers/ml.py:14`, `analytics-service/analytics_service/routers/analytics.py:8` | Identity comes from the token; reports are for administrators · `06734f4`, `1418d36` |
| H8 | Anybody could review anybody, without having dealt with them | `review-service/app/Http/Controllers/ReviewController.php:32` | A review needs an accepted offer or a payment, once per deal · `716ce88` |
| H9 | Hidden and removed listings stayed readable; seller edits always failed | `listing-service` | One visibility rule for every read; edits validated and tested · `d8d2454` |
| H10 | Dozens of advisories in Elixir packages, several critical (`ssl_verify_fun`, `jose`, `cowboy`, `cowlib`) | `mix.lock` of four services | Updated · `764a538` |
| H11 | `minio/minio` no longer receives images or fixes | `infra/docker-compose.yml:377` | Maintained build, pinned by digest · `f07d2e5` |
| H12 | The polyglot lab published every draft it analysed and returned internal addresses | `api-gateway/src/compute.controller.ts` | Analysis publishes nothing; errors are generic · `432928d` |

## Medium

- **Access tokens**: issuer and type were not checked. Now pinned, in the gateway and in every
  service that reads tokens itself. `05958f0`, `514a23d`
- **Nginx**: published on all interfaces, one shared rate limit for every visitor behind the
  tunnel, no WebSocket routes. Now bound to loopback, limited per visitor. `f757cec`
- **Error messages** exposed internals (`inspect(reason)`, exception texts). Now generic, with the
  detail in the log. `4de2fb7`, `514a23d`
- **Fallback secrets**: a default `SECRET_KEY_BASE` and a default database password started the
  services with public values. Now they refuse to start. `4de2fb7`, `9c64577`
- **Profiles** accepted `javascript:` addresses as avatars and lost fields on partial edits.
  `514a23d`
- **Webhooks** were not idempotent, and a malformed signature produced a 500. `8ae9917`
- **Events**: notification topics did not match the producers, one bad search message blocked the
  consumer, and neither analytics writer worked. `26588c2`, `c375ab9`, `1418d36`
- **Account deletion** left data behind in other services. A `user.deleted` event now erases it.
  `514a23d`, `06734f4` and others
- **Runtimes without support**: .NET 8, Akka 2.6, Next.js 15, PHP's development server and old
  Alpine and Debian images were replaced.
- **Demo data** contained a known password. The seed now generates one and goes through the public
  API. `7d987e4`
- **Backups** were readable by every account on the host. `deploy/backup/backup-databases.sh`
- **Secrets** reached services that never used them, for example the password of the session store.
  Removed from Compose and from the chart.
- **Data stores** ran releases without fixes. MySQL 8.4, ClickHouse 26.8, OpenSearch 2.19,
  Neo4j 5.26, Kafka 7.9 and Nginx 1.30 replace them; the upgrade kept the data of a filled
  installation.
- **Visits** were counted on every read, so preloading and crawlers inflated them. `ed77a41`

## Found while running the whole system

These were invisible in the separate test suites.

- MongoDB aborts at Docker's default limit of 1,024 open files. The limit is now 64,000. `3137802`
- The search service did not start in production and could not reach OpenSearch over TLS.
  `5146dee`, `38e9755`
- `deploy.sh` never started one of the lab nodes, and `make quickstart` added demo data before
  the API existed. `6098350`
- After a Kafka outage the listing service waited five seconds for every queued error, which
  delayed events by up to an hour. It now catches up at once.

## Still open

| Item | Exposure | What it needs |
|---|---|---|
| Stripe test keys that were once committed | Listed in `deploy/SECURITY-NOTES.md` | The owner revokes them in the Stripe dashboard |
| An old environment backup remains in the public Git history | Its values were rotated according to `deploy/SECURITY-NOTES.md`; this audit did not verify that | The owner confirms, and decides whether to rewrite history |
| No e-mail provider: addresses are not verified and passwords cannot be reset | Account recovery | An account with a provider, such as Resend, and a sending domain |
| Payments arrive in the platform's own Stripe account | Legal and accounting | Stripe Connect, before real money is handled |
| Search does not verify the certificate of OpenSearch | Private Docker network only | A certificate authority for internal services |
| RUSTSEC-2026-0543 in `chrono`, required by the MongoDB driver | Not reached by our code | A driver release |
| The statistics writer can count a batch twice after a crash | Accuracy only | Accepted |
| Observability images (Grafana, Loki, Jaeger, collector) are old | Not published | An update when that stack is used |
| Rate limits of the gateway are kept per process | Several replicas multiply them; Nginx still limits | A shared store, when replicas are used |
| Most third-party GitHub Actions follow a version tag; only the Trivy one is pinned to a commit | CI only, with a read-mostly token | Pinning, kept current by Dependabot |
| Kubernetes templates were reviewed, not applied | – | A test cluster |

## Verification

Run on the isolated stack, on the final code unless noted:

| Check | Result |
|---|---|
| `live.spec.ts`: two people from sign-up to review and account deletion | passed, also right after a simulated Kafka outage |
| `site.spec.ts`: desktop and phone, on a made-up API | 18 of 18 |
| Unit and integration suites: gateway 75, listing 34, frontend 26, auth 25, analytics 11, ML 8 | all passed |
| Search suite | 28 passed; 6 need OpenSearch and run in CI |
| Suites of the other services | passed when each service last changed |
| Forged, altered, valid and repeated payment webhooks through Nginx | refused, refused, accepted, ignored |
| In-place upgrade of the data stores | same reviews, events, graph nodes, documents and topics |
| Polyglot lab | every consulted node answered |
| CI guards on the Compose files and scripts | 21 of 21 |
| Trivy on the images of all 17 application services (HIGH and CRITICAL) | clean, after replacing the bases of six images and old lz4 and Jackson releases in two |
| Semgrep on services, libraries and frontend | clean; three false positives are marked in the code |
| Gitleaks on the whole history | clean, except the known items listed in `.gitleaksignore` |

Not verified: a real Stripe account, the observability stack, Kubernetes, and upgrades of volumes
created by `minio/minio`. The new MinIO image runs as user 65532, so those volumes need
`chown -R 65532:65532` once.
