CREATE OR REPLACE FUNCTION network_offer_economics() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c UUID; s TEXT; amount BIGINT; d UUID;
BEGIN
 IF NEW.network_round_id IS NULL THEN
  IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM network_shortages WHERE demand_id=NEW.demand_id) THEN RAISE EXCEPTION 'Campaign owns dispatch for this shortage' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 SELECT r.incentive_microusd,ns.demand_id INTO amount,d FROM network_dispatch_rounds r JOIN network_shortages ns ON ns.id=r.shortage_id WHERE r.id=NEW.network_round_id;
 IF NEW.demand_id<>d OR COALESCE(NEW.incentive_reference_usd*1000000,0)<>amount THEN RAISE EXCEPTION 'Offer differs from immutable round obligation' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (OLD.network_round_id IS DISTINCT FROM NEW.network_round_id OR OLD.demand_id<>NEW.demand_id OR OLD.recipient_user_id<>NEW.recipient_user_id
 OR OLD.incentive_reference_usd IS DISTINCT FROM NEW.incentive_reference_usd OR OLD.incentive_tier<>NEW.incentive_tier OR OLD.expires_at<>NEW.expires_at) THEN
 RAISE EXCEPTION 'Network offer obligations are immutable' USING ERRCODE='23514'; END IF;
 IF NEW.status='accepted' AND (TG_OP='INSERT' OR OLD.status<>'accepted') THEN
 SELECT campaign_id INTO c FROM network_reservations WHERE round_id=NEW.network_round_id;
 PERFORM 1 FROM network_campaigns WHERE id=c FOR UPDATE;
 SELECT state INTO s FROM network_reservations WHERE round_id=NEW.network_round_id FOR UPDATE;
 IF s<>'offered' OR NOT EXISTS(SELECT 1 FROM network_dispatch_rounds r WHERE r.id=NEW.network_round_id AND r.expires_at>clock_timestamp()) THEN
 RAISE EXCEPTION 'Network reservation is no longer offered' USING ERRCODE='23514'; END IF;
 UPDATE network_reservations SET state='accepted',winner_offer_id=NEW.id,updated_at=clock_timestamp() WHERE round_id=NEW.network_round_id;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION network_entitlement_liability() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r network_reservations; next_state TEXT;
BEGIN
 SELECT nr.* INTO r FROM network_reservations nr WHERE nr.winner_offer_id=NEW.surge_offer_id;
 IF r.id IS NULL THEN RETURN NEW; END IF;
 PERFORM 1 FROM network_campaigns WHERE id=r.campaign_id FOR UPDATE;
 IF NEW.reference_reward_usd*1000000<>r.reference_microusd THEN RAISE EXCEPTION 'Entitlement differs from reserved obligation' USING ERRCODE='23514'; END IF;
 next_state:=CASE WHEN NEW.authorization_status='revoked' AND NEW.status IN ('pending_quote','quoted') THEN 'released'
 ELSE CASE NEW.status WHEN 'pending_quote' THEN 'qualified' WHEN 'payout_pending' THEN 'pending' WHEN 'cancelled' THEN 'released' ELSE NEW.status END END;
 UPDATE network_reservations SET state=next_state,entitlement_id=NEW.id,locked_lamports=NEW.reward_lamports,updated_at=clock_timestamp() WHERE id=r.id;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION network_free_qualification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r network_reservations;
BEGIN
 SELECT * INTO r FROM network_reservations WHERE winner_offer_id=NEW.surge_offer_id;
 IF r.id IS NULL THEN RETURN NEW; END IF;
 IF NEW.status='revoked' AND r.entitlement_id IS NULL THEN
  UPDATE network_reservations SET state='released',updated_at=clock_timestamp() WHERE id=r.id AND state NOT IN ('paid','pending');
 ELSIF NEW.status='qualified' AND r.reference_microusd=0 THEN
  UPDATE network_reservations SET state='completed_free',updated_at=clock_timestamp() WHERE id=r.id;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION network_reservation_transition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state IS DISTINCT FROM OLD.state AND NOT(
 (OLD.state='offered' AND NEW.state IN ('accepted','released')) OR
 (OLD.state='accepted' AND NEW.state IN ('qualified','completed_free','released')) OR
 (OLD.state='qualified' AND NEW.state IN ('quoted','released')) OR
 (OLD.state='quoted' AND NEW.state IN ('pending','released')) OR
 (OLD.state='pending' AND NEW.state='paid') OR
 (OLD.state='completed_free' AND NEW.state='released')) THEN RAISE EXCEPTION 'Liability state cannot be fabricated or rewound' USING ERRCODE='23514'; END IF;
 IF OLD.winner_offer_id IS NOT NULL AND NEW.winner_offer_id IS DISTINCT FROM OLD.winner_offer_id THEN RAISE EXCEPTION 'Reservation winner is immutable' USING ERRCODE='23514'; END IF;
 IF OLD.entitlement_id IS NOT NULL AND NEW.entitlement_id IS DISTINCT FROM OLD.entitlement_id THEN RAISE EXCEPTION 'Reservation entitlement is immutable' USING ERRCODE='23514'; END IF;
 IF OLD.locked_lamports IS NOT NULL AND NEW.locked_lamports IS DISTINCT FROM OLD.locked_lamports THEN RAISE EXCEPTION 'Native liability is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_reservation_transition BEFORE UPDATE ON network_reservations FOR EACH ROW EXECUTE FUNCTION network_reservation_transition_guard();
