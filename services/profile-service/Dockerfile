# ── Builder ────────────────────────────────────────────────────
FROM gradle:8.14-jdk21 AS builder
WORKDIR /app
COPY build.gradle.kts settings.gradle.kts ./
COPY src ./src
RUN gradle test buildFatJar --no-daemon

# ── Runner ─────────────────────────────────────────────────────
FROM eclipse-temurin:21-jre-alpine AS runner
RUN apk upgrade --no-cache && addgroup -S polymarket && adduser -S profile -G polymarket
WORKDIR /app
COPY --from=builder --chown=profile:polymarket /app/build/libs/profile-service-fat.jar ./app.jar
USER profile
EXPOSE 4007
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-4007}/health" || exit 1
CMD ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=75.0", "-jar", "app.jar"]
