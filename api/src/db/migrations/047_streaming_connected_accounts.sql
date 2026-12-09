DO $$ BEGIN
  CREATE TYPE streaming_provider AS ENUM ('youtube', 'twitch');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE streaming_account_status AS ENUM ('connected', 'needs_reauth', 'revoked', 'manual');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS streaming_connected_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider streaming_provider NOT NULL,
  provider_account_id TEXT NOT NULL,
  provider_login TEXT,
  display_name TEXT NOT NULL,
  channel_url TEXT NOT NULL,
  avatar_url TEXT,
  status streaming_account_status NOT NULL DEFAULT 'connected',
  scopes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  access_token_encrypted TEXT,
  refresh_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  live_status TEXT NOT NULL DEFAULT 'unknown',
  live_stream_url TEXT,
  live_embed_url TEXT,
  live_title TEXT,
  last_live_checked_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT streaming_connected_accounts_provider_unique UNIQUE (provider, provider_account_id),
  CONSTRAINT streaming_connected_accounts_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object'),
  CONSTRAINT streaming_connected_accounts_live_status_check CHECK (live_status IN ('unknown', 'live', 'offline', 'replay', 'unavailable'))
);

CREATE INDEX IF NOT EXISTS idx_streaming_connected_accounts_user
  ON streaming_connected_accounts(user_id, status, provider, created_at DESC);

CREATE TABLE IF NOT EXISTS streaming_oauth_states (
  state TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider streaming_provider NOT NULL,
  redirect_path TEXT NOT NULL DEFAULT '/profile',
  code_verifier TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT streaming_oauth_states_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_streaming_oauth_states_user
  ON streaming_oauth_states(user_id, provider, created_at DESC);

CREATE TABLE IF NOT EXISTS tournament_official_streamers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  streaming_account_id UUID NOT NULL REFERENCES streaming_connected_accounts(id) ON DELETE CASCADE,
  assigned_by_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  label TEXT NOT NULL DEFAULT 'Official tournament stream',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'active',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_official_streamers_unique UNIQUE (tournament_id, streaming_account_id),
  CONSTRAINT tournament_official_streamers_status_check CHECK (status IN ('active', 'archived')),
  CONSTRAINT tournament_official_streamers_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_tournament_official_streamers_tournament
  ON tournament_official_streamers(tournament_id, status, is_primary DESC, created_at DESC);
