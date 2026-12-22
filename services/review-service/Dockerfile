# ── Base ─────────────────────────────────────────────────────
FROM dunglas/frankenphp:1.11-php8.3-alpine AS base
RUN apk upgrade --no-cache && install-php-extensions pdo_mysql rdkafka
WORKDIR /app

# ── Test stage ───────────────────────────────────────────────
FROM base AS test
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
COPY composer.json composer.lock ./
RUN composer install --no-interaction --no-progress
COPY . .
RUN vendor/bin/pint --test && vendor/bin/phpunit && touch /tmp/tests-passed

# ── Build stage ──────────────────────────────────────────────
FROM base AS builder
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
COPY composer.json composer.lock ./
RUN composer install --no-dev --classmap-authoritative --no-scripts --no-interaction --no-progress
COPY . .
COPY --from=test /tmp/tests-passed /tmp/tests-passed
# Writes the package manifest now, so that the container can run read-only.
RUN composer dump-autoload --no-dev --classmap-authoritative \
    && php artisan package:discover \
    && rm -rf tests phpunit.xml

# ── Runtime stage ─────────────────────────────────────────────
FROM base
# The binary asks for the right to bind low ports. Containers that drop all
# capabilities refuse to start it like that, and it is not needed here.
RUN setcap -r /usr/local/bin/frankenphp && adduser -D -s /sbin/nologin app
COPY --from=builder /app /app

ENV APP_ENV=production LOG_CHANNEL=stderr CACHE_STORE=array \
    XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp
USER app
EXPOSE 4009

HEALTHCHECK --interval=30s --timeout=5s \
    CMD wget -qO- "http://127.0.0.1:${PORT:-4009}/api/health" || exit 1

CMD ["sh", "-c", "php artisan migrate --force && exec frankenphp php-server --root public --listen :${PORT:-4009}"]
