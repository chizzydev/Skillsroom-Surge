-- New economic authorizations require image proof; historical payment facts stay intact.
CREATE OR REPLACE FUNCTION e5d_result_image_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' OR (OLD.status='pending_quote' AND NEW.status='quoted') OR (OLD.status='quoted' AND NEW.status='payout_pending') THEN
    IF NOT EXISTS(SELECT 1 FROM surge_participation_qualifications q JOIN match_evidence_items p ON p.result_claim_id=q.result_claim_id
      WHERE q.id=NEW.qualification_id AND p.evidence_type='screenshot' AND p.uri IS NOT NULL) THEN
      RAISE EXCEPTION 'An image is required before new economic authorization' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS e5d_result_image_guard ON surge_reward_entitlements;
CREATE TRIGGER e5d_result_image_guard BEFORE INSERT OR UPDATE ON surge_reward_entitlements FOR EACH ROW EXECUTE FUNCTION e5d_result_image_guard();
