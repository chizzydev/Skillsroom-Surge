-- Tournament match workspace check-ins for linked head-to-head match rooms.

CREATE TABLE IF NOT EXISTS tournament_match_check_ins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  tournament_match_id UUID NOT NULL REFERENCES tournament_matches(id) ON DELETE CASCADE,
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (tournament_match_id, user_id),
  UNIQUE (match_room_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_match_check_ins_match
  ON tournament_match_check_ins(tournament_match_id, checked_in_at ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_match_check_ins_room
  ON tournament_match_check_ins(match_room_id, checked_in_at ASC);
