FROM sbtscala/scala-sbt:eclipse-temurin-jammy-17.0.10_7_1.9.9_2.13.13 AS builder
WORKDIR /app
COPY build.sbt .scalafmt.conf ./
COPY project ./project
RUN sbt update
COPY src/ ./src/
RUN sbt test assembly

FROM eclipse-temurin:21-jre-alpine
RUN apk upgrade --no-cache && addgroup -S polymarket && adduser -S app -G polymarket
WORKDIR /app
COPY --from=builder --chown=app:polymarket /app/target/scala-2.13/stream-processor.jar ./app.jar
USER app
EXPOSE 4013
HEALTHCHECK --interval=15s --timeout=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-4013}/health" || exit 1
CMD ["java", "-XX:+UseContainerSupport", "-XX:MaxRAMPercentage=75.0", "-jar", "app.jar"]
