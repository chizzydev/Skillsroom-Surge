DO $$ BEGIN
  CREATE TYPE community_clan_visibility AS ENUM ('public', 'invite_only', 'hidden');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_clan_member_role AS ENUM ('captain', 'member', 'substitute');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_clan_member_status AS ENUM ('active', 'invited', 'pending', 'removed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS community_clans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tag TEXT,
  description TEXT,
  captain_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  region TEXT NOT NULL DEFAULT 'NG',
  city TEXT,
  campus TEXT,
  avatar_url TEXT,
  banner_url TEXT,
  visibility community_clan_visibility NOT NULL DEFAULT 'public',
  moderation_status TEXT NOT NULL DEFAULT 'clear'
    CHECK (moderation_status IN ('clear', 'watchlisted', 'restricted', 'suspended', 'banned')),
  reputation_score INTEGER NOT NULL DEFAULT 1000,
  game_focus JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT community_clans_name_length_check CHECK (char_length(name) BETWEEN 2 AND 80),
  CONSTRAINT community_clans_tag_length_check CHECK (tag IS NULL OR char_length(tag) BETWEEN 2 AND 12),
  CONSTRAINT community_clans_game_focus_is_array CHECK (jsonb_typeof(game_focus) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_community_clans_public
  ON community_clans(visibility, moderation_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_clans_region_city
  ON community_clans(region, city, campus, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_community_clans_captain_active
  ON community_clans(captain_user_id)
  WHERE visibility <> 'hidden';

CREATE TABLE IF NOT EXISTS community_clan_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clan_id UUID NOT NULL REFERENCES community_clans(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role community_clan_member_role NOT NULL DEFAULT 'member',
  status community_clan_member_status NOT NULL DEFAULT 'active',
  joined_at TIMESTAMPTZ,
  removed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (clan_id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_community_clan_members_single_captain
  ON community_clan_members(clan_id)
  WHERE role = 'captain' AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_community_clan_members_single_active_membership
  ON community_clan_members(user_id)
  WHERE status IN ('active', 'invited', 'pending');

CREATE INDEX IF NOT EXISTS idx_community_clan_members_lookup
  ON community_clan_members(clan_id, status, role, created_at ASC);

ALTER TABLE tournament_entries
  ADD COLUMN IF NOT EXISTS community_clan_id UUID REFERENCES community_clans(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_tournament_entries_clan
  ON tournament_entries(community_clan_id, created_at DESC)
  WHERE community_clan_id IS NOT NULL;
