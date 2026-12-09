ALTER TABLE chat_memberships
  ADD COLUMN IF NOT EXISTS browser_push_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS mobile_push_enabled BOOLEAN NOT NULL DEFAULT false;

UPDATE chat_memberships
SET browser_push_enabled = true
WHERE push_enabled = true
  AND browser_push_enabled = false;

UPDATE chat_memberships
SET mobile_push_enabled = true
WHERE push_enabled = true
  AND mobile_push_enabled = false;

CREATE INDEX IF NOT EXISTS idx_chat_memberships_browser_push
  ON chat_memberships(channel_id, browser_push_enabled, status)
  WHERE browser_push_enabled = true;

CREATE INDEX IF NOT EXISTS idx_chat_memberships_mobile_push
  ON chat_memberships(channel_id, mobile_push_enabled, status)
  WHERE mobile_push_enabled = true;
