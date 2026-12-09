DO $$
BEGIN
  CREATE TYPE result_proof_request_target AS ENUM ('claimant', 'opponent', 'both');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE result_proof_request_status AS ENUM ('pending', 'responded', 'overdue', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS match_result_proof_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  result_claim_id UUID NOT NULL REFERENCES match_result_claims(id) ON DELETE CASCADE,
  requested_by_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  target result_proof_request_target NOT NULL,
  message TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  status result_proof_request_status NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_result_proof_requests_claim
  ON match_result_proof_requests(result_claim_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_result_proof_requests_due
  ON match_result_proof_requests(status, due_at)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS match_result_proof_request_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proof_request_id UUID NOT NULL REFERENCES match_result_proof_requests(id) ON DELETE CASCADE,
  result_claim_id UUID NOT NULL REFERENCES match_result_claims(id) ON DELETE CASCADE,
  responder_participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE CASCADE,
  responder_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (proof_request_id, responder_participant_id)
);

CREATE INDEX IF NOT EXISTS idx_result_proof_request_responses_claim
  ON match_result_proof_request_responses(result_claim_id, created_at ASC);

ALTER TABLE match_evidence_items
  ADD COLUMN IF NOT EXISTS proof_request_id UUID REFERENCES match_result_proof_requests(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_match_evidence_proof_request
  ON match_evidence_items(proof_request_id, created_at ASC)
  WHERE proof_request_id IS NOT NULL;
