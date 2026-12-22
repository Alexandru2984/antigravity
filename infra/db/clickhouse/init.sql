-- ============================================================
-- PolyMarket — ClickHouse Init
-- ============================================================
-- Filled by stream-processor from Kafka, read by analytics-service.
CREATE DATABASE IF NOT EXISTS polymarket_analytics;

CREATE TABLE IF NOT EXISTS polymarket_analytics.events (
    event_type   LowCardinality(String),       -- such as listings_created
    user_id      Nullable(String),
    listing_id   Nullable(String),
    category     Nullable(String),
    amount_cents Nullable(Int64),              -- smallest unit of the currency
    currency     LowCardinality(String) DEFAULT '',
    created_at   DateTime64(3)
) ENGINE = MergeTree()
PARTITION BY toYYYYMM(created_at)
ORDER BY (event_type, created_at)
TTL toDateTime(created_at) + INTERVAL 1 YEAR;

ALTER TABLE polymarket_analytics.events ADD COLUMN IF NOT EXISTS currency LowCardinality(String) DEFAULT '';
