-- Phase 1 auth and security foundation.
-- These tables become active when the production migration runner lands in Phase 2.

CREATE TABLE IF NOT EXISTS security_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  actor_user_id TEXT,
  actor_role TEXT,
  target_user_id TEXT,
  request_id TEXT,
  ip_address TEXT,
  user_agent TEXT,
  request_method TEXT,
  request_path TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_events_created_at
  ON security_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_events_actor
  ON security_events (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_events_event
  ON security_events (event, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_step_up_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id TEXT NOT NULL,
  method TEXT NOT NULL,
  reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_step_up_events_admin
  ON admin_step_up_events (admin_user_id, created_at DESC);
