-- E5D: authorization is independent of immutable quote/payment history.
ALTER TABLE surge_reward_entitlements ADD COLUMN IF NOT EXISTS authorization_status TEXT NOT NULL DEFAULT 'eligible'
  CHECK (authorization_status IN ('eligible','pending','blocked','revoked'));
UPDATE surge_reward_entitlements e SET authorization_status=CASE WHEN q.status='qualified' THEN 'eligible' ELSE q.status END
FROM surge_participation_qualifications q WHERE q.id=e.qualification_id;

CREATE OR REPLACE FUNCTION e5d_entitlement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE eligible BOOLEAN; field TEXT;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Entitlement history cannot be deleted or reissued' USING ERRCODE='23514'; END IF;
  IF TG_OP='INSERT' AND NEW.status<>'pending_quote' THEN RAISE EXCEPTION 'Entitlement must begin without quote or payment' USING ERRCODE='23514'; END IF;
  IF NEW.coin_id<>'solana' THEN RAISE EXCEPTION 'Unsupported reward asset' USING ERRCODE='23514'; END IF;
  IF NEW.status='pending_quote' AND (NEW.quote_price_usd IS NOT NULL OR NEW.quote_timestamp IS NOT NULL OR NEW.reward_lamports IS NOT NULL OR NEW.transaction_signature IS NOT NULL OR NEW.wallet_address IS NOT NULL OR NEW.paid_at IS NOT NULL)
    THEN RAISE EXCEPTION 'Unquoted entitlement contains economic state' USING ERRCODE='23514'; END IF;
  IF NEW.status IN ('quoted','payout_pending','paid') AND (NEW.quote_price_usd IS NULL OR NEW.quote_price_usd<=0 OR NEW.quote_timestamp IS NULL OR NEW.reward_lamports IS NULL OR NEW.reward_lamports<=0)
    THEN RAISE EXCEPTION 'Complete positive locked quote is required' USING ERRCODE='23514'; END IF;
  IF NEW.status IN ('payout_pending','paid') AND (NEW.transaction_signature IS NULL OR NEW.wallet_address IS NULL OR NEW.metadata->>'payout_raw_transaction_sha256' IS NULL)
    THEN RAISE EXCEPTION 'Durable payment identity is required' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
      (OLD.status='pending_quote' AND NEW.status IN ('quoted','cancelled')) OR
      (OLD.status='quoted' AND NEW.status IN ('payout_pending','cancelled')) OR
      (OLD.status='payout_pending' AND NEW.status='paid'))
      THEN RAISE EXCEPTION 'Invalid economic state transition' USING ERRCODE='23514'; END IF;
    IF OLD.transaction_signature IS NULL AND NEW.transaction_signature IS NOT NULL AND NOT(OLD.status='quoted' AND NEW.status='payout_pending')
      THEN RAISE EXCEPTION 'Signature must be reserved from a locked quote' USING ERRCODE='23514'; END IF;
    IF ROW(NEW.qualification_id,NEW.surge_offer_id,NEW.surge_demand_id,NEW.match_room_id,NEW.recipient_user_id,NEW.reference_reward_usd,NEW.coin_id)
      IS DISTINCT FROM ROW(OLD.qualification_id,OLD.surge_offer_id,OLD.surge_demand_id,OLD.match_room_id,OLD.recipient_user_id,OLD.reference_reward_usd,OLD.coin_id)
      THEN RAISE EXCEPTION 'Entitlement identity is immutable' USING ERRCODE='23514'; END IF;
    IF OLD.quote_price_usd IS NOT NULL THEN
      IF ROW(NEW.quote_price_usd,NEW.quote_timestamp,NEW.reward_lamports) IS DISTINCT FROM ROW(OLD.quote_price_usd,OLD.quote_timestamp,OLD.reward_lamports)
        THEN RAISE EXCEPTION 'Locked quote is immutable' USING ERRCODE='23514'; END IF;
      FOREACH field IN ARRAY ARRAY['quote_source','quote_network','quote_mint','coingecko_last_trade_timestamp','coingecko_observed_at','quote_precision'] LOOP
        IF NEW.metadata->field IS DISTINCT FROM OLD.metadata->field THEN RAISE EXCEPTION 'Quote provenance is immutable' USING ERRCODE='23514'; END IF;
      END LOOP;
    END IF;
    IF OLD.transaction_signature IS NOT NULL THEN
      IF ROW(NEW.transaction_signature,NEW.wallet_address) IS DISTINCT FROM ROW(OLD.transaction_signature,OLD.wallet_address)
        THEN RAISE EXCEPTION 'Reserved payment identity is immutable' USING ERRCODE='23514'; END IF;
      FOREACH field IN ARRAY ARRAY['payout_attempt_id','payout_cluster','payout_payer','payout_exact_locked_lamports','payout_bootstrap_lamports','payout_blockhash','payout_last_valid_block_height','payout_raw_transaction_base64','payout_raw_transaction_sha256'] LOOP
        IF NEW.metadata->field IS DISTINCT FROM OLD.metadata->field THEN RAISE EXCEPTION 'Reserved payment witness is immutable' USING ERRCODE='23514'; END IF;
      END LOOP;
    END IF;
    IF OLD.status='paid' AND (NEW.status<>'paid' OR NEW.paid_at IS DISTINCT FROM OLD.paid_at) THEN RAISE EXCEPTION 'Paid history is immutable' USING ERRCODE='23514'; END IF;
    IF OLD.status='cancelled' AND NEW.status<>'cancelled' THEN RAISE EXCEPTION 'Cancelled entitlement cannot be resurrected' USING ERRCODE='23514'; END IF;
    IF OLD.status IN ('quoted','payout_pending','paid') AND NEW.status='pending_quote' THEN RAISE EXCEPTION 'Economic state cannot rewind' USING ERRCODE='23514'; END IF;
    IF OLD.status IN ('payout_pending','paid') AND NEW.status='quoted' THEN RAISE EXCEPTION 'Reserved payment cannot be replaced' USING ERRCODE='23514'; END IF;
  END IF;
  IF TG_OP='INSERT' OR (TG_OP='UPDATE' AND ((OLD.status='pending_quote' AND NEW.status='quoted') OR (OLD.status='quoted' AND NEW.status='payout_pending'))) THEN
    SELECT q.status='qualified' AND so.status='accepted'
      AND q.surge_offer_id=NEW.surge_offer_id AND q.surge_demand_id=NEW.surge_demand_id
      AND q.match_room_id=NEW.match_room_id AND q.recipient_user_id=NEW.recipient_user_id
      AND so.demand_id=NEW.surge_demand_id
      AND so.recipient_user_id=NEW.recipient_user_id AND so.incentive_reference_usd=NEW.reference_reward_usd
      AND so.incentive_tier IN ('match_boost','surge','final_call')
      AND rc.match_room_id=q.match_room_id AND rc.status IN ('opponent_agreed','admin_approved')
      AND (q.qualification_source='opponent_agreement' OR (q.qualification_source='adjudication' AND rc.status='admin_approved'))
      AND EXISTS(SELECT 1 FROM match_evidence_items proof WHERE proof.result_claim_id=rc.id AND proof.evidence_type IN ('screenshot','video','link') AND proof.uri IS NOT NULL)
      AND EXISTS(SELECT 1 FROM match_rooms room WHERE room.id=NEW.match_room_id AND room.entry_amount_minor=0 AND room.status NOT IN ('voided','cancelled','refunded'))
      AND EXISTS(SELECT 1 FROM match_participants p WHERE p.match_room_id=NEW.match_room_id AND p.user_id=NEW.recipient_user_id AND p.participant_status='joined')
      AND EXISTS(SELECT 1 FROM app_users u WHERE u.id=NEW.recipient_user_id AND u.status='active' AND u.moderation_status NOT IN ('restricted','suspended','banned'))
      AND NOT EXISTS(SELECT 1 FROM room_moderation_holds h WHERE h.match_room_id=NEW.match_room_id AND h.status='active')
    INTO eligible FROM surge_participation_qualifications q JOIN surge_offers so ON so.id=q.surge_offer_id
    JOIN match_result_claims rc ON rc.id=q.result_claim_id WHERE q.id=NEW.qualification_id;
    IF eligible IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Qualified accepted paid participation with result proof is required' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS e5d_entitlement_guard ON surge_reward_entitlements;
CREATE TRIGGER e5d_entitlement_guard BEFORE INSERT OR UPDATE OR DELETE ON surge_reward_entitlements FOR EACH ROW EXECUTE FUNCTION e5d_entitlement_guard();

CREATE OR REPLACE FUNCTION e5d_qualification_authorization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE surge_reward_entitlements SET authorization_status=CASE WHEN NEW.status='qualified' THEN 'eligible' ELSE NEW.status END,updated_at=NOW()
  WHERE qualification_id=NEW.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS e5d_qualification_authorization ON surge_participation_qualifications;
CREATE TRIGGER e5d_qualification_authorization AFTER UPDATE OF status ON surge_participation_qualifications FOR EACH ROW EXECUTE FUNCTION e5d_qualification_authorization();

-- The same authorization boundary also covers moderation and direct qualification decisions.
CREATE OR REPLACE FUNCTION e5d_lock_qualification_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='revoked' AND NEW.status<>'revoked' THEN RAISE EXCEPTION 'Revoked participation cannot be resurrected' USING ERRCODE='23514'; END IF;
  IF OLD.status='qualified' AND NEW.status='pending' THEN RAISE EXCEPTION 'Qualified participation cannot rewind' USING ERRCODE='23514'; END IF;
  IF OLD.status='blocked' AND NEW.status='qualified' AND NEW.qualification_source<>'adjudication' THEN RAISE EXCEPTION 'Blocked participation requires explicit adjudication' USING ERRCODE='23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('surge-economic:'||NEW.id::text,0));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS e5d_lock_qualification_decision ON surge_participation_qualifications;
CREATE TRIGGER e5d_lock_qualification_decision BEFORE UPDATE OF status ON surge_participation_qualifications FOR EACH ROW EXECUTE FUNCTION e5d_lock_qualification_decision();

CREATE OR REPLACE FUNCTION e5d_lock_room_hold() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE qid UUID;
BEGIN
  FOR qid IN SELECT id FROM surge_participation_qualifications WHERE match_room_id=NEW.match_room_id ORDER BY id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('surge-economic:'||qid::text,0));
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS e5d_lock_room_hold ON room_moderation_holds;
CREATE TRIGGER e5d_lock_room_hold BEFORE INSERT OR UPDATE ON room_moderation_holds FOR EACH ROW EXECUTE FUNCTION e5d_lock_room_hold();

CREATE OR REPLACE FUNCTION e5d_lock_account_hold() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE qid UUID;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.moderation_status IS DISTINCT FROM OLD.moderation_status THEN
    FOR qid IN SELECT id FROM surge_participation_qualifications WHERE recipient_user_id=NEW.id ORDER BY id LOOP
      PERFORM pg_advisory_xact_lock(hashtextextended('surge-economic:'||qid::text,0));
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS e5d_lock_account_hold ON app_users;
CREATE TRIGGER e5d_lock_account_hold BEFORE UPDATE OF status,moderation_status ON app_users FOR EACH ROW EXECUTE FUNCTION e5d_lock_account_hold();
