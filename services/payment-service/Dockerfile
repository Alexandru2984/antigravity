# ── Build stage ──────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS builder
WORKDIR /app
COPY PaymentService.csproj .
RUN dotnet restore
COPY . .
RUN dotnet publish PaymentService.csproj -c Release -o /publish --no-restore

# ── Runtime stage ─────────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine
RUN apk upgrade --no-cache
WORKDIR /app
COPY --from=builder /publish .

# Diagnostics need a writable directory, which the read-only container lacks.
ENV DOTNET_EnableDiagnostics=0 PORT=4006
USER app
EXPOSE 4006

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
    CMD wget -qO- "http://127.0.0.1:${PORT:-4006}/health" || exit 1

ENTRYPOINT ["dotnet", "PaymentService.dll"]
