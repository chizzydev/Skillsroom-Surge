-- Provider-ready collections foundation.
-- These tables do not automate top-ups yet. They create a neutral record of
-- what Skillsroom asked to collect, what a provider/manual proof reported, and
-- what webhook payloads arrived for later automated reconciliation.

DO $$ BEGIN
  CREATE TYPE payment_intent_status AS ENUM (
    'requires_payment',
    'submitted',
    'processing',
    'succeeded',
    'failed',
    'cancelled',
    'expired'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE payment_intent_purpose AS ENUM (
    'wallet_topup'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE payment_collection_method AS ENUM (
    'manual_bank_transfer',
    'provider_checkout',
    'virtual_account'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE provider_transaction_status AS ENUM (
    'submitted',
    'pending',
    'successful',
    'failed',
    'reversed',
    'mismatched',
    'ignored'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE payment_webhook_event_status AS ENUM (
    'received',
    'verified',
    'processed',
    'ignored',
    'failed'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_reference TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  wallet_account_id UUID REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  purpose payment_intent_purpose NOT NULL,
  collection_method payment_collection_method NOT NULL,
  provider_code TEXT NOT NULL DEFAULT 'manual' CHECK (length(btrim(provider_code)) BETWEEN 2 AND 80),
  provider_reference TEXT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  status payment_intent_status NOT NULL DEFAULT 'requires_payment',
  source_type TEXT,
  source_id UUID,
  submitted_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  wallet_ledger_transaction_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_intents_user_created
  ON payment_intents(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_intents_status_created
  ON payment_intents(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_intents_source
  ON payment_intents(source_type, source_id);

CREATE INDEX IF NOT EXISTS idx_payment_intents_provider_reference
  ON payment_intents(provider_code, provider_reference)
  WHERE provider_reference IS NOT NULL;

CREATE TABLE IF NOT EXISTS provider_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID REFERENCES payment_intents(id) ON DELETE RESTRICT,
  user_id TEXT REFERENCES app_users(id) ON DELETE RESTRICT,
  provider_code TEXT NOT NULL CHECK (length(btrim(provider_code)) BETWEEN 2 AND 80),
  provider_transaction_id TEXT,
  provider_reference TEXT,
  provider_status TEXT,
  status provider_transaction_status NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  paid_at TIMESTAMPTZ,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_provider_transactions_unique_provider_tx
  ON provider_transactions(provider_code, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_provider_transactions_intent_created
  ON provider_transactions(payment_intent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_provider_transactions_reference
  ON provider_transactions(provider_code, provider_reference)
  WHERE provider_reference IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_provider_transactions_status_created
  ON provider_transactions(status, created_at DESC);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_code TEXT NOT NULL CHECK (length(btrim(provider_code)) BETWEEN 2 AND 80),
  provider_event_id TEXT,
  provider_transaction_id TEXT,
  provider_reference TEXT,
  payment_intent_id UUID REFERENCES payment_intents(id) ON DELETE RESTRICT,
  status payment_webhook_event_status NOT NULL DEFAULT 'received',
  signature_valid BOOLEAN,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  error_message TEXT,
  headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_webhook_events_unique_provider_event
  ON payment_webhook_events(provider_code, provider_event_id)
  WHERE provider_event_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_status_received
  ON payment_webhook_events(status, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_reference
  ON payment_webhook_events(provider_code, provider_reference)
  WHERE provider_reference IS NOT NULL;

ALTER TABLE wallet_topups
  ADD COLUMN IF NOT EXISTS payment_intent_id UUID REFERENCES payment_intents(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_wallet_topups_payment_intent
  ON wallet_topups(payment_intent_id)
  WHERE payment_intent_id IS NOT NULL;
