-- Tournament Engine Phase 1 hardening: explicit prize sources, scoring modes, and payout distribution policy.

DO $$ BEGIN
  CREATE TYPE tournament_scoring_mode AS ENUM (
    'match_win_loss',
    'cumulative_score',
    'points',
    'placement'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_prize_distribution_mode AS ENUM (
    'winner_take_all',
    'top_2_split',
    'top_3_split',
    'custom_fixed',
    'custom_percentage'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_prize_source AS ENUM (
    'participant_entries',
    'sponsor_contribution',
    'platform_bonus',
    'manual_adjustment'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_contribution_status AS ENUM (
    'planned',
    'submitted',
    'approved',
    'rejected',
    'cancelled',
    'refunded'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE tournaments
  ADD COLUMN IF NOT EXISTS scoring_mode tournament_scoring_mode NOT NULL DEFAULT 'match_win_loss',
  ADD COLUMN IF NOT EXISTS prize_distribution_mode tournament_prize_distribution_mode NOT NULL DEFAULT 'winner_take_all';

CREATE TABLE IF NOT EXISTS tournament_prize_contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  source tournament_prize_source NOT NULL,
  status tournament_contribution_status NOT NULL DEFAULT 'planned',
  contributor_user_id TEXT REFERENCES app_users(id),
  tournament_entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  external_reference TEXT,
  proof_url TEXT,
  notes TEXT,
  reviewed_by_user_id TEXT REFERENCES app_users(id),
  reviewed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_contribution_source_check CHECK (
    (source = 'participant_entries' AND tournament_entry_id IS NOT NULL)
    OR (source IN ('sponsor_contribution', 'platform_bonus', 'manual_adjustment'))
  )
);

CREATE INDEX IF NOT EXISTS idx_tournament_prize_contributions_tournament
  ON tournament_prize_contributions(tournament_id, source, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_prize_contributions_contributor
  ON tournament_prize_contributions(contributor_user_id, created_at DESC)
  WHERE contributor_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tournament_prize_contributions_entry
  ON tournament_prize_contributions(tournament_entry_id, created_at DESC)
  WHERE tournament_entry_id IS NOT NULL;
