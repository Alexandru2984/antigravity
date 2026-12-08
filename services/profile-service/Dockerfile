# ── Builder ────────────────────────────────────────────────────
FROM gradle:8.8-jdk21 AS builder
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
  CMD ["java", "-jar", "app.jar", "--health"]
CMD ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=75.0", "-jar", "app.jar"]
