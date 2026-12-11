CREATE OR REPLACE FUNCTION network_reservation_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND ROW(NEW.state,NEW.winner_offer_id,NEW.entitlement_id,NEW.locked_lamports,NEW.fee_reserve_lamports)
 IS NOT DISTINCT FROM ROW(OLD.state,OLD.winner_offer_id,OLD.entitlement_id,OLD.locked_lamports,OLD.fee_reserve_lamports) THEN RETURN NEW; END IF;
 INSERT INTO network_lifecycle_audit(event,entity_type,entity_id,previous_state,next_state,details)
 VALUES('reservation.transition','reservation',NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.state ELSE NULL END,NEW.state,
 jsonb_build_object('round_id',NEW.round_id,'campaign_id',NEW.campaign_id,'reference_microusd',NEW.reference_microusd,'locked_lamports',NEW.locked_lamports));
 RETURN NEW;
END $$;
