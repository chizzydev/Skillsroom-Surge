-- E3A Paid Surge Escalation + exactly-once reward entitlement.
ALTER TABLE surge_demands
  ADD COLUMN IF NOT EXISTS dispatch_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE surge_demands
  DROP CONSTRAINT IF EXISTS surge_demands_dispatch_count_check;
ALTER TABLE surge_demands
  ADD CONSTRAINT surge_demands_dispatch_count_check CHECK (dispatch_count >= 0);

ALTER TABLE surge_offers
  DROP CONSTRAINT IF EXISTS surge_offers_e1_unpaid_check;
ALTER TABLE surge_offers
  DROP CONSTRAINT IF EXISTS surge_offers_incentive_reference_check;
ALTER TABLE surge_offers
  ADD CONSTRAINT surge_offers_incentive_reference_check CHECK (
    (incentive_tier = 'normal' AND incentive_reference_usd IS NULL)
    OR
    (incentive_tier IN ('match_boost','surge','final_call')
      AND incentive_reference_usd IS NOT NULL
      AND incentive_reference_usd > 0)
  );

CREATE TABLE IF NOT EXISTS surge_reward_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  qualification_id UUID NOT NULL UNIQUE REFERENCES surge_participation_qualifications(id) ON DELETE CASCADE,
  surge_offer_id UUID NOT NULL UNIQUE REFERENCES surge_offers(id) ON DELETE CASCADE,
  surge_demand_id UUID NOT NULL REFERENCES surge_demands(id) ON DELETE CASCADE,
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  recipient_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  reference_reward_usd NUMERIC(12,6) NOT NULL,
  coin_id TEXT NOT NULL DEFAULT 'solana',
  status TEXT NOT NULL DEFAULT 'pending_quote',
  quote_price_usd NUMERIC(24,10),
  quote_timestamp TIMESTAMPTZ,
  reward_lamports BIGINT,
  wallet_address TEXT,
  transaction_signature TEXT,
  paid_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT surge_reward_entitlements_reward_positive_check CHECK (reference_reward_usd > 0),
  CONSTRAINT surge_reward_entitlements_status_check CHECK (status IN ('pending_quote','quoted','payout_pending','paid','cancelled')),
  CONSTRAINT surge_reward_entitlements_coin_id_check CHECK (char_length(coin_id) BETWEEN 2 AND 80),
  CONSTRAINT surge_reward_entitlements_paid_check CHECK (status <> 'paid' OR (transaction_signature IS NOT NULL AND paid_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_surge_reward_entitlements_recipient
  ON surge_reward_entitlements(recipient_user_id,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_surge_reward_entitlements_room
  ON surge_reward_entitlements(match_room_id,status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_surge_reward_entitlements_tx_signature
  ON surge_reward_entitlements(transaction_signature)
  WHERE transaction_signature IS NOT NULL;
