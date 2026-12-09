-- Skillsroom Balance + Match Escrow foundation.
-- Wallet balances are cached for fast reads, but every movement must be backed
-- by immutable wallet_ledger_entries written in the same transaction.

DO $$ BEGIN
  CREATE TYPE wallet_account_status AS ENUM ('active', 'frozen', 'closed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE wallet_balance_bucket AS ENUM ('available', 'locked', 'winnings');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE wallet_ledger_direction AS ENUM ('credit', 'debit');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE wallet_ledger_entry_type AS ENUM (
    'manual_topup_approved',
    'match_hold_created',
    'match_hold_released',
    'match_hold_captured',
    'tournament_hold_created',
    'tournament_hold_released',
    'tournament_hold_captured',
    'payout_requested',
    'payout_rejected_returned',
    'payout_paid',
    'admin_adjustment',
    'reversal'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE wallet_topup_status AS ENUM ('submitted', 'approved', 'rejected', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE wallet_hold_status AS ENUM ('active', 'released', 'captured', 'cancelled', 'expired');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE wallet_payout_request_status AS ENUM ('requested', 'approved', 'paid', 'rejected', 'cancelled', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS wallet_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  available_balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (available_balance_minor >= 0),
  locked_balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (locked_balance_minor >= 0),
  winnings_balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (winnings_balance_minor >= 0),
  status wallet_account_status NOT NULL DEFAULT 'active',
  version INTEGER NOT NULL DEFAULT 1,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, currency)
);

CREATE INDEX IF NOT EXISTS idx_wallet_accounts_user
  ON wallet_accounts(user_id);

CREATE TABLE IF NOT EXISTS wallet_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL,
  wallet_account_id UUID NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  bucket wallet_balance_bucket NOT NULL,
  entry_type wallet_ledger_entry_type NOT NULL,
  direction wallet_ledger_direction NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  balance_after_available_minor BIGINT NOT NULL CHECK (balance_after_available_minor >= 0),
  balance_after_locked_minor BIGINT NOT NULL CHECK (balance_after_locked_minor >= 0),
  balance_after_winnings_minor BIGINT NOT NULL CHECK (balance_after_winnings_minor >= 0),
  source_type TEXT NOT NULL,
  source_id UUID,
  idempotency_key TEXT NOT NULL UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id TEXT REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_account_created
  ON wallet_ledger_entries(wallet_account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_user_created
  ON wallet_ledger_entries(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_transaction
  ON wallet_ledger_entries(transaction_id);

CREATE INDEX IF NOT EXISTS idx_wallet_ledger_source
  ON wallet_ledger_entries(source_type, source_id);

CREATE TABLE IF NOT EXISTS wallet_topups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_account_id UUID REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  collection_bank_name TEXT NOT NULL,
  collection_account_number TEXT NOT NULL,
  collection_account_name TEXT NOT NULL,
  transfer_reference TEXT,
  sender_account_name TEXT,
  sender_bank_name TEXT,
  proof_url TEXT NOT NULL,
  proof_note TEXT,
  status wallet_topup_status NOT NULL DEFAULT 'submitted',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by_user_id TEXT REFERENCES app_users(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  wallet_ledger_transaction_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_topups_unique_active_reference
  ON wallet_topups(user_id, transfer_reference)
  WHERE transfer_reference IS NOT NULL AND status IN ('submitted', 'approved');

CREATE INDEX IF NOT EXISTS idx_wallet_topups_status_created
  ON wallet_topups(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_topups_user_created
  ON wallet_topups(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS wallet_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_account_id UUID NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  status wallet_hold_status NOT NULL DEFAULT 'active',
  source_type TEXT NOT NULL,
  source_id UUID NOT NULL,
  reason TEXT NOT NULL,
  created_ledger_transaction_id UUID,
  release_ledger_transaction_id UUID,
  capture_ledger_transaction_id UUID,
  expires_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  captured_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_holds_one_active_per_source
  ON wallet_holds(wallet_account_id, source_type, source_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_wallet_holds_user_status
  ON wallet_holds(user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS wallet_payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_account_id UUID NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  status wallet_payout_request_status NOT NULL DEFAULT 'requested',
  payout_recipient_name TEXT NOT NULL,
  payout_bank_name TEXT NOT NULL,
  payout_account_number TEXT NOT NULL,
  payout_account_number_masked TEXT NOT NULL,
  payout_bank_code TEXT,
  payout_note TEXT,
  requested_ledger_transaction_id UUID,
  paid_ledger_transaction_id UUID,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by_user_id TEXT REFERENCES app_users(id) ON DELETE RESTRICT,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  paid_at TIMESTAMPTZ,
  payment_reference TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_payout_requests_status_created
  ON wallet_payout_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_payout_requests_user_created
  ON wallet_payout_requests(user_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_wallet_ledger_entry_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'wallet_ledger_entries are append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_wallet_ledger_entry_update ON wallet_ledger_entries;
CREATE TRIGGER trg_prevent_wallet_ledger_entry_update
  BEFORE UPDATE OR DELETE ON wallet_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_wallet_ledger_entry_mutation();

CREATE OR REPLACE FUNCTION protect_wallet_account_balances()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('skillsroom.wallet_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'wallet_accounts can only be changed by wallet ledger transactions';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_protect_wallet_account_update ON wallet_accounts;
CREATE TRIGGER trg_protect_wallet_account_update
  BEFORE UPDATE ON wallet_accounts
  FOR EACH ROW EXECUTE FUNCTION protect_wallet_account_balances();
