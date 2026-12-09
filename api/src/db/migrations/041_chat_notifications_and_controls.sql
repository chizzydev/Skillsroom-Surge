ALTER TABLE chat_memberships
  ADD COLUMN IF NOT EXISTS notification_level TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS dm_notification_level TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS push_enabled BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE chat_memberships
  DROP CONSTRAINT IF EXISTS chat_memberships_notification_level_check,
  ADD CONSTRAINT chat_memberships_notification_level_check
    CHECK (notification_level IN ('all', 'mentions', 'none'));

ALTER TABLE chat_memberships
  DROP CONSTRAINT IF EXISTS chat_memberships_dm_notification_level_check,
  ADD CONSTRAINT chat_memberships_dm_notification_level_check
    CHECK (dm_notification_level IN ('all', 'mentions', 'none'));

ALTER TABLE chat_channels
  ADD COLUMN IF NOT EXISTS slow_mode_seconds INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS lockdown_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS lockdown_reason TEXT,
  ADD COLUMN IF NOT EXISTS locked_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL;

ALTER TABLE chat_channels
  DROP CONSTRAINT IF EXISTS chat_channels_slow_mode_seconds_check,
  ADD CONSTRAINT chat_channels_slow_mode_seconds_check
    CHECK (slow_mode_seconds BETWEEN 0 AND 21600);

ALTER TABLE chat_channels
  DROP CONSTRAINT IF EXISTS chat_channels_lockdown_reason_length_check,
  ADD CONSTRAINT chat_channels_lockdown_reason_length_check
    CHECK (lockdown_reason IS NULL OR char_length(lockdown_reason) BETWEEN 3 AND 500);

CREATE TABLE IF NOT EXISTS chat_push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  keys JSONB NOT NULL DEFAULT '{}'::jsonb,
  user_agent TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, endpoint),
  CONSTRAINT chat_push_subscriptions_endpoint_length_check CHECK (char_length(endpoint) BETWEEN 20 AND 2048),
  CONSTRAINT chat_push_subscriptions_keys_object_check CHECK (jsonb_typeof(keys) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_push_subscriptions_user_enabled
  ON chat_push_subscriptions(user_id, enabled, updated_at DESC);
