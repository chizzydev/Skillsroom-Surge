-- Phase 2 core domain schema.

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('player', 'support', 'moderator', 'admin', 'owner');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE account_status AS ENUM ('active', 'locked', 'disabled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE team_member_status AS ENUM ('invited', 'active', 'suspended', 'removed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE match_room_status AS ENUM (
    'draft',
    'open',
    'awaiting_funding',
    'funding_review',
    'funded',
    'active',
    'awaiting_results',
    'under_review',
    'disputed',
    'settlement_pending',
    'completed',
    'cancelled',
    'refunded',
    'voided'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE match_participant_slot AS ENUM ('player_a', 'player_b');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE participant_status AS ENUM ('reserved', 'joined', 'left', 'removed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE funding_status AS ENUM ('not_required', 'pending', 'submitted', 'approved', 'rejected', 'refunded');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT,
  role user_role NOT NULL DEFAULT 'player',
  status account_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_email_unique
  ON app_users (LOWER(email))
  WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS team_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role user_role NOT NULL,
  status team_member_status NOT NULL DEFAULT 'invited',
  is_platform_owner BOOLEAN NOT NULL DEFAULT FALSE,
  ownership_percentage NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (ownership_percentage >= 0 AND ownership_percentage <= 100),
  invited_by_user_id TEXT REFERENCES app_users(id),
  activated_at TIMESTAMPTZ,
  suspended_at TIMESTAMPTZ,
  removed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT team_owner_role_check CHECK (
    (is_platform_owner = FALSE) OR (role = 'owner' AND ownership_percentage = 100)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_team_members_user_active_unique
  ON team_members(user_id)
  WHERE status IN ('invited', 'active', 'suspended');

CREATE UNIQUE INDEX IF NOT EXISTS idx_team_members_single_platform_owner
  ON team_members(is_platform_owner)
  WHERE is_platform_owner = TRUE;

CREATE TABLE IF NOT EXISTS team_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  role user_role NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  invited_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  accepted_by_user_id TEXT REFERENCES app_users(id),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT invite_role_not_owner CHECK (role <> 'owner')
);

CREATE INDEX IF NOT EXISTS idx_team_invites_email
  ON team_invites(LOWER(email), created_at DESC);

CREATE TABLE IF NOT EXISTS games (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'retired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS match_rulesets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES games(id),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  evidence_requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'retired')),
  created_by_user_id TEXT REFERENCES app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (game_id, slug)
);

CREATE TABLE IF NOT EXISTS match_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL UNIQUE,
  game_id UUID NOT NULL REFERENCES games(id),
  ruleset_id UUID NOT NULL REFERENCES match_rulesets(id),
  created_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  status match_room_status NOT NULL DEFAULT 'draft',
  currency TEXT NOT NULL DEFAULT 'NGN',
  entry_amount_minor INTEGER NOT NULL CHECK (entry_amount_minor >= 0),
  commission_bps INTEGER NOT NULL DEFAULT 1000 CHECK (commission_bps >= 0 AND commission_bps <= 3000),
  max_participants INTEGER NOT NULL DEFAULT 2 CHECK (max_participants = 2),
  title TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  opens_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_rooms_status_created
  ON match_rooms(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_match_rooms_creator
  ON match_rooms(created_by_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS match_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  slot match_participant_slot NOT NULL,
  participant_status participant_status NOT NULL DEFAULT 'joined',
  funding_status funding_status NOT NULL DEFAULT 'pending',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (match_room_id, user_id),
  UNIQUE (match_room_id, slot)
);

CREATE INDEX IF NOT EXISTS idx_match_participants_user
  ON match_participants(user_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS match_state_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  from_status match_room_status,
  to_status match_room_status NOT NULL,
  actor_user_id TEXT REFERENCES app_users(id),
  reason TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_state_events_room
  ON match_state_events(match_room_id, created_at ASC);

CREATE TABLE IF NOT EXISTS domain_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  actor_user_id TEXT REFERENCES app_users(id),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_domain_events_aggregate
  ON domain_events(aggregate_type, aggregate_id, created_at ASC);
