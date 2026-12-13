-- Campaign-governed autonomous settlement. Default-off, no signer or payment is
-- provisioned by migration. Historical entitlements/reservations are untouched.
CREATE TABLE network_settlement_runtime_identity (
 singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
 resource_id UUID NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO network_settlement_runtime_identity(singleton) VALUES(TRUE);
CREATE TABLE network_settlement_controls (
 singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton),
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 revision BIGINT NOT NULL DEFAULT 1,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO network_settlement_controls(singleton) VALUES(TRUE);
CREATE TABLE network_settlement_treasuries (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 resource_id UUID NOT NULL UNIQUE,
 address TEXT NOT NULL UNIQUE,
 chain TEXT NOT NULL DEFAULT 'solana:devnet' CHECK(chain='solana:devnet'),
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 allowance_lamports BIGINT NOT NULL CHECK(allowance_lamports BETWEEN 1 AND 200000000),
 max_settlements INTEGER NOT NULL CHECK(max_settlements BETWEEN 1 AND 20),
 max_funding_lamports BIGINT NOT NULL CHECK(max_funding_lamports BETWEEN 1 AND 250000000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE network_campaign_settlement_policies (
 campaign_id UUID PRIMARY KEY REFERENCES network_campaigns(id),
 treasury_id UUID NOT NULL REFERENCES network_settlement_treasuries(id),
 enabled BOOLEAN NOT NULL DEFAULT FALSE,
 max_reference_microusd BIGINT NOT NULL CHECK(max_reference_microusd BETWEEN 1 AND 500000),
 max_reward_lamports BIGINT NOT NULL CHECK(max_reward_lamports BETWEEN 1 AND 20000000),
 allowance_lamports BIGINT NOT NULL CHECK(allowance_lamports BETWEEN 1 AND 200000000),
 max_settlements INTEGER NOT NULL CHECK(max_settlements BETWEEN 1 AND 20),
 max_per_user INTEGER NOT NULL DEFAULT 1 CHECK(max_per_user=1),
 max_per_wallet INTEGER NOT NULL DEFAULT 1 CHECK(max_per_wallet=1),
 ancillary_reserve_lamports BIGINT NOT NULL DEFAULT 1000000 CHECK(ancillary_reserve_lamports BETWEEN 10000 AND 1000000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE network_settlement_jobs (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 entitlement_id UUID NOT NULL UNIQUE REFERENCES surge_reward_entitlements(id),
 campaign_id UUID NOT NULL REFERENCES network_campaign_settlement_policies(campaign_id),
 user_id TEXT NOT NULL REFERENCES app_users(id),
 session_id UUID REFERENCES auth_sessions(id),
 wallet_address TEXT,
 state TEXT NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','queued','processing','pending','held','paid')),
 reason TEXT,
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts>=0),
 lease_token UUID,
 lease_kind TEXT CHECK(lease_kind IN ('prepare','settle')),
 lease_expires_at TIMESTAMPTZ,
 next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX network_settlement_due ON network_settlement_jobs(next_attempt_at) WHERE state<>'paid';
CREATE TABLE network_settlement_allocations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 entitlement_id UUID NOT NULL REFERENCES network_settlement_jobs(entitlement_id),
 treasury_id UUID NOT NULL REFERENCES network_settlement_treasuries(id),
 campaign_id UUID NOT NULL REFERENCES network_campaign_settlement_policies(campaign_id),
 user_id TEXT NOT NULL REFERENCES app_users(id),
 wallet_address TEXT NOT NULL,
 max_debit_lamports BIGINT NOT NULL CHECK(max_debit_lamports>0),
 state TEXT NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','spent','released')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
-- Independently enforced, including uncertain/in-flight payments. A different
-- wallet does not bypass the user limit; a different user does not bypass wallet.
CREATE UNIQUE INDEX network_settlement_user_once ON network_settlement_allocations(treasury_id,user_id) WHERE state<>'released';
CREATE UNIQUE INDEX network_settlement_wallet_once ON network_settlement_allocations(treasury_id,wallet_address) WHERE state<>'released';
CREATE UNIQUE INDEX network_settlement_entitlement_once ON network_settlement_allocations(entitlement_id) WHERE state<>'released';

CREATE FUNCTION network_settlement_policy_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (to_jsonb(NEW)-'enabled') IS DISTINCT FROM (to_jsonb(OLD)-'enabled') THEN
  RAISE EXCEPTION 'Settlement economic envelope is immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_settlement_treasury_immutable BEFORE UPDATE ON network_settlement_treasuries FOR EACH ROW EXECUTE FUNCTION network_settlement_policy_immutable();
CREATE TRIGGER network_settlement_campaign_policy_immutable BEFORE UPDATE ON network_campaign_settlement_policies FOR EACH ROW EXECUTE FUNCTION network_settlement_policy_immutable();

CREATE FUNCTION network_settlement_allocation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p network_campaign_settlement_policies; t network_settlement_treasuries;
 e surge_reward_entitlements; r network_reservations; total BIGINT; n INTEGER;
BEGIN
 SELECT * INTO e FROM surge_reward_entitlements WHERE id=NEW.entitlement_id;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'state'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'state'-'updated_at') THEN
   RAISE EXCEPTION 'Settlement allocation identity is immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.state='spent' AND NEW.state<>'spent' OR OLD.state='released' AND NEW.state<>'released' THEN
   RAISE EXCEPTION 'Terminal settlement allocation cannot rewind' USING ERRCODE='23514';
  END IF;
  IF NEW.state='released' AND (e.transaction_signature IS NOT NULL OR e.status IN ('payout_pending','paid')) THEN
   RAISE EXCEPTION 'Ambiguous signed payment retains its allowance' USING ERRCODE='23514';
  END IF;
  IF NEW.state='spent' AND (e.status<>'paid' OR e.transaction_signature IS NULL) THEN
   RAISE EXCEPTION 'No confirmed economic payment' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.state<>'reserved' THEN RAISE EXCEPTION 'Allocation must begin reserved' USING ERRCODE='23514'; END IF;
 SELECT * INTO p FROM network_campaign_settlement_policies WHERE campaign_id=NEW.campaign_id;
 SELECT * INTO t FROM network_settlement_treasuries WHERE id=p.treasury_id FOR UPDATE;
 SELECT * INTO r FROM network_reservations WHERE entitlement_id=e.id;
 IF NOT COALESCE((SELECT enabled FROM network_settlement_controls WHERE singleton),FALSE)
 OR NOT COALESCE(p.enabled,FALSE) OR NOT COALESCE(t.enabled,FALSE)
 OR NOT EXISTS(SELECT 1 FROM network_campaigns WHERE id=p.campaign_id AND status IN ('active','exhausted','ended')) THEN
  RAISE EXCEPTION 'Settlement policy is paused' USING ERRCODE='23514';
 END IF;
 IF e.id IS NULL OR r.id IS NULL OR r.campaign_id<>p.campaign_id OR r.state<>'quoted'
 OR r.reference_microusd<>e.reference_reward_usd*1000000 OR r.locked_lamports<>e.reward_lamports
 OR e.status<>'quoted' OR e.authorization_status<>'eligible'
 OR e.recipient_user_id<>NEW.user_id OR t.id<>NEW.treasury_id
 OR NOT EXISTS(SELECT 1 FROM network_settlement_jobs j WHERE j.entitlement_id=e.id AND j.campaign_id=p.campaign_id AND j.user_id=NEW.user_id AND j.wallet_address=NEW.wallet_address)
 OR NOT EXISTS(SELECT 1 FROM surge_participation_qualifications q JOIN match_result_claims c ON c.id=q.result_claim_id
   JOIN match_evidence_items m ON m.result_claim_id=c.id AND m.evidence_type='screenshot'
   JOIN network_uploaded_proofs proof ON proof.uri=m.uri AND proof.context_type='match_room' AND proof.context_id=e.match_room_id::text AND proof.uploaded_by_user_id=e.recipient_user_id
   WHERE q.id=e.qualification_id AND q.status='qualified' AND c.status IN ('opponent_agreed','admin_approved') AND proof.sha256~'^[a-f0-9]{64}$')
 OR NOT EXISTS(SELECT 1 FROM network_settlement_jobs j
   JOIN network_wallet_authorizations a ON a.session_id=j.session_id AND a.user_id=NEW.user_id
   JOIN network_wallet_identities i ON i.id=a.identity_id AND i.user_id=NEW.user_id AND i.wallet_address=NEW.wallet_address
   JOIN auth_sessions s ON s.id=a.session_id AND s.user_id=NEW.user_id
   JOIN app_users u ON u.id=NEW.user_id AND u.email_verified AND u.status='active'
   WHERE j.entitlement_id=e.id AND a.chain='solana:devnet' AND a.revoked_at IS NULL AND i.revoked_at IS NULL
     AND s.revoked_at IS NULL AND a.expires_at>clock_timestamp() AND s.expires_at>clock_timestamp())
 OR e.reference_reward_usd*1000000>p.max_reference_microusd
 OR e.reward_lamports>p.max_reward_lamports
 OR NEW.max_debit_lamports<>e.reward_lamports+p.ancillary_reserve_lamports THEN
  RAISE EXCEPTION 'Settlement allocation is not backed by its reserved obligation' USING ERRCODE='23514';
 END IF;
 SELECT COALESCE(SUM(max_debit_lamports),0),COUNT(*) INTO total,n FROM network_settlement_allocations WHERE treasury_id=t.id AND state<>'released';
 IF total+NEW.max_debit_lamports>t.allowance_lamports OR n>=t.max_settlements THEN
  RAISE EXCEPTION 'Settlement treasury allowance exhausted' USING ERRCODE='P2001';
 END IF;
 SELECT COALESCE(SUM(max_debit_lamports),0),COUNT(*) INTO total,n FROM network_settlement_allocations WHERE campaign_id=p.campaign_id AND state<>'released';
 IF total+NEW.max_debit_lamports>p.allowance_lamports OR n>=p.max_settlements THEN
  RAISE EXCEPTION 'Settlement campaign allowance exhausted' USING ERRCODE='P2001';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_settlement_allocation_before_write BEFORE INSERT OR UPDATE ON network_settlement_allocations FOR EACH ROW EXECUTE FUNCTION network_settlement_allocation_guard();
CREATE FUNCTION network_settlement_allocation_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO network_lifecycle_audit(event,entity_type,entity_id,previous_state,next_state,details)
 VALUES('settlement.allowance','settlement',NEW.entitlement_id,CASE WHEN TG_OP='UPDATE' THEN OLD.state ELSE NULL END,NEW.state,
 jsonb_build_object('treasury_id',NEW.treasury_id,'campaign_id',NEW.campaign_id,'user_id',NEW.user_id,'wallet_address',NEW.wallet_address,'max_debit_lamports',NEW.max_debit_lamports));
 RETURN NEW;
END $$;
CREATE TRIGGER network_settlement_allocation_history AFTER INSERT OR UPDATE ON network_settlement_allocations FOR EACH ROW EXECUTE FUNCTION network_settlement_allocation_audit();

CREATE FUNCTION network_settlement_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE e surge_reward_entitlements;
BEGIN
 SELECT * INTO e FROM surge_reward_entitlements WHERE id=NEW.entitlement_id;
 IF e.id IS NULL OR e.recipient_user_id<>NEW.user_id OR NOT EXISTS(
  SELECT 1 FROM network_reservations r WHERE r.winner_offer_id=e.surge_offer_id AND r.campaign_id=NEW.campaign_id
 ) THEN RAISE EXCEPTION 'Settlement job must belong to its reserved entitlement' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.entitlement_id<>OLD.entitlement_id OR NEW.campaign_id<>OLD.campaign_id OR NEW.user_id<>OLD.user_id
 OR (OLD.state='paid' AND NEW.state<>'paid')) THEN
  RAISE EXCEPTION 'Settlement job identity cannot rewind' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND NEW.wallet_address IS DISTINCT FROM OLD.wallet_address AND
  (e.wallet_address IS NOT NULL OR EXISTS(SELECT 1 FROM network_settlement_allocations a WHERE a.entitlement_id=e.id AND a.state<>'released')) THEN
  RAISE EXCEPTION 'Reserved settlement destination is immutable' USING ERRCODE='23514';
 END IF;
 IF NEW.state='paid' AND (e.status<>'paid' OR e.transaction_signature IS NULL) THEN
  RAISE EXCEPTION 'No confirmed settlement exists' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_settlement_job_before_write BEFORE INSERT OR UPDATE ON network_settlement_jobs FOR EACH ROW EXECUTE FUNCTION network_settlement_job_guard();
CREATE FUNCTION network_settlement_job_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.state<>OLD.state OR NEW.reason IS DISTINCT FROM OLD.reason THEN
  INSERT INTO network_lifecycle_audit(event,entity_type,entity_id,previous_state,next_state,details)
  VALUES('settlement.job','settlement',NEW.entitlement_id,CASE WHEN TG_OP='UPDATE' THEN OLD.state ELSE NULL END,NEW.state,
   jsonb_build_object('campaign_id',NEW.campaign_id,'reason',NEW.reason,'attempts',NEW.attempts));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_settlement_job_history AFTER INSERT OR UPDATE ON network_settlement_jobs FOR EACH ROW EXECUTE FUNCTION network_settlement_job_audit();

-- Deletion must never free spent/uncertain exposure or reset claim counters.
CREATE TRIGGER network_settlement_identity_immutable BEFORE UPDATE OR DELETE ON network_settlement_runtime_identity FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_settlement_control_no_delete BEFORE DELETE ON network_settlement_controls FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_settlement_treasury_no_delete BEFORE DELETE ON network_settlement_treasuries FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_settlement_policy_no_delete BEFORE DELETE ON network_campaign_settlement_policies FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_settlement_job_no_delete BEFORE DELETE ON network_settlement_jobs FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_settlement_allocation_no_delete BEFORE DELETE ON network_settlement_allocations FOR EACH ROW EXECUTE FUNCTION network_append_only();

-- Session/logout and account eligibility changes share the same user fence as
-- wallet proof, reservation and broadcast. They cannot acknowledge revocation
-- while a previously authorized send is still inside that critical section.
CREATE FUNCTION network_auth_session_settlement_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.expires_at<OLD.expires_at THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('network-wallet-user:'||NEW.user_id,0));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_auth_session_payment_fence BEFORE UPDATE OF revoked_at,expires_at ON auth_sessions FOR EACH ROW EXECUTE FUNCTION network_auth_session_settlement_fence();
CREATE FUNCTION network_account_settlement_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status OR NEW.moderation_status IS DISTINCT FROM OLD.moderation_status OR NEW.email_verified IS DISTINCT FROM OLD.email_verified THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('network-wallet-user:'||NEW.id,0));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_account_payment_fence BEFORE UPDATE OF status,moderation_status,email_verified ON app_users FOR EACH ROW EXECUTE FUNCTION network_account_settlement_fence();
