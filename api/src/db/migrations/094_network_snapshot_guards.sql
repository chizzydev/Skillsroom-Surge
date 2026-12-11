CREATE FUNCTION network_shortage_snapshot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.campaign_id,NEW.demand_id,NEW.kind,NEW.constraints_snapshot,NEW.detected_at)
 IS DISTINCT FROM ROW(OLD.campaign_id,OLD.demand_id,OLD.kind,OLD.constraints_snapshot,OLD.detected_at)
 AND EXISTS(SELECT 1 FROM network_dispatch_rounds WHERE shortage_id=OLD.id)
 THEN RAISE EXCEPTION 'Published shortage constraints and lineage are immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_shortage_snapshot BEFORE UPDATE ON network_shortages FOR EACH ROW EXECUTE FUNCTION network_shortage_snapshot_guard();
CREATE FUNCTION network_vacancy_snapshot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.tournament_match_id,NEW.side_id,NEW.original_entry_id,NEW.original_user_id,NEW.original_room_id,NEW.replacement_room_id,NEW.shortage_id,NEW.rules_snapshot,NEW.created_at,NEW.expires_at)
 IS DISTINCT FROM ROW(OLD.tournament_match_id,OLD.side_id,OLD.original_entry_id,OLD.original_user_id,OLD.original_room_id,OLD.replacement_room_id,OLD.shortage_id,OLD.rules_snapshot,OLD.created_at,OLD.expires_at)
 THEN RAISE EXCEPTION 'Event vacancy rules and slot identity are immutable' USING ERRCODE='23514'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  IF NEW.version<>OLD.version+1 OR NOT((OLD.status='open' AND NEW.status IN ('filled','original_returned','expired')) OR (OLD.status='expired' AND NEW.status='original_returned'))
  THEN RAISE EXCEPTION 'Invalid event vacancy version/transition' USING ERRCODE='23514'; END IF;
 ELSIF NEW.version<>OLD.version THEN RAISE EXCEPTION 'Slot version must identify a transition' USING ERRCODE='23514'; END IF;
 IF OLD.substitute_user_id IS NOT NULL AND NEW.substitute_user_id IS DISTINCT FROM OLD.substitute_user_id THEN RAISE EXCEPTION 'Slot winner is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_vacancy_snapshot BEFORE UPDATE ON network_event_vacancies FOR EACH ROW EXECUTE FUNCTION network_vacancy_snapshot_guard();
