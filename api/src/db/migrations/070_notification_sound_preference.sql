ALTER TABLE notification_preferences
  ADD COLUMN IF NOT EXISTS in_app_sound_enabled BOOLEAN NOT NULL DEFAULT TRUE;
