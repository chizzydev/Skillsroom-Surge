DO $$ BEGIN
  CREATE TYPE community_referral_code_status AS ENUM ('active', 'disabled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE community_referral_status AS ENUM (
    'pending_activation',
    'reward_eligible',
    'reward_issued',
    'reward_held',
    'rejected'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS community_referral_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL UNIQUE REFERENCES app_users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  status community_referral_code_status NOT NULL DEFAULT 'active',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_community_referral_codes_status
  ON community_referral_codes(status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  referred_user_id TEXT NOT NULL UNIQUE REFERENCES app_users(id) ON DELETE CASCADE,
  referral_code_id UUID NOT NULL REFERENCES community_referral_codes(id) ON DELETE CASCADE,
  status community_referral_status NOT NULL DEFAULT 'pending_activation',
  issued_rewards JSONB NOT NULL DEFAULT '[]'::jsonb,
  eligibility_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_path TEXT,
  channel TEXT,
  signup_ip_hash TEXT,
  signup_user_agent TEXT,
  activated_at TIMESTAMPTZ,
  eligible_at TIMESTAMPTZ,
  issued_at TIMESTAMPTZ,
  held_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  hold_reason TEXT,
  rejection_reason TEXT,
  reviewed_by_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT community_referrals_no_self_referral CHECK (referrer_user_id <> referred_user_id),
  CONSTRAINT community_referrals_issued_rewards_array CHECK (jsonb_typeof(issued_rewards) = 'array'),
  CONSTRAINT community_referrals_eligibility_snapshot_object CHECK (jsonb_typeof(eligibility_snapshot) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_community_referrals_referrer
  ON community_referrals(referrer_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_referrals_status
  ON community_referrals(status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_referral_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id UUID NOT NULL REFERENCES community_referrals(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  actor_user_id TEXT REFERENCES app_users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_community_referral_events_referral
  ON community_referral_events(referral_id, created_at ASC);
