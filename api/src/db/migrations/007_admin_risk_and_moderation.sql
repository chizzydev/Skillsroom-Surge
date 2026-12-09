-- Phase 9 admin risk and moderation.

DO $$ BEGIN
  CREATE TYPE moderation_action_type AS ENUM (
    'note',
    'warn',
    'restrict',
    'suspend',
    'ban',
    'release_hold',
    'room_hold'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE moderation_action_status AS ENUM ('active', 'expired', 'reversed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE room_hold_status AS ENUM ('active', 'released', 'expired');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id TEXT REFERENCES app_users(id) ON DELETE CASCADE,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE CASCADE,
  risk_flag_id UUID REFERENCES user_risk_flags(id) ON DELETE SET NULL,
  action_type moderation_action_type NOT NULL,
  status moderation_action_status NOT NULL DEFAULT 'active',
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  summary TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  created_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  reversed_by_user_id TEXT REFERENCES app_users(id),
  reversed_at TIMESTAMPTZ,
  reversal_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT moderation_target_required CHECK (target_user_id IS NOT NULL OR match_room_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_moderation_actions_target
  ON moderation_actions(target_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_moderation_actions_room
  ON moderation_actions(match_room_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS room_moderation_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  status room_hold_status NOT NULL DEFAULT 'active',
  reason TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  created_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  released_by_user_id TEXT REFERENCES app_users(id),
  released_at TIMESTAMPTZ,
  release_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_room_moderation_one_active_hold
  ON room_moderation_holds(match_room_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_room_moderation_holds_status
  ON room_moderation_holds(status, created_at DESC);

ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS moderation_status TEXT NOT NULL DEFAULT 'clear'
  CHECK (moderation_status IN ('clear', 'watchlisted', 'restricted', 'suspended', 'banned'));

CREATE INDEX IF NOT EXISTS idx_app_users_moderation_status
  ON app_users(moderation_status, updated_at DESC);
