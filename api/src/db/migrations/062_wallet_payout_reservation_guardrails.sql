-- Strengthen manual wallet payout reservation and review integrity.
-- New payout requests reserve winnings into locked balance until an admin
-- either completes the payout or returns the reserved amount.

ALTER TABLE wallet_payout_requests
  ADD CONSTRAINT wallet_payout_requested_has_reservation
  CHECK (
    status <> 'requested'
    OR requested_ledger_transaction_id IS NOT NULL
  ) NOT VALID;

ALTER TABLE wallet_payout_requests
  ADD CONSTRAINT wallet_payout_paid_has_completion_details
  CHECK (
    status <> 'paid'
    OR (
      reviewed_by_user_id IS NOT NULL
      AND reviewed_at IS NOT NULL
      AND paid_at IS NOT NULL
      AND paid_ledger_transaction_id IS NOT NULL
      AND payment_reference IS NOT NULL
      AND length(btrim(payment_reference)) >= 2
    )
  ) NOT VALID;

ALTER TABLE wallet_payout_requests
  ADD CONSTRAINT wallet_payout_rejected_has_review_details
  CHECK (
    status <> 'rejected'
    OR (
      reviewed_by_user_id IS NOT NULL
      AND reviewed_at IS NOT NULL
      AND review_note IS NOT NULL
      AND length(btrim(review_note)) >= 2
      AND paid_at IS NULL
      AND paid_ledger_transaction_id IS NULL
      AND payment_reference IS NULL
    )
  ) NOT VALID;

CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_payout_requests_unique_paid_reference
  ON wallet_payout_requests(currency, lower(payment_reference))
  WHERE status = 'paid' AND payment_reference IS NOT NULL;
