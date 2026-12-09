CREATE TABLE IF NOT EXISTS mobile_push_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'expo',
  push_token TEXT NOT NULL,
  platform TEXT NOT NULL,
  device_id TEXT,
  installation_id TEXT,
  app_version TEXT,
  enabled BOOLEAN NOT NULL DEFAULT true,
  last_registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  disabled_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, push_token),
  CONSTRAINT mobile_push_devices_provider_check CHECK (provider IN ('expo')),
  CONSTRAINT mobile_push_devices_platform_check CHECK (platform IN ('android', 'ios')),
  CONSTRAINT mobile_push_devices_push_token_length_check CHECK (char_length(push_token) BETWEEN 20 AND 512),
  CONSTRAINT mobile_push_devices_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_mobile_push_devices_user_enabled
  ON mobile_push_devices(user_id, enabled, updated_at DESC);

CREATE TABLE IF NOT EXISTS mobile_push_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL REFERENCES user_notifications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_attempt_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  last_error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (notification_id, user_id),
  CONSTRAINT mobile_push_outbox_status_check CHECK (status IN ('queued', 'sending', 'delivered', 'failed', 'cancelled')),
  CONSTRAINT mobile_push_outbox_attempt_count_check CHECK (attempt_count >= 0),
  CONSTRAINT mobile_push_outbox_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_mobile_push_outbox_due
  ON mobile_push_outbox(status, next_attempt_at, created_at);

CREATE INDEX IF NOT EXISTS idx_mobile_push_outbox_user_created
  ON mobile_push_outbox(user_id, created_at DESC);
