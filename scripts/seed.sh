#!/usr/bin/env bash
# Adds demo accounts, listings, follows, offers and messages to a running stack.
# Everything goes through the public API, so the data is what people would create.

set -euo pipefail

CONFIRMATION_TOKEN="add-demo-data"

if [[ "${1:-}" == "--$CONFIRMATION_TOKEN" ]]; then
  POLYMARKET_SEED_CONFIRM="$CONFIRMATION_TOKEN"
fi

if [[ "${POLYMARKET_SEED_CONFIRM:-}" != "$CONFIRMATION_TOKEN" ]]; then
  cat >&2 <<MESSAGE
ERROR: Refusing to add demo data without explicit confirmation.

Demo listings are visible to every visitor. Nothing existing is changed.
  POLYMARKET_SEED_CONFIRM=$CONFIRMATION_TOKEN bash scripts/seed.sh
  bash scripts/seed.sh --$CONFIRMATION_TOKEN
MESSAGE
  exit 2
fi

# Runs inside the gateway container: the API is not published on the host.
docker exec -i -e SEED_API="${SEED_API:-http://127.0.0.1:4000/api/v1}" \
  "${SEED_CONTAINER:-polymarket-api-gateway}" node --input-type=module - \
  <"$(dirname "${BASH_SOURCE[0]}")/seed.mjs"
