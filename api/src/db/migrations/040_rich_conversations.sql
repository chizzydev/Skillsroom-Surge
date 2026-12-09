ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS thread_root_message_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS forwarded_from_message_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS forwarded_from_channel_id UUID REFERENCES chat_channels(id) ON DELETE SET NULL;

UPDATE chat_messages child
SET thread_root_message_id = COALESCE(parent.thread_root_message_id, parent.id)
FROM chat_messages parent
WHERE child.reply_to_message_id = parent.id
  AND child.thread_root_message_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_thread
  ON chat_messages(channel_id, thread_root_message_id, created_at ASC, id ASC)
  WHERE thread_root_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_forward_source
  ON chat_messages(forwarded_from_message_id)
  WHERE forwarded_from_message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_message_bookmarks (
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  message_id UUID NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_message_bookmarks_user
  ON chat_message_bookmarks(user_id, created_at DESC, message_id DESC);

DO $$ BEGIN
  CREATE TYPE chat_poll_status AS ENUM ('open', 'closed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS chat_polls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  message_id UUID NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
  created_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  question TEXT NOT NULL,
  allow_multiple BOOLEAN NOT NULL DEFAULT FALSE,
  status chat_poll_status NOT NULL DEFAULT 'open',
  closes_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chat_polls_question_length_check CHECK (char_length(question) BETWEEN 3 AND 240),
  CONSTRAINT chat_polls_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_chat_polls_channel
  ON chat_polls(channel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_poll_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES chat_polls(id) ON DELETE CASCADE,
  option_order SMALLINT NOT NULL,
  label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (poll_id, option_order),
  CONSTRAINT chat_poll_options_order_check CHECK (option_order BETWEEN 0 AND 9),
  CONSTRAINT chat_poll_options_label_length_check CHECK (char_length(label) BETWEEN 1 AND 120)
);

CREATE TABLE IF NOT EXISTS chat_poll_votes (
  poll_id UUID NOT NULL REFERENCES chat_polls(id) ON DELETE CASCADE,
  option_id UUID NOT NULL REFERENCES chat_poll_options(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (poll_id, option_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_poll_votes_user
  ON chat_poll_votes(poll_id, user_id, created_at DESC);

DO $$ BEGIN
  CREATE TYPE scheduled_chat_announcement_status AS ENUM ('scheduled', 'publishing', 'published', 'cancelled', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS scheduled_chat_announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES chat_channels(id) ON DELETE CASCADE,
  created_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status scheduled_chat_announcement_status NOT NULL DEFAULT 'scheduled',
  published_message_id UUID REFERENCES chat_messages(id) ON DELETE SET NULL,
  claimed_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  failure_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT scheduled_chat_announcements_body_length_check CHECK (char_length(body) BETWEEN 1 AND 1000),
  CONSTRAINT scheduled_chat_announcements_metadata_object_check CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_scheduled_chat_announcements_due
  ON scheduled_chat_announcements(scheduled_for ASC)
  WHERE status = 'scheduled';
