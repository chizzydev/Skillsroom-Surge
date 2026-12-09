ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', COALESCE(body, ''))) STORED;

CREATE INDEX IF NOT EXISTS idx_chat_messages_search_vector
  ON chat_messages USING GIN (search_vector)
  WHERE status = 'visible';

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_visible_cursor
  ON chat_messages(channel_id, created_at DESC, id DESC)
  WHERE status IN ('visible', 'deleted');

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_links
  ON chat_messages(channel_id, created_at DESC, id DESC)
  WHERE status = 'visible' AND link_preview ? 'url';
