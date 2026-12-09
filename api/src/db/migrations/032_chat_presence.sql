ALTER TABLE chat_memberships
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS chat_presence (
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  typing_until TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (channel_id, user_id),
  CONSTRAINT chat_presence_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_presence_channel_seen
  ON chat_presence(channel_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_presence_channel_typing
  ON chat_presence(channel_id, typing_until DESC)
  WHERE typing_until IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_memberships_seen
  ON chat_memberships(channel_id, last_seen_at DESC)
  WHERE last_seen_at IS NOT NULL;
