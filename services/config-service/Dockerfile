# ── Build stage ──────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS builder
WORKDIR /app
COPY ConfigService.fsproj .
RUN dotnet restore
COPY *.fs ./
RUN dotnet publish -c Release -o /publish --no-restore

# ── Runtime stage ─────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine
RUN apk upgrade --no-cache
WORKDIR /app
COPY --from=builder /publish .

# Diagnostics need a writable directory, which the read-only container lacks.
ENV DOTNET_EnableDiagnostics=0 PORT=4014
USER app
EXPOSE 4014

HEALTHCHECK --interval=30s --timeout=5s \
    CMD wget -qO- "http://127.0.0.1:${PORT:-4014}/health" || exit 1

ENTRYPOINT ["dotnet", "ConfigService.dll"]
