-- Chat hot-path indexes for mobile/web realtime scale.

CREATE INDEX IF NOT EXISTS idx_chat_poll_votes_option
  ON chat_poll_votes(option_id, poll_id);

CREATE INDEX IF NOT EXISTS idx_chat_memberships_user_status_channel
  ON chat_memberships(user_id, status, channel_id);

CREATE INDEX IF NOT EXISTS idx_chat_presence_recent_channel
  ON chat_presence(last_seen_at DESC, channel_id);
