CREATE TABLE IF NOT EXISTS match_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL UNIQUE REFERENCES match_rooms(id) ON DELETE CASCADE,
  creator_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  visibility TEXT NOT NULL DEFAULT 'public',
  status TEXT NOT NULL DEFAULT 'open',
  platform TEXT NOT NULL,
  region TEXT NOT NULL,
  skill_level TEXT NOT NULL,
  creator_trust_score INTEGER NOT NULL DEFAULT 1000,
  accepted_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  accepted_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT match_challenges_visibility_check CHECK (visibility IN ('public', 'private')),
  CONSTRAINT match_challenges_status_check CHECK (status IN ('open', 'accepted', 'cancelled', 'expired')),
  CONSTRAINT match_challenges_platform_length_check CHECK (char_length(platform) BETWEEN 2 AND 40),
  CONSTRAINT match_challenges_region_length_check CHECK (char_length(region) BETWEEN 2 AND 80),
  CONSTRAINT match_challenges_skill_level_check CHECK (skill_level IN ('beginner', 'casual', 'competitive', 'expert', 'any')),
  CONSTRAINT match_challenges_creator_trust_score_check CHECK (creator_trust_score >= 0)
);

CREATE INDEX IF NOT EXISTS idx_match_challenges_marketplace
  ON match_challenges(status, visibility, expires_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_match_challenges_creator
  ON match_challenges(creator_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_match_challenges_acceptor
  ON match_challenges(accepted_by_user_id, accepted_at DESC)
  WHERE accepted_by_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_match_challenges_filters
  ON match_challenges(platform, region, skill_level, created_at DESC);
