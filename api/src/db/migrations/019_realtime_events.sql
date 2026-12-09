-- Realtime event stream for authenticated live updates across player and operator surfaces.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'realtime_event_audience') THEN
    CREATE TYPE realtime_event_audience AS ENUM ('user', 'operator');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS realtime_events (
  id BIGSERIAL PRIMARY KEY,
  audience realtime_event_audience NOT NULL,
  user_id TEXT REFERENCES app_users(id),
  actor_user_id TEXT REFERENCES app_users(id),
  event_type TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  match_room_id TEXT REFERENCES match_rooms(id),
  tournament_id TEXT REFERENCES tournaments(id),
  notification_id UUID REFERENCES user_notifications(id),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (audience = 'user' AND user_id IS NOT NULL)
    OR (audience = 'operator' AND user_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_realtime_events_user_id_id
  ON realtime_events(user_id, id DESC)
  WHERE audience = 'user';

CREATE INDEX IF NOT EXISTS idx_realtime_events_operator_id
  ON realtime_events(id DESC)
  WHERE audience = 'operator';

CREATE INDEX IF NOT EXISTS idx_realtime_events_match_room_id
  ON realtime_events(match_room_id, id DESC)
  WHERE match_room_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_realtime_events_tournament_id
  ON realtime_events(tournament_id, id DESC)
  WHERE tournament_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_realtime_events_created_at
  ON realtime_events(created_at DESC);
