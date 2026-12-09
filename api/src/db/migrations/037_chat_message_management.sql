ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS edit_count INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chat_messages_edit_count_check'
  ) THEN
    ALTER TABLE chat_messages
      ADD CONSTRAINT chat_messages_edit_count_check CHECK (edit_count >= 0);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS chat_message_edits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  editor_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  previous_body TEXT NOT NULL,
  previous_body_hash TEXT NOT NULL,
  replacement_body_hash TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_message_edits_previous_body_length_check CHECK (char_length(previous_body) BETWEEN 1 AND 1000),
  CONSTRAINT chat_message_edits_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_message_edits_message
  ON chat_message_edits(message_id, edited_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_message_edits_channel
  ON chat_message_edits(channel_id, edited_at DESC);
