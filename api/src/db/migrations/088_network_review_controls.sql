CREATE TABLE network_trust_reviews (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), finding_id UUID NOT NULL REFERENCES network_trust_findings(id),
 actor_user_id TEXT NOT NULL REFERENCES app_users(id), decision TEXT NOT NULL CHECK(decision IN ('allow','deny')),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 2000), request_key TEXT NOT NULL UNIQUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER network_trust_review_immutable BEFORE UPDATE OR DELETE ON network_trust_reviews FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE FUNCTION network_verified_image_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM network_shortages WHERE demand_id=NEW.surge_demand_id) AND
  (TG_OP='INSERT' OR (OLD.status='pending_quote' AND NEW.status='quoted') OR (OLD.status='quoted' AND NEW.status='payout_pending')) AND NOT EXISTS(
   SELECT 1 FROM surge_participation_qualifications q JOIN match_evidence_items e ON e.result_claim_id=q.result_claim_id
   JOIN match_result_claims c ON c.id=q.result_claim_id JOIN network_uploaded_proofs p ON p.uri=e.uri
   WHERE q.id=NEW.qualification_id AND e.evidence_type='screenshot' AND p.context_type='match_room' AND p.context_id=NEW.match_room_id::text AND p.uploaded_by_user_id=c.claimant_user_id
  ) THEN RAISE EXCEPTION 'A server-verified owned image upload is required for network economics' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_verified_image BEFORE INSERT OR UPDATE ON surge_reward_entitlements FOR EACH ROW EXECUTE FUNCTION network_verified_image_guard();
CREATE FUNCTION network_reservation_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c network_campaigns; obligations INTEGER;
BEGIN
 SELECT * INTO c FROM network_campaigns WHERE id=NEW.campaign_id FOR UPDATE;
 SELECT COUNT(*) INTO obligations FROM network_reservations WHERE campaign_id=c.id AND state NOT IN ('paid','released','completed_free');
 IF NEW.state<>'offered' OR c.status<>'active' OR NEW.reference_microusd>c.max_incentive_microusd OR obligations>=c.concurrency_limit
 THEN RAISE EXCEPTION 'New obligation violates campaign authority, maximum or concurrency' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_reservation_new BEFORE INSERT ON network_reservations FOR EACH ROW EXECUTE FUNCTION network_reservation_insert_guard();
