-- First-party product analytics foundation.
-- Production reporting starts at migration time so pre-release testing does not
-- inflate launch metrics or revenue health.

DO $$ BEGIN
  CREATE TYPE analytics_platform AS ENUM ('web', 'android', 'ios', 'server');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE analytics_event_source AS ENUM ('client', 'server');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS analytics_reporting_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE,
  production_activity_starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  production_revenue_starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  note TEXT NOT NULL DEFAULT 'Production analytics start after internal pre-release testing.',
  updated_by_user_id TEXT REFERENCES app_users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT analytics_reporting_settings_singleton CHECK (id = TRUE)
);

INSERT INTO analytics_reporting_settings (id)
VALUES (TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS analytics_excluded_users (
  user_id TEXT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  created_by_user_id TEXT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id BIGSERIAL PRIMARY KEY,
  event_name TEXT NOT NULL,
  event_source analytics_event_source NOT NULL DEFAULT 'client',
  platform analytics_platform NOT NULL,
  user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  session_id TEXT,
  app_version TEXT,
  screen TEXT,
  path TEXT,
  entity_type TEXT,
  entity_id TEXT,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE SET NULL,
  tournament_id UUID REFERENCES tournaments(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (jsonb_typeof(metadata) = 'object'),
  CHECK (char_length(event_name) BETWEEN 3 AND 120),
  CHECK (session_id IS NULL OR char_length(session_id) BETWEEN 8 AND 120),
  CHECK (screen IS NULL OR char_length(screen) <= 120),
  CHECK (path IS NULL OR char_length(path) <= 240)
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_occurred_at
  ON analytics_events(occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_user_time
  ON analytics_events(user_id, occurred_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_time
  ON analytics_events(event_name, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_session_time
  ON analytics_events(session_id, occurred_at DESC)
  WHERE session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_analytics_excluded_users_created
  ON analytics_excluded_users(created_at DESC);
