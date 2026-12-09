ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS mentions JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS link_preview JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chat_messages_mentions_array_check'
  ) THEN
    ALTER TABLE chat_messages
      ADD CONSTRAINT chat_messages_mentions_array_check CHECK (jsonb_typeof(mentions) = 'array');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chat_messages_link_preview_object_check'
  ) THEN
    ALTER TABLE chat_messages
      ADD CONSTRAINT chat_messages_link_preview_object_check CHECK (jsonb_typeof(link_preview) = 'object');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_chat_messages_reply
  ON chat_messages(reply_to_message_id)
  WHERE reply_to_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_message_mentions (
  message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  mentioned_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  mention_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, mentioned_user_id),
  CONSTRAINT chat_message_mentions_text_check CHECK (char_length(mention_text) BETWEEN 1 AND 32)
);

CREATE INDEX IF NOT EXISTS idx_chat_message_mentions_user
  ON chat_message_mentions(mentioned_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_message_reactions (
  message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  reaction TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id, reaction),
  CONSTRAINT chat_message_reactions_reaction_check CHECK (reaction ~ '^[a-z0-9_:+-]{1,32}$'),
  CONSTRAINT chat_message_reactions_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_message_reactions_message
  ON chat_message_reactions(message_id, reaction, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_pinned_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  pinned_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  pinned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unpinned_at TIMESTAMPTZ,
  unpinned_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  CONSTRAINT chat_pinned_messages_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_pinned_messages_active_unique
  ON chat_pinned_messages(channel_id, message_id)
  WHERE unpinned_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_pinned_messages_channel_active
  ON chat_pinned_messages(channel_id, pinned_at DESC)
  WHERE unpinned_at IS NULL;
