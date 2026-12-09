DO $$
BEGIN
  CREATE TYPE ladder_period_kind AS ENUM ('daily', 'weekly');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE ladder_snapshot_status AS ENUM ('draft', 'published', 'reset');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE ladder_entry_review_status AS ENUM ('visible', 'held', 'hidden');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS player_ladder_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period ladder_period_kind NOT NULL,
  game_id UUID REFERENCES games(id) ON DELETE SET NULL,
  city TEXT,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  status ladder_snapshot_status NOT NULL DEFAULT 'published',
  generated_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  reset_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  reset_at TIMESTAMPTZ,
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT player_ladder_snapshots_period_window CHECK (period_end > period_start),
  CONSTRAINT player_ladder_snapshots_city_present CHECK (city IS NULL OR length(trim(city)) >= 2)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_player_ladder_snapshots_scope
  ON player_ladder_snapshots(period, period_start, COALESCE(game_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(COALESCE(city, '')));

CREATE INDEX IF NOT EXISTS idx_player_ladder_snapshots_public
  ON player_ladder_snapshots(period, status, period_start DESC, generated_at DESC);

CREATE TABLE IF NOT EXISTS player_ladder_snapshot_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES player_ladder_snapshots(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  username_snapshot TEXT,
  display_name_snapshot TEXT,
  city_snapshot TEXT,
  region_snapshot TEXT,
  game_slug_snapshot TEXT NOT NULL,
  game_name_snapshot TEXT NOT NULL,
  wins INTEGER NOT NULL CHECK (wins >= 0),
  matches_played INTEGER NOT NULL CHECK (matches_played >= 0),
  score INTEGER NOT NULL CHECK (score >= 0),
  source_settlement_ids UUID[] NOT NULL DEFAULT ARRAY[]::uuid[],
  review_status ladder_entry_review_status NOT NULL DEFAULT 'visible',
  reviewed_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (snapshot_id, user_id, game_slug_snapshot),
  UNIQUE (snapshot_id, rank)
);

CREATE INDEX IF NOT EXISTS idx_player_ladder_snapshot_entries_public
  ON player_ladder_snapshot_entries(snapshot_id, review_status, rank);

CREATE INDEX IF NOT EXISTS idx_player_ladder_snapshot_entries_user
  ON player_ladder_snapshot_entries(user_id, created_at DESC);
