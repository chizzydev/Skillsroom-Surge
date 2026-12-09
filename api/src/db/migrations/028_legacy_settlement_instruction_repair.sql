-- Preserve payout instructions on funding submissions and settlement queues,
-- and allow legacy queue rows to be repaired without mutating later history.

ALTER TABLE manual_funding_submissions
  ADD COLUMN IF NOT EXISTS payout_recipient_name TEXT,
  ADD COLUMN IF NOT EXISTS payout_bank_name TEXT,
  ADD COLUMN IF NOT EXISTS payout_account_number TEXT,
  ADD COLUMN IF NOT EXISTS payout_account_number_masked TEXT,
  ADD COLUMN IF NOT EXISTS payout_bank_code TEXT,
  ADD COLUMN IF NOT EXISTS payout_note TEXT;

ALTER TABLE match_payouts
  ADD COLUMN IF NOT EXISTS account_number TEXT;

ALTER TABLE match_refunds
  ADD COLUMN IF NOT EXISTS account_number TEXT;
