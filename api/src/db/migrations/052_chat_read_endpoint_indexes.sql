CREATE INDEX IF NOT EXISTS idx_chat_attachments_attached_channel_created
  ON chat_attachments(channel_id, created_at DESC, id DESC)
  WHERE status = 'attached';

CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_channel_created
  ON chat_messages(channel_id, thread_root_message_id, created_at DESC, id DESC)
  WHERE status IN ('visible', 'deleted') AND thread_root_message_id IS NOT NULL;
