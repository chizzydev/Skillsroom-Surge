-- Match payout profiles, snapshot instructions, and ops history hardening.

CREATE TABLE IF NOT EXISTS player_payout_profiles (
  user_id TEXT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  recipient_name TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_number_masked TEXT NOT NULL,
  bank_code TEXT,
  payout_note TEXT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE match_payouts
  ADD COLUMN IF NOT EXISTS recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS account_number_masked TEXT,
  ADD COLUMN IF NOT EXISTS bank_code TEXT,
  ADD COLUMN IF NOT EXISTS payout_note TEXT,
  ADD COLUMN IF NOT EXISTS instruction_status TEXT NOT NULL DEFAULT 'missing';

ALTER TABLE match_refunds
  ADD COLUMN IF NOT EXISTS recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS account_number_masked TEXT,
  ADD COLUMN IF NOT EXISTS bank_code TEXT,
  ADD COLUMN IF NOT EXISTS payout_note TEXT,
  ADD COLUMN IF NOT EXISTS instruction_status TEXT NOT NULL DEFAULT 'missing';

DO $$ BEGIN
  ALTER TABLE match_payouts
    ADD CONSTRAINT chk_match_payouts_instruction_status
      CHECK (instruction_status IN ('ready', 'missing'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE match_refunds
    ADD CONSTRAINT chk_match_refunds_instruction_status
      CHECK (instruction_status IN ('ready', 'missing'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_match_payouts_instruction_status
  ON match_payouts(instruction_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_match_refunds_instruction_status
  ON match_refunds(instruction_status, created_at DESC);
