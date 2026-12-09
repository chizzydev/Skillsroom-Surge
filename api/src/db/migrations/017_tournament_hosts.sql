DO $$
BEGIN
  CREATE TYPE tournament_host_role AS ENUM ('creator', 'co_host', 'sponsor');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE tournament_host_status AS ENUM ('active', 'suspended', 'removed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS tournament_hosts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role tournament_host_role NOT NULL,
  status tournament_host_status NOT NULL DEFAULT 'active',
  permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
  invited_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  approved_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_tournament_hosts_tournament_status
  ON tournament_hosts(tournament_id, status);

CREATE INDEX IF NOT EXISTS idx_tournament_hosts_user_status
  ON tournament_hosts(user_id, status);
