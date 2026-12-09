ALTER TABLE chat_pinned_messages
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_chat_pinned_messages_expiry
  ON chat_pinned_messages(expires_at)
  WHERE unpinned_at IS NULL;
