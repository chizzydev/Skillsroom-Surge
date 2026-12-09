DO $$ BEGIN
  CREATE TYPE community_announcement_scope AS ENUM ('platform', 'tournament');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_announcement_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_announcement_priority AS ENUM ('low', 'normal', 'high', 'critical');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_announcement_category AS ENUM (
    'announcement',
    'tournament_update',
    'winner_post',
    'maintenance',
    'incident',
    'sponsor_note'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS community_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope community_announcement_scope NOT NULL,
  category community_announcement_category NOT NULL DEFAULT 'announcement',
  status community_announcement_status NOT NULL DEFAULT 'draft',
  priority community_announcement_priority NOT NULL DEFAULT 'normal',
  tournament_id UUID REFERENCES tournaments(id) ON DELETE CASCADE,
  game_id UUID REFERENCES games(id) ON DELETE SET NULL,
  author_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  published_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  archived_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  body TEXT NOT NULL,
  cta_label TEXT,
  cta_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT community_announcements_scope_tournament_check
    CHECK ((scope = 'platform' AND tournament_id IS NULL) OR (scope = 'tournament' AND tournament_id IS NOT NULL)),
  CONSTRAINT community_announcements_title_length_check
    CHECK (char_length(title) BETWEEN 3 AND 140),
  CONSTRAINT community_announcements_summary_length_check
    CHECK (char_length(summary) BETWEEN 8 AND 280),
  CONSTRAINT community_announcements_body_length_check
    CHECK (char_length(body) BETWEEN 12 AND 4000),
  CONSTRAINT community_announcements_metadata_object_check
    CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_community_announcements_public
  ON community_announcements(status, priority, published_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_announcements_scope
  ON community_announcements(scope, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_announcements_tournament
  ON community_announcements(tournament_id, status, published_at DESC, created_at DESC)
  WHERE tournament_id IS NOT NULL;
