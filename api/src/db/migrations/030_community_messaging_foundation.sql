DO $$ BEGIN
  CREATE TYPE chat_channel_type AS ENUM ('lobby', 'game', 'tournament', 'match_room', 'group', 'dm');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_channel_visibility AS ENUM ('public', 'members', 'private');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_channel_status AS ENUM ('active', 'archived', 'locked');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_membership_role AS ENUM ('member', 'moderator', 'admin', 'owner');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_membership_status AS ENUM ('active', 'muted', 'left', 'removed', 'blocked');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_message_status AS ENUM ('visible', 'hidden', 'deleted', 'flagged');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_message_kind AS ENUM ('user', 'system');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE chat_moderation_event_type AS ENUM ('message_hidden', 'message_deleted', 'message_reported', 'member_muted', 'member_unmuted', 'channel_locked', 'channel_unlocked');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS chat_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  channel_type chat_channel_type NOT NULL,
  visibility chat_channel_visibility NOT NULL DEFAULT 'members',
  status chat_channel_status NOT NULL DEFAULT 'active',
  title TEXT NOT NULL,
  description TEXT,
  game_id UUID REFERENCES games(id) ON DELETE SET NULL,
  tournament_id UUID REFERENCES tournaments(id) ON DELETE CASCADE,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE CASCADE,
  created_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_message_id UUID,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_channels_slug_check CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,79}$'),
  CONSTRAINT chat_channels_title_length_check CHECK (char_length(title) BETWEEN 2 AND 120),
  CONSTRAINT chat_channels_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object'),
  CONSTRAINT chat_channels_target_check CHECK (
    (channel_type = 'lobby' AND game_id IS NULL AND tournament_id IS NULL AND match_room_id IS NULL)
    OR (channel_type = 'game' AND game_id IS NOT NULL AND tournament_id IS NULL AND match_room_id IS NULL)
    OR (channel_type = 'tournament' AND tournament_id IS NOT NULL AND match_room_id IS NULL)
    OR (channel_type = 'match_room' AND match_room_id IS NOT NULL)
    OR (channel_type IN ('group', 'dm'))
  )
);

CREATE INDEX IF NOT EXISTS idx_chat_channels_list
  ON chat_channels(status, visibility, channel_type, last_message_at DESC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_channels_tournament
  ON chat_channels(tournament_id, status, created_at DESC)
  WHERE tournament_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_channels_match_room
  ON chat_channels(match_room_id, status, created_at DESC)
  WHERE match_room_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  role chat_membership_role NOT NULL DEFAULT 'member',
  status chat_membership_status NOT NULL DEFAULT 'active',
  muted_until TIMESTAMPTZ,
  last_read_message_id UUID,
  last_read_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_id, user_id),
  CONSTRAINT chat_memberships_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_memberships_user
  ON chat_memberships(user_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_memberships_channel_active
  ON chat_memberships(channel_id, status, role)
  WHERE status IN ('active', 'muted');

CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  sender_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  message_kind chat_message_kind NOT NULL DEFAULT 'user',
  status chat_message_status NOT NULL DEFAULT 'visible',
  body TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  client_message_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  hidden_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  hidden_at TIMESTAMPTZ,
  deleted_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_messages_body_length_check CHECK (char_length(body) BETWEEN 1 AND 1000),
  CONSTRAINT chat_messages_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object'),
  CONSTRAINT chat_messages_sender_check CHECK (
    (message_kind = 'system' AND sender_user_id IS NULL)
    OR (message_kind = 'user' AND sender_user_id IS NOT NULL)
  )
);

ALTER TABLE chat_channels
  ADD CONSTRAINT chat_channels_last_message_id_fkey
  FOREIGN KEY (last_message_id) REFERENCES chat_messages(id) ON DELETE SET NULL;

ALTER TABLE chat_memberships
  ADD CONSTRAINT chat_memberships_last_read_message_id_fkey
  FOREIGN KEY (last_read_message_id) REFERENCES chat_messages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created
  ON chat_messages(channel_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_chat_messages_sender_recent
  ON chat_messages(sender_user_id, channel_id, created_at DESC)
  WHERE sender_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_messages_client_message
  ON chat_messages(channel_id, sender_user_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_moderation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  message_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
  target_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  actor_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  event_type chat_moderation_event_type NOT NULL,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_moderation_events_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_moderation_events_channel
  ON chat_moderation_events(channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_moderation_events_message
  ON chat_moderation_events(message_id, created_at DESC)
  WHERE message_id IS NOT NULL;

INSERT INTO chat_channels (
  slug,
  channel_type,
  visibility,
  status,
  title,
  description,
  metadata
)
VALUES (
  'global_lobby',
  'lobby',
  'members',
  'active',
  'Global Lobby',
  'The signed-in Skillsroom community lobby.',
  '{"seeded": true, "batch": "messaging_foundation"}'::jsonb
)
ON CONFLICT (slug) DO UPDATE
  SET channel_type = EXCLUDED.channel_type,
      visibility = EXCLUDED.visibility,
      status = CASE WHEN chat_channels.status = 'archived' THEN chat_channels.status ELSE EXCLUDED.status END,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      metadata = chat_channels.metadata || EXCLUDED.metadata,
      updated_at = NOW();
