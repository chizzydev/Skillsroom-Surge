-- Capture tournament payout instructions at contribution time and preserve
-- those instructions on payout/refund queue rows, with manual completion proof.

ALTER TABLE tournament_prize_contributions
  ADD COLUMN IF NOT EXISTS payout_recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS payout_bank_name TEXT,
  ADD COLUMN IF NOT EXISTS payout_account_number TEXT,
  ADD COLUMN IF NOT EXISTS payout_account_number_masked TEXT,
  ADD COLUMN IF NOT EXISTS payout_bank_code TEXT,
  ADD COLUMN IF NOT EXISTS payout_note TEXT;

ALTER TABLE tournament_payouts
  ADD COLUMN IF NOT EXISTS recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS account_number TEXT,
  ADD COLUMN IF NOT EXISTS account_number_masked TEXT,
  ADD COLUMN IF NOT EXISTS bank_code TEXT,
  ADD COLUMN IF NOT EXISTS payout_note TEXT,
  ADD COLUMN IF NOT EXISTS instruction_status TEXT NOT NULL DEFAULT 'missing',
  ADD COLUMN IF NOT EXISTS completion_proof_url TEXT;

ALTER TABLE tournament_refunds
  ADD COLUMN IF NOT EXISTS recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS bank_name TEXT,
  ADD COLUMN IF NOT EXISTS account_number TEXT,
  ADD COLUMN IF NOT EXISTS account_number_masked TEXT,
  ADD COLUMN IF NOT EXISTS bank_code TEXT,
  ADD COLUMN IF NOT EXISTS payout_note TEXT,
  ADD COLUMN IF NOT EXISTS instruction_status TEXT NOT NULL DEFAULT 'missing',
  ADD COLUMN IF NOT EXISTS completion_proof_url TEXT;

DO $$
BEGIN
  ALTER TABLE tournament_payouts
    ADD CONSTRAINT chk_tournament_payouts_instruction_status
      CHECK (instruction_status IN ('ready', 'missing'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE tournament_refunds
    ADD CONSTRAINT chk_tournament_refunds_instruction_status
      CHECK (instruction_status IN ('ready', 'missing'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_tournament_payouts_instruction_status
  ON tournament_payouts(instruction_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_refunds_instruction_status
  ON tournament_refunds(instruction_status, created_at DESC);
