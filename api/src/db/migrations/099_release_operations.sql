CREATE TABLE release_worker_heartbeats (
  role TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('running','healthy','failed','stopped')),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  last_success_at TIMESTAMPTZ,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  PRIMARY KEY (role, instance_id)
);
CREATE INDEX release_worker_heartbeat_age ON release_worker_heartbeats(last_seen_at);
CREATE TABLE release_rate_limits (
  namespace TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  window_start BIGINT NOT NULL,
  hits INTEGER NOT NULL CHECK (hits >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (namespace, key_hash, window_start)
);
CREATE INDEX release_rate_limit_expiry ON release_rate_limits(expires_at);
