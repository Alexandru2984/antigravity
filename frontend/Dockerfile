FROM node:24-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# The server is a single file; without npm there is less to patch.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
  && addgroup -S polymarket && adduser -S nextjs -G polymarket

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:polymarket /app/.next/standalone ./
COPY --from=builder --chown=nextjs:polymarket /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/robots.txt || exit 1

CMD ["node", "server.js"]
