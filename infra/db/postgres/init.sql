-- ============================================================
-- PolyMarket — PostgreSQL Init
-- Databases + schemas for all services using PG
-- ============================================================

-- Auth Service
SELECT 'CREATE DATABASE polymarket_auth'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'polymarket_auth')\gexec
\c polymarket_auth;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Schema mirrors the auth-service Ecto migration (priv/repo/migrations):
-- email_verified, last_login_at, and Ecto's inserted_at/updated_at timestamps.
CREATE TABLE IF NOT EXISTS users (
    id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email          VARCHAR(255) NOT NULL UNIQUE,
    password_hash  VARCHAR(255) NOT NULL,
    roles          TEXT[]       NOT NULL DEFAULT '{user}',
    is_active      BOOLEAN      NOT NULL DEFAULT true,
    email_verified BOOLEAN      NOT NULL DEFAULT false,
    last_login_at  TIMESTAMPTZ,
    inserted_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);


-- Profile Service
SELECT 'CREATE DATABASE polymarket_profiles'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'polymarket_profiles')\gexec
\c polymarket_profiles;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS profiles (
    user_id       UUID PRIMARY KEY,              -- auth.users.id (cross-service)
    display_name  VARCHAR(255),
    bio           TEXT,
    avatar_url    VARCHAR(500),
    phone         VARCHAR(30),
    location      VARCHAR(255),
    is_verified   BOOLEAN      NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Older installations have a mandatory username that nothing uses any more.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = current_schema()
                 AND table_name = 'profiles' AND column_name = 'username') THEN
        ALTER TABLE profiles ALTER COLUMN username DROP NOT NULL;
    END IF;
END $$;

-- Payment Service
SELECT 'CREATE DATABASE polymarket_payments'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'polymarket_payments')\gexec
\c polymarket_payments;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_status') THEN
        CREATE TYPE payment_status AS ENUM ('pending', 'processing', 'succeeded', 'failed', 'refunded');
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS transactions (
    id                UUID PRIMARY KEY,
    user_id           UUID           NOT NULL,      -- the buyer
    seller_id         UUID           NOT NULL,
    listing_id        VARCHAR(100)   NOT NULL,      -- MongoDB ObjectId as string
    listing_title     VARCHAR(200)   NOT NULL,
    amount_cents      BIGINT         NOT NULL CHECK (amount_cents > 0),
    currency          VARCHAR(3)     NOT NULL,
    status            payment_status NOT NULL DEFAULT 'pending',
    stripe_pi_id      VARCHAR(255),                 -- Stripe PaymentIntent ID
    created_at        TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

-- Older installations. No payment could be stored there, so the table is empty.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS seller_id UUID NOT NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS listing_title VARCHAR(200) NOT NULL;
ALTER TABLE transactions ALTER COLUMN amount_cents TYPE BIGINT;
DROP INDEX IF EXISTS idx_tx_user_id;
DROP INDEX IF EXISTS idx_tx_listing_id;
DROP INDEX IF EXISTS idx_tx_status;

CREATE INDEX IF NOT EXISTS idx_tx_buyer        ON transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_seller       ON transactions(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tx_stripe_pi_id ON transactions(stripe_pi_id);
-- A listing can only be sold once.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_sold  ON transactions(listing_id) WHERE status = 'succeeded';

-- Chat Service
SELECT 'CREATE DATABASE polymarket_chat'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'polymarket_chat')\gexec
\c polymarket_chat;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS conversations (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    listing_id    VARCHAR(100) NOT NULL,
    listing_title VARCHAR(200) NOT NULL DEFAULT '',
    listing_image TEXT,
    buyer_id      UUID         NOT NULL,
    seller_id     UUID         NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE(listing_id, buyer_id, seller_id),
    CHECK (buyer_id <> seller_id)
);

ALTER TABLE conversations ADD COLUMN IF NOT EXISTS listing_title VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS listing_image TEXT;

CREATE TABLE IF NOT EXISTS messages (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id       UUID        NOT NULL,
    content         TEXT        NOT NULL,
    is_read         BOOLEAN     NOT NULL DEFAULT false,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- blocked_id can no longer write to blocker_id.
CREATE TABLE IF NOT EXISTS blocks (
    blocker_id UUID        NOT NULL,
    blocked_id UUID        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (blocker_id, blocked_id)
);

DROP INDEX IF EXISTS idx_messages_conv_id;
DROP INDEX IF EXISTS idx_messages_sender_id;
DROP INDEX IF EXISTS idx_messages_listing_id;
DROP INDEX IF EXISTS idx_conv_buyer_seller;
CREATE INDEX IF NOT EXISTS idx_messages_page   ON messages(conversation_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(conversation_id) WHERE NOT is_read;
CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conv_buyer      ON conversations(buyer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conv_seller     ON conversations(seller_id, updated_at DESC);

-- Config Service (F#)
SELECT 'CREATE DATABASE polymarket_config'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'polymarket_config')\gexec
\c polymarket_config;

CREATE TABLE IF NOT EXISTS feature_flags (
    key         VARCHAR(100) PRIMARY KEY,
    value       JSONB        NOT NULL,
    description TEXT,
    enabled     BOOLEAN      NOT NULL DEFAULT true,
    rollout_pct INT          CHECK (rollout_pct BETWEEN 0 AND 100) DEFAULT 100,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_config (
    key         VARCHAR(200) PRIMARY KEY,
    value       TEXT         NOT NULL,
    secret      BOOLEAN      NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Admin Panel (Ruby/Rails)
SELECT 'CREATE DATABASE polymarket_admin'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'polymarket_admin')\gexec
-- Rails will manage its own schema via migrations

-- Restore a guaranteed default connection.
\c postgres;
SELECT 'PolyMarket PostgreSQL init complete.' AS status;
