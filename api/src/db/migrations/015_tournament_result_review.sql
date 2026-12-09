-- Tournament Engine Phase T22: tournament result review and penalties.

DO $$ BEGIN
  ALTER TYPE tournament_match_status ADD VALUE IF NOT EXISTS 'disputed';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_result_review_decision AS ENUM (
    'confirm_score',
    'mark_disputed',
    'void_match',
    'forfeit_entry',
    'no_show_entry',
    'disqualify_entry'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS tournament_match_result_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  tournament_match_id UUID NOT NULL REFERENCES tournament_matches(id) ON DELETE CASCADE,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE SET NULL,
  result_claim_id UUID REFERENCES match_result_claims(id) ON DELETE SET NULL,
  decision tournament_result_review_decision NOT NULL,
  winning_entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
  penalized_entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
  actor_user_id TEXT NOT NULL REFERENCES app_users(id),
  score_summary TEXT,
  note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournament_match_result_reviews_match
  ON tournament_match_result_reviews(tournament_match_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_match_result_reviews_tournament
  ON tournament_match_result_reviews(tournament_id, decision, created_at DESC);
