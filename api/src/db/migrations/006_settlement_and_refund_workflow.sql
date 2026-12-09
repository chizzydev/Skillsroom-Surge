-- Phase 8 settlement, payout, and refund workflow.

DO $$ BEGIN
  CREATE TYPE settlement_status AS ENUM ('reserved', 'payout_pending', 'completed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE payout_status AS ENUM ('queued', 'completed', 'failed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE refund_status AS ENUM ('queued', 'completed', 'failed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS match_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE RESTRICT,
  result_claim_id UUID NOT NULL REFERENCES match_result_claims(id) ON DELETE RESTRICT,
  winner_participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE RESTRICT,
  winner_user_id TEXT NOT NULL REFERENCES app_users(id),
  currency TEXT NOT NULL DEFAULT 'NGN',
  gross_pool_minor INTEGER NOT NULL CHECK (gross_pool_minor > 0),
  commission_bps INTEGER NOT NULL CHECK (commission_bps >= 0 AND commission_bps <= 3000),
  commission_minor INTEGER NOT NULL CHECK (commission_minor >= 0),
  payout_minor INTEGER NOT NULL CHECK (payout_minor > 0),
  status settlement_status NOT NULL DEFAULT 'payout_pending',
  reserved_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  reserved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_by_user_id TEXT REFERENCES app_users(id),
  completed_at TIMESTAMPTZ,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_room_id)
);

CREATE INDEX IF NOT EXISTS idx_match_settlements_status
  ON match_settlements(status, created_at DESC);

CREATE TABLE IF NOT EXISTS match_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id UUID NOT NULL REFERENCES match_settlements(id) ON DELETE CASCADE,
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE RESTRICT,
  participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  status payout_status NOT NULL DEFAULT 'queued',
  queued_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  completed_by_user_id TEXT REFERENCES app_users(id),
  completed_at TIMESTAMPTZ,
  payout_reference TEXT,
  failure_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_match_payouts_status
  ON match_payouts(status, created_at DESC);

CREATE TABLE IF NOT EXISTS match_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE RESTRICT,
  participant_id UUID NOT NULL REFERENCES match_participants(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  status refund_status NOT NULL DEFAULT 'queued',
  reason TEXT NOT NULL,
  queued_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  completed_by_user_id TEXT REFERENCES app_users(id),
  completed_at TIMESTAMPTZ,
  refund_reference TEXT,
  failure_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_room_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_match_refunds_status
  ON match_refunds(status, created_at DESC);
