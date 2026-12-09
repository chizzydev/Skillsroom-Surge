-- Player readiness confirmations before a funded match room can move to live play.

CREATE TABLE IF NOT EXISTS match_start_confirmations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (match_room_id, participant_id),
  UNIQUE (match_room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_match_start_confirmations_room
  ON match_start_confirmations(match_room_id, confirmed_at ASC);
