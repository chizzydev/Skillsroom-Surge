DO $$ BEGIN
  CREATE TYPE chat_attachment_status AS ENUM ('pending', 'ready', 'attached', 'hidden', 'deleted', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_body_length_check;
ALTER TABLE chat_messages
  ADD CONSTRAINT chat_messages_body_length_check CHECK (char_length(body) BETWEEN 0 AND 1000);

ALTER TYPE chat_moderation_event_type ADD VALUE IF NOT EXISTS 'attachment_reported';
ALTER TYPE chat_moderation_event_type ADD VALUE IF NOT EXISTS 'attachment_hidden';
ALTER TYPE chat_moderation_event_type ADD VALUE IF NOT EXISTS 'attachment_deleted';

CREATE TABLE IF NOT EXISTS chat_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  message_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
  uploader_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  attachment_type TEXT NOT NULL DEFAULT 'image',
  status chat_attachment_status NOT NULL DEFAULT 'pending',
  storage_key TEXT,
  mime_type TEXT,
  byte_size INTEGER,
  width INTEGER,
  height INTEGER,
  sha256 TEXT,
  original_name TEXT,
  alt_text TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ready_at TIMESTAMPTZ,
  attached_at TIMESTAMPTZ,
  hidden_at TIMESTAMPTZ,
  hidden_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  deleted_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '1 hour'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_attachments_type_check CHECK (attachment_type = 'image'),
  CONSTRAINT chat_attachments_mime_check CHECK (mime_type IS NULL OR mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT chat_attachments_size_check CHECK (byte_size IS NULL OR byte_size BETWEEN 1 AND 8388608),
  CONSTRAINT chat_attachments_dimensions_check CHECK ((width IS NULL AND height IS NULL) OR (width BETWEEN 1 AND 12000 AND height BETWEEN 1 AND 12000)),
  CONSTRAINT chat_attachments_sha_check CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chat_attachments_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_message
  ON chat_attachments(message_id, created_at ASC)
  WHERE message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_attachments_channel_gallery
  ON chat_attachments(channel_id, created_at DESC, id DESC)
  WHERE status = 'attached';

CREATE INDEX IF NOT EXISTS idx_chat_attachments_pending_expiry
  ON chat_attachments(expires_at)
  WHERE status IN ('pending', 'ready', 'failed');

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_attachments_storage_key
  ON chat_attachments(storage_key)
  WHERE storage_key IS NOT NULL;
