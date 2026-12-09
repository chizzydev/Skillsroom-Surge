ALTER TABLE match_result_claims
  ADD COLUMN IF NOT EXISTS opponent_response_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS opponent_response_reminder_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS opponent_response_overdue_at TIMESTAMPTZ;

UPDATE match_result_claims
SET opponent_response_due_at = submitted_at + INTERVAL '24 hours'
WHERE opponent_response_due_at IS NULL
  AND status = 'submitted';

DO $$ BEGIN
  ALTER TYPE result_review_decision ADD VALUE IF NOT EXISTS 'approve_no_response';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_result_claim_response_due
  ON match_result_claims(status, opponent_response_due_at)
  WHERE status = 'submitted'
    AND opponent_response_due_at IS NOT NULL;
