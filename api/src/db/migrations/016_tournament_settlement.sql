-- Tournament Engine Phase T23: tournament settlement, payouts, refunds, and ledger hooks.

DO $$ BEGIN
  CREATE TYPE tournament_settlement_status AS ENUM ('payout_pending', 'completed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_payout_status AS ENUM ('queued', 'completed', 'failed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_refund_status AS ENUM ('queued', 'completed', 'failed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS tournament_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE RESTRICT,
  currency TEXT NOT NULL DEFAULT 'NGN',
  gross_pool_minor INTEGER NOT NULL CHECK (gross_pool_minor >= 0),
  commission_bps INTEGER NOT NULL CHECK (commission_bps >= 0 AND commission_bps <= 3000),
  commission_minor INTEGER NOT NULL CHECK (commission_minor >= 0),
  payout_pool_minor INTEGER NOT NULL CHECK (payout_pool_minor >= 0),
  status tournament_settlement_status NOT NULL DEFAULT 'payout_pending',
  reserved_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  reserved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_by_user_id TEXT REFERENCES app_users(id),
  completed_at TIMESTAMPTZ,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_settlements_status
  ON tournament_settlements(status, created_at DESC);

CREATE TABLE IF NOT EXISTS tournament_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id UUID NOT NULL REFERENCES tournament_settlements(id) ON DELETE CASCADE,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE RESTRICT,
  prize_allocation_id UUID REFERENCES tournament_prize_allocations(id) ON DELETE SET NULL,
  entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  status tournament_payout_status NOT NULL DEFAULT 'queued',
  queued_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  completed_by_user_id TEXT REFERENCES app_users(id),
  completed_at TIMESTAMPTZ,
  payout_reference TEXT,
  failure_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournament_payouts_status
  ON tournament_payouts(status, created_at DESC);

CREATE TABLE IF NOT EXISTS tournament_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE RESTRICT,
  contribution_id UUID REFERENCES tournament_prize_contributions(id) ON DELETE SET NULL,
  entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  status tournament_refund_status NOT NULL DEFAULT 'queued',
  reason TEXT NOT NULL,
  queued_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  completed_by_user_id TEXT REFERENCES app_users(id),
  completed_at TIMESTAMPTZ,
  refund_reference TEXT,
  failure_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournament_refunds_status
  ON tournament_refunds(status, created_at DESC);
