-- Phase 10 notifications and community layer.

DO $$ BEGIN
  CREATE TYPE notification_channel AS ENUM ('in_app', 'email', 'sms');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE notification_status AS ENUM ('unread', 'read', 'archived');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE room_invite_status AS ENUM ('pending', 'accepted', 'declined', 'expired', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE activity_feed_visibility AS ENUM ('public', 'participants', 'admins');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES app_users(id),
  channel notification_channel NOT NULL DEFAULT 'in_app',
  status notification_status NOT NULL DEFAULT 'unread',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_url TEXT,
  notification_type TEXT NOT NULL,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_status
  ON user_notifications(user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  sms_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  room_invites_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  match_updates_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  marketing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  quiet_hours_start TIME,
  quiet_hours_end TIME,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  inviter_user_id TEXT NOT NULL REFERENCES app_users(id),
  invitee_user_id TEXT NOT NULL REFERENCES app_users(id),
  status room_invite_status NOT NULL DEFAULT 'pending',
  message TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_room_id, invitee_user_id)
);

CREATE INDEX IF NOT EXISTS idx_room_invites_invitee_status
  ON room_invites(invitee_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_room_invites_room
  ON room_invites(match_room_id, created_at DESC);

CREATE TABLE IF NOT EXISTS activity_feed_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id TEXT REFERENCES app_users(id),
  subject_user_id TEXT REFERENCES app_users(id),
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  visibility activity_feed_visibility NOT NULL DEFAULT 'public',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_feed_visibility_created
  ON activity_feed_items(visibility, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_feed_room
  ON activity_feed_items(match_room_id, created_at DESC);
