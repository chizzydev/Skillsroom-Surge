DO $$ BEGIN
  CREATE TYPE chat_dm_request_status AS ENUM ('pending', 'accepted', 'declined', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS chat_dm_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  recipient_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  channel_id UUID REFERENCES chat_channels(id) ON DELETE SET NULL,
  status chat_dm_request_status NOT NULL DEFAULT 'pending',
  intro_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_dm_requests_not_self_check CHECK (requester_user_id <> recipient_user_id),
  CONSTRAINT chat_dm_requests_intro_length_check CHECK (intro_message IS NULL OR char_length(intro_message) BETWEEN 1 AND 500),
  CONSTRAINT chat_dm_requests_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_dm_requests_open_pair
  ON chat_dm_requests(LEAST(requester_user_id, recipient_user_id), GREATEST(requester_user_id, recipient_user_id))
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_chat_dm_requests_recipient
  ON chat_dm_requests(recipient_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_dm_requests_requester
  ON chat_dm_requests(requester_user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_user_blocks (
  blocker_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  blocked_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_user_id, blocked_user_id),
  CONSTRAINT chat_user_blocks_not_self_check CHECK (blocker_user_id <> blocked_user_id),
  CONSTRAINT chat_user_blocks_reason_length_check CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 500),
  CONSTRAINT chat_user_blocks_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_user_blocks_blocked
  ON chat_user_blocks(blocked_user_id, created_at DESC);
