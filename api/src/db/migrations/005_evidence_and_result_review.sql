-- Phase 7 evidence and result review.

DO $$ BEGIN
  CREATE TYPE evidence_item_type AS ENUM ('screenshot', 'video', 'link', 'note');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE result_claim_status AS ENUM (
    'submitted',
    'opponent_agreed',
    'opponent_disputed',
    'admin_approved',
    'admin_rejected',
    'withdrawn'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE result_response_type AS ENUM ('agree', 'dispute');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE result_review_decision AS ENUM ('approve_claim', 'reject_claim', 'mark_disputed', 'void_match');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS match_result_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  claimant_participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE CASCADE,
  claimant_user_id TEXT NOT NULL REFERENCES app_users(id),
  claimed_winner_participant_id UUID NOT NULL REFERENCES match_participants(id),
  claimed_winner_user_id TEXT NOT NULL REFERENCES app_users(id),
  status result_claim_status NOT NULL DEFAULT 'submitted',
  score_summary TEXT NOT NULL,
  note TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_by_user_id TEXT REFERENCES app_users(id),
  resolved_at TIMESTAMPTZ,
  resolution_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_result_claim_one_open_room
  ON match_result_claims(match_room_id)
  WHERE status IN ('submitted', 'opponent_agreed', 'opponent_disputed');

CREATE INDEX IF NOT EXISTS idx_result_claim_status_created
  ON match_result_claims(status, created_at DESC);

CREATE TABLE IF NOT EXISTS match_evidence_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  result_claim_id UUID REFERENCES match_result_claims(id) ON DELETE CASCADE,
  submitted_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  participant_id UUID REFERENCES match_participants(id) ON DELETE SET NULL,
  evidence_type evidence_item_type NOT NULL,
  uri TEXT,
  title TEXT NOT NULL,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT evidence_uri_required CHECK (
    evidence_type = 'note' OR uri IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_match_evidence_room
  ON match_evidence_items(match_room_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_match_evidence_claim
  ON match_evidence_items(result_claim_id, created_at ASC);

CREATE TABLE IF NOT EXISTS match_result_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  result_claim_id UUID NOT NULL REFERENCES match_result_claims(id) ON DELETE CASCADE,
  responder_participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE CASCADE,
  responder_user_id TEXT NOT NULL REFERENCES app_users(id),
  response result_response_type NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (result_claim_id, responder_participant_id)
);

CREATE TABLE IF NOT EXISTS match_result_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  result_claim_id UUID NOT NULL REFERENCES match_result_claims(id) ON DELETE CASCADE,
  decision result_review_decision NOT NULL,
  winner_participant_id UUID REFERENCES match_participants(id),
  actor_user_id TEXT NOT NULL REFERENCES app_users(id),
  note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_result_reviews_claim
  ON match_result_reviews(result_claim_id, created_at ASC);
