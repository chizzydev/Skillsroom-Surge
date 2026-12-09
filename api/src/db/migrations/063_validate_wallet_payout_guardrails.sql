-- Confirm every existing wallet payout request satisfies the reservation and
-- review integrity checks added in 062. After this migration, PostgreSQL can
-- trust these constraints for historical rows as well as new writes.

ALTER TABLE wallet_payout_requests
  VALIDATE CONSTRAINT wallet_payout_requested_has_reservation;

ALTER TABLE wallet_payout_requests
  VALIDATE CONSTRAINT wallet_payout_paid_has_completion_details;

ALTER TABLE wallet_payout_requests
  VALIDATE CONSTRAINT wallet_payout_rejected_has_review_details;
