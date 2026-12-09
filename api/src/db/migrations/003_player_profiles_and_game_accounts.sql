-- Phase 4 player profiles and game accounts.

DO $$ BEGIN
  CREATE TYPE profile_visibility AS ENUM ('private', 'room_participants', 'public');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE game_account_status AS ENUM ('pending', 'verified', 'rejected', 'disabled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE risk_flag_status AS ENUM ('open', 'reviewing', 'resolved', 'dismissed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS player_profiles (
  user_id TEXT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  username_normalized TEXT NOT NULL UNIQUE,
  display_name TEXT,
  region TEXT NOT NULL DEFAULT 'NG',
  city TEXT,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  bio TEXT,
  avatar_url TEXT,
  visibility profile_visibility NOT NULL DEFAULT 'room_participants',
  age_confirmed_at TIMESTAMPTZ,
  profile_completed_at TIMESTAMPTZ,
  reputation_score INTEGER NOT NULL DEFAULT 1000 CHECK (reputation_score >= 0),
  completed_matches INTEGER NOT NULL DEFAULT 0 CHECK (completed_matches >= 0),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  disputes_opened INTEGER NOT NULL DEFAULT 0 CHECK (disputes_opened >= 0),
  disputes_lost INTEGER NOT NULL DEFAULT 0 CHECK (disputes_lost >= 0),
  no_shows INTEGER NOT NULL DEFAULT 0 CHECK (no_shows >= 0),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_player_profiles_reputation
  ON player_profiles(reputation_score DESC, completed_matches DESC);

CREATE TABLE IF NOT EXISTS user_game_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  game_id UUID NOT NULL REFERENCES games(id),
  handle TEXT NOT NULL,
  handle_normalized TEXT NOT NULL,
  external_uid TEXT,
  platform TEXT NOT NULL DEFAULT 'mobile',
  region TEXT NOT NULL DEFAULT 'NG',
  status game_account_status NOT NULL DEFAULT 'pending',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  verification_notes TEXT,
  verified_by_user_id TEXT REFERENCES app_users(id),
  verified_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, game_id, handle_normalized)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_game_accounts_primary_game
  ON user_game_accounts(user_id, game_id)
  WHERE is_primary = TRUE AND status <> 'disabled';

CREATE INDEX IF NOT EXISTS idx_user_game_accounts_handle
  ON user_game_accounts(game_id, handle_normalized);

CREATE TABLE IF NOT EXISTS user_risk_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  flag_type TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status risk_flag_status NOT NULL DEFAULT 'open',
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id TEXT REFERENCES app_users(id),
  resolved_by_user_id TEXT REFERENCES app_users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_risk_flags_user_status
  ON user_risk_flags(user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_risk_flags_severity
  ON user_risk_flags(severity, status, created_at DESC);
