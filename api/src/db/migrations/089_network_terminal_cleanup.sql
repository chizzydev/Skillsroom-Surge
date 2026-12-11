CREATE FUNCTION network_release_terminal_room() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE room_id UUID;
BEGIN
 IF TG_TABLE_NAME='match_rooms' THEN
  IF NEW.status NOT IN ('voided','cancelled','refunded') THEN RETURN NEW; END IF;
  room_id:=NEW.id;
 ELSE
  IF NEW.status NOT IN ('cancelled','expired') THEN RETURN NEW; END IF;
  room_id:=NEW.match_room_id;
 END IF;
 UPDATE surge_offers SET status='superseded',updated_at=clock_timestamp()
  WHERE demand_id IN (SELECT d.id FROM surge_demands d JOIN network_shortages s ON s.demand_id=d.id WHERE d.match_room_id=room_id)
  AND status IN ('created','delivered','viewed');
 -- Pending signatures stay reserved until reconciliation; paid facts are never released.
 UPDATE network_reservations SET state='released',updated_at=clock_timestamp()
  WHERE round_id IN (SELECT r.id FROM network_dispatch_rounds r JOIN network_shortages s ON s.id=r.shortage_id JOIN surge_demands d ON d.id=s.demand_id WHERE d.match_room_id=room_id)
  AND state IN ('offered','accepted','qualified','quoted','completed_free');
 UPDATE surge_demands SET status='cancelled',updated_at=clock_timestamp() WHERE match_room_id=room_id AND status='open'
  AND EXISTS(SELECT 1 FROM network_shortages s WHERE s.demand_id=surge_demands.id);
 RETURN NEW;
END $$;
CREATE TRIGGER network_terminal_room AFTER UPDATE OF status ON match_rooms FOR EACH ROW EXECUTE FUNCTION network_release_terminal_room();
CREATE TRIGGER network_terminal_challenge AFTER UPDATE OF status ON match_challenges FOR EACH ROW EXECUTE FUNCTION network_release_terminal_room();
