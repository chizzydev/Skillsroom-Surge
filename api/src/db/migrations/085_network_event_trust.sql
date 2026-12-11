CREATE TABLE network_event_vacancies (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), tournament_match_id UUID NOT NULL REFERENCES tournament_matches(id),
 side_id UUID NOT NULL REFERENCES tournament_match_sides(id), original_entry_id UUID NOT NULL REFERENCES tournament_entries(id),
 original_user_id TEXT NOT NULL REFERENCES app_users(id), original_room_id UUID NOT NULL REFERENCES match_rooms(id),
 replacement_room_id UUID NOT NULL UNIQUE REFERENCES match_rooms(id), shortage_id UUID UNIQUE REFERENCES network_shortages(id),
 version INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','filled','original_returned','expired')),
 substitute_user_id TEXT REFERENCES app_users(id), rules_snapshot JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), expires_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX network_event_one_vacancy ON network_event_vacancies(tournament_match_id,side_id) WHERE status='open';
CREATE TABLE network_uploaded_proofs (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), uri TEXT NOT NULL UNIQUE, file_name TEXT NOT NULL UNIQUE,
 context_type TEXT NOT NULL, context_id TEXT NOT NULL, uploaded_by_user_id TEXT NOT NULL REFERENCES app_users(id),
 sha256 TEXT NOT NULL CHECK(sha256~'^[a-f0-9]{64}$'), mime_type TEXT NOT NULL, byte_size BIGINT NOT NULL CHECK(byte_size>0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX network_proof_hash ON network_uploaded_proofs(sha256);
CREATE TRIGGER network_uploaded_proof_immutable BEFORE UPDATE OR DELETE ON network_uploaded_proofs FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TABLE network_trust_findings (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), match_room_id UUID NOT NULL REFERENCES match_rooms(id),
 code TEXT NOT NULL, explanation TEXT NOT NULL, evidence JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(match_room_id,code)
);
CREATE TRIGGER network_trust_finding_immutable BEFORE UPDATE OR DELETE ON network_trust_findings FOR EACH ROW EXECUTE FUNCTION network_append_only();

CREATE FUNCTION network_campaign_update_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status<>'draft' AND ROW(NEW.owner_user_id,NEW.game_id,NEW.platform,NEW.region,NEW.skill_level,NEW.starts_at,NEW.ends_at,NEW.budget_microusd,NEW.max_incentive_microusd,NEW.policy_version,NEW.fee_bootstrap_reserve_lamports,NEW.concurrency_limit)
 IS DISTINCT FROM ROW(OLD.owner_user_id,OLD.game_id,OLD.platform,OLD.region,OLD.skill_level,OLD.starts_at,OLD.ends_at,OLD.budget_microusd,OLD.max_incentive_microusd,OLD.policy_version,OLD.fee_bootstrap_reserve_lamports,OLD.concurrency_limit)
 THEN RAISE EXCEPTION 'Active campaign commitments and policy cannot be rewritten' USING ERRCODE='23514'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  IF NOT((OLD.status='draft' AND NEW.status IN ('scheduled','cancelled')) OR
   (OLD.status='scheduled' AND NEW.status IN ('active','paused','ended','cancelled')) OR
   (OLD.status='active' AND NEW.status IN ('paused','exhausted','ended','cancelled')) OR
   (OLD.status='paused' AND NEW.status IN ('active','exhausted','ended','cancelled')) OR
   (OLD.status='exhausted' AND NEW.status IN ('ended','cancelled'))) THEN RAISE EXCEPTION 'Invalid campaign lifecycle' USING ERRCODE='23514'; END IF;
  IF NEW.status='active' AND NOT(NEW.starts_at<=clock_timestamp() AND NEW.ends_at>clock_timestamp()) THEN RAISE EXCEPTION 'Campaign schedule is not active' USING ERRCODE='23514'; END IF;
  INSERT INTO network_lifecycle_audit(event,entity_type,entity_id,previous_state,next_state) VALUES('campaign.state_changed','campaign',NEW.id,OLD.status,NEW.status);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_campaign_guard BEFORE UPDATE ON network_campaigns FOR EACH ROW EXECUTE FUNCTION network_campaign_update_guard();

CREATE FUNCTION network_campaign_exhaustion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='paid' AND (TG_OP='INSERT' OR OLD.state<>'paid') THEN
 UPDATE network_campaigns c SET status='exhausted',updated_at=clock_timestamp() WHERE c.id=NEW.campaign_id AND c.status IN ('active','paused')
 AND (SELECT COALESCE(SUM(reference_microusd),0) FROM network_reservations WHERE campaign_id=c.id AND state='paid')>=c.budget_microusd;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_campaign_budget_exhaustion AFTER INSERT OR UPDATE ON network_reservations FOR EACH ROW EXECUTE FUNCTION network_campaign_exhaustion();

-- Persistent lifecycle facts cover all E5D paths, including direct service and worker transitions.
CREATE FUNCTION network_match_lifecycle_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO network_lifecycle_audit(event,entity_type,entity_id,previous_state,next_state,details)
 VALUES(TG_TABLE_NAME||'.transition',TG_TABLE_NAME,NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.status::text ELSE NULL END,NEW.status::text,
 jsonb_build_object('match_room_id',NEW.match_room_id));
 RETURN NEW;
END $$;
CREATE TRIGGER network_claim_audit AFTER INSERT OR UPDATE OF status ON match_result_claims FOR EACH ROW EXECUTE FUNCTION network_match_lifecycle_audit();
CREATE TRIGGER network_qualification_audit AFTER INSERT OR UPDATE OF status ON surge_participation_qualifications FOR EACH ROW EXECUTE FUNCTION network_match_lifecycle_audit();
CREATE TRIGGER network_entitlement_audit AFTER INSERT OR UPDATE OF status ON surge_reward_entitlements FOR EACH ROW EXECUTE FUNCTION network_match_lifecycle_audit();
