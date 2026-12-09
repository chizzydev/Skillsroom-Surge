-- Targeted chat hot-path indexes for list/search/reaction/typing latency.

CREATE INDEX IF NOT EXISTS idx_chat_memberships_channel_active_user
  ON chat_memberships(channel_id, user_id)
  WHERE status IN ('active', 'muted');

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_visible_created_id
  ON chat_messages(channel_id, created_at DESC, id DESC)
  WHERE status IN ('visible', 'deleted');

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_sender_visible_recent
  ON chat_messages(channel_id, sender_user_id, created_at DESC)
  WHERE status = 'visible';

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_body_hash_recent
  ON chat_messages(channel_id, sender_user_id, body_hash, created_at DESC)
  WHERE status = 'visible';

CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_links_recent
  ON chat_messages(channel_id, created_at DESC, id DESC)
  WHERE status = 'visible'
    AND link_preview ? 'url';

CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_root_visible
  ON chat_messages(thread_root_message_id)
  WHERE status IN ('visible', 'deleted')
    AND thread_root_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_message_reactions_user_message_reaction
  ON chat_message_reactions(user_id, message_id, reaction);

CREATE INDEX IF NOT EXISTS idx_chat_attachments_message_status_created
  ON chat_attachments(message_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_chat_polls_message_active
  ON chat_polls(message_id)
  WHERE status IN ('open', 'closed');

CREATE INDEX IF NOT EXISTS idx_chat_message_bookmarks_user_message_lookup
  ON chat_message_bookmarks(user_id, message_id);

CREATE INDEX IF NOT EXISTS idx_chat_pinned_messages_channel_active_recent
  ON chat_pinned_messages(channel_id, pinned_at DESC)
  WHERE unpinned_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_message_mentions_message_user
  ON chat_message_mentions(message_id, mentioned_user_id);

CREATE INDEX IF NOT EXISTS idx_chat_message_mentions_user_message
  ON chat_message_mentions(mentioned_user_id, message_id);
