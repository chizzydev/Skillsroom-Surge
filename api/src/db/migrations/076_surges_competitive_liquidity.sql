-- E1 Competitive Liquidity Core.
CREATE TABLE IF NOT EXISTS surge_ready_windows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  region TEXT NOT NULL,
  skill_level TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready',
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  matched_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT surge_ready_windows_status_check CHECK (status IN ('ready','matched','expired','cancelled')),
  CONSTRAINT surge_ready_windows_platform_length_check CHECK (char_length(platform) BETWEEN 2 AND 40),
  CONSTRAINT surge_ready_windows_region_length_check CHECK (char_length(region) BETWEEN 2 AND 80),
  CONSTRAINT surge_ready_windows_skill_check CHECK (skill_level IN ('beginner','casual','competitive','expert','any')),
  CONSTRAINT surge_ready_windows_expiry_check CHECK (expires_at > starts_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_surge_ready_windows_one_ready_per_game
  ON surge_ready_windows(user_id, game_id) WHERE status='ready';
CREATE INDEX IF NOT EXISTS idx_surge_ready_windows_matching
  ON surge_ready_windows(game_id, status, expires_at, updated_at DESC);

CREATE TABLE IF NOT EXISTS surge_demands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_challenge_id UUID NOT NULL UNIQUE REFERENCES match_challenges(id) ON DELETE CASCADE,
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  creator_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  game_id UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  region TEXT NOT NULL,
  skill_level TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  dispatch_mode TEXT NOT NULL DEFAULT 'targeted_unpaid',
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_dispatched_at TIMESTAMPTZ,
  matched_at TIMESTAMPTZ,
  matched_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  cancelled_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT surge_demands_status_check CHECK (status IN ('open','matched','expired','cancelled')),
  CONSTRAINT surge_demands_dispatch_mode_check CHECK (dispatch_mode IN ('targeted_unpaid','match_boost','surge','final_call'))
);
CREATE INDEX IF NOT EXISTS idx_surge_demands_creator ON surge_demands(creator_user_id,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_surge_demands_room ON surge_demands(match_room_id,status);

CREATE TABLE IF NOT EXISTS surge_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  demand_id UUID NOT NULL REFERENCES surge_demands(id) ON DELETE CASCADE,
  ready_window_id UUID REFERENCES surge_ready_windows(id) ON DELETE SET NULL,
  recipient_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'created',
  incentive_tier TEXT NOT NULL DEFAULT 'normal',
  incentive_reference_usd NUMERIC(12,6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  delivered_at TIMESTAMPTZ,
  viewed_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  expired_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT surge_offers_status_check CHECK (status IN ('created','delivered','viewed','accepted','rejected','expired','superseded')),
  CONSTRAINT surge_offers_tier_check CHECK (incentive_tier IN ('normal','match_boost','surge','final_call')),
  CONSTRAINT surge_offers_e1_unpaid_check CHECK (incentive_tier <> 'normal' OR incentive_reference_usd IS NULL),
  CONSTRAINT surge_offers_expiry_check CHECK (expires_at > created_at),
  UNIQUE (demand_id, recipient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_surge_offers_recipient ON surge_offers(recipient_user_id,status,expires_at,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_surge_offers_demand ON surge_offers(demand_id,status,created_at DESC);
