DO $$ BEGIN
  CREATE TYPE community_livestream_target_type AS ENUM ('tournament', 'match_room');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_livestream_provider AS ENUM ('youtube', 'twitch', 'facebook', 'tiktok', 'kick', 'generic');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_livestream_status AS ENUM ('active', 'archived');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_livestream_visibility AS ENUM ('public', 'participants');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS community_livestream_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type community_livestream_target_type NOT NULL,
  tournament_id UUID REFERENCES tournaments(id) ON DELETE CASCADE,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE CASCADE,
  provider community_livestream_provider NOT NULL,
  status community_livestream_status NOT NULL DEFAULT 'active',
  visibility community_livestream_visibility NOT NULL DEFAULT 'public',
  title TEXT NOT NULL,
  stream_url TEXT NOT NULL,
  embed_url TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT false,
  created_by_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  archived_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT community_livestream_links_target_check CHECK (
    (target_type = 'tournament' AND tournament_id IS NOT NULL AND match_room_id IS NULL)
    OR
    (target_type = 'match_room' AND match_room_id IS NOT NULL AND tournament_id IS NULL)
  ),
  CONSTRAINT community_livestream_links_title_length_check CHECK (char_length(title) BETWEEN 3 AND 140),
  CONSTRAINT community_livestream_links_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_community_livestream_links_tournament
  ON community_livestream_links(tournament_id, status, display_order, created_at DESC)
  WHERE tournament_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_community_livestream_links_match_room
  ON community_livestream_links(match_room_id, status, display_order, created_at DESC)
  WHERE match_room_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_community_livestream_links_status
  ON community_livestream_links(status, visibility, provider, created_at DESC);
