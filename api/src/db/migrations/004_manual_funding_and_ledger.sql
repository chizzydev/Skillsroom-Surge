-- Phase 6 manual funding and append-only ledger.

DO $$ BEGIN
  CREATE TYPE manual_funding_submission_status AS ENUM ('submitted', 'approved', 'rejected', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE ledger_direction AS ENUM ('debit', 'credit');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE ledger_account_type AS ENUM (
    'platform_cash',
    'match_escrow',
    'commission_revenue',
    'player_receivable',
    'refund_liability'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE ledger_entry_type AS ENUM (
    'manual_funding_approved',
    'settlement_reserved',
    'commission_reserved',
    'manual_payout_completed',
    'refund_reserved',
    'reversal'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS manual_funding_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  transfer_reference TEXT NOT NULL,
  sender_account_name TEXT,
  sender_bank_name TEXT,
  proof_url TEXT,
  proof_note TEXT,
  status manual_funding_submission_status NOT NULL DEFAULT 'submitted',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by_user_id TEXT REFERENCES app_users(id),
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_manual_funding_one_active_submission
  ON manual_funding_submissions(participant_id)
  WHERE status IN ('submitted', 'approved');

CREATE INDEX IF NOT EXISTS idx_manual_funding_status_created
  ON manual_funding_submissions(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_manual_funding_room
  ON manual_funding_submissions(match_room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS manual_funding_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES manual_funding_submissions(id) ON DELETE CASCADE,
  from_status manual_funding_submission_status NOT NULL,
  to_status manual_funding_submission_status NOT NULL,
  actor_user_id TEXT NOT NULL REFERENCES app_users(id),
  note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_manual_funding_reviews_submission
  ON manual_funding_reviews(submission_id, created_at ASC);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE RESTRICT,
  participant_id UUID REFERENCES match_participants(id) ON DELETE RESTRICT,
  user_id TEXT REFERENCES app_users(id),
  entry_type ledger_entry_type NOT NULL,
  direction ledger_direction NOT NULL,
  account_type ledger_account_type NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  source_type TEXT NOT NULL,
  source_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id TEXT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_transaction
  ON ledger_entries(transaction_id);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_room
  ON ledger_entries(match_room_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_user
  ON ledger_entries(user_id, created_at ASC);

CREATE OR REPLACE FUNCTION prevent_ledger_entry_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries are append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_ledger_entry_update ON ledger_entries;
CREATE TRIGGER trg_prevent_ledger_entry_update
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_ledger_entry_mutation();
