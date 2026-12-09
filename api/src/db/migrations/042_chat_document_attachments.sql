ALTER TABLE chat_attachments DROP CONSTRAINT IF EXISTS chat_attachments_type_check;
ALTER TABLE chat_attachments
  ADD CONSTRAINT chat_attachments_type_check
  CHECK (attachment_type IN ('image', 'document'));

ALTER TABLE chat_attachments DROP CONSTRAINT IF EXISTS chat_attachments_mime_check;
ALTER TABLE chat_attachments
  ADD CONSTRAINT chat_attachments_mime_check
  CHECK (
    mime_type IS NULL OR mime_type IN (
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.oasis.opendocument.text',
      'text/plain'
    )
  );

ALTER TABLE chat_attachments DROP CONSTRAINT IF EXISTS chat_attachments_size_check;
ALTER TABLE chat_attachments
  ADD CONSTRAINT chat_attachments_size_check
  CHECK (
    byte_size IS NULL
    OR (attachment_type = 'image' AND byte_size BETWEEN 1 AND 8388608)
    OR (attachment_type = 'document' AND byte_size BETWEEN 1 AND 12582912)
  );

ALTER TABLE chat_attachments DROP CONSTRAINT IF EXISTS chat_attachments_dimensions_check;
ALTER TABLE chat_attachments
  ADD CONSTRAINT chat_attachments_dimensions_check
  CHECK (
    (attachment_type = 'image' AND (
      (width IS NULL AND height IS NULL)
      OR (width BETWEEN 1 AND 12000 AND height BETWEEN 1 AND 12000)
    ))
    OR (attachment_type = 'document' AND width IS NULL AND height IS NULL)
  );

CREATE INDEX IF NOT EXISTS idx_chat_attachments_channel_type_created
  ON chat_attachments (channel_id, attachment_type, created_at DESC, id DESC)
  WHERE status IN ('attached', 'hidden');
