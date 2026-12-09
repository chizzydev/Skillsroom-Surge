-- E2 Participation Qualification Bridge.
-- Accepted Surge liquidity is not reward-eligible until competitive activity resolves.
CREATE TABLE IF NOT EXISTS surge_participation_qualifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  surge_offer_id UUID NOT NULL UNIQUE REFERENCES surge_offers(id) ON DELETE CASCADE,
  surge_demand_id UUID NOT NULL REFERENCES surge_demands(id) ON DELETE CASCADE,
  match_room_id UUID NOT NULL REFERENCES match_rooms(id) ON DELETE CASCADE,
  recipient_user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  result_claim_id UUID REFERENCES match_result_claims(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  qualification_source TEXT NOT NULL DEFAULT 'result_claim_pending',
  qualified_at TIMESTAMPTZ,
  blocked_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  resolved_by_user_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT surge_participation_qualifications_status_check
    CHECK (status IN ('pending','qualified','blocked','revoked')),
  CONSTRAINT surge_participation_qualifications_source_check
    CHECK (qualification_source IN (
      'result_claim_pending',
      'opponent_agreement',
      'opponent_dispute',
      'adjudication',
      'result_rejected',
      'match_voided'
    )),
  CONSTRAINT surge_participation_qualifications_qualified_at_check
    CHECK (status <> 'qualified' OR qualified_at IS NOT NULL),
  UNIQUE (match_room_id, recipient_user_id)
);

CREATE INDEX IF NOT EXISTS idx_surge_participation_qualifications_recipient
  ON surge_participation_qualifications(recipient_user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_surge_participation_qualifications_room
  ON surge_participation_qualifications(match_room_id, status);
CREATE INDEX IF NOT EXISTS idx_surge_participation_qualifications_claim
  ON surge_participation_qualifications(result_claim_id)
  WHERE result_claim_id IS NOT NULL;
