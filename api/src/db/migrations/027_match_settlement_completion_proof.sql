-- Settlement completion proof evidence for manual payouts and refunds.

ALTER TABLE match_payouts
  ADD COLUMN IF NOT EXISTS completion_proof_url TEXT;

ALTER TABLE match_refunds
  ADD COLUMN IF NOT EXISTS completion_proof_url TEXT;
