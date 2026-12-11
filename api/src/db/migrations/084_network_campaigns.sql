CREATE TABLE network_campaigns (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id TEXT NOT NULL REFERENCES app_users(id),
 name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 120),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','active','paused','exhausted','ended','cancelled')),
 game_id UUID NOT NULL REFERENCES games(id), platform TEXT NOT NULL, region TEXT NOT NULL, skill_level TEXT NOT NULL,
 starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL CHECK(ends_at>starts_at),
 budget_microusd BIGINT NOT NULL CHECK(budget_microusd>0),
 max_incentive_microusd BIGINT NOT NULL CHECK(max_incentive_microusd IN (0,500000,1000000,2000000)),
 concurrency_limit INTEGER NOT NULL CHECK(concurrency_limit BETWEEN 1 AND 100),
 policy_version TEXT NOT NULL DEFAULT 'conservative-v1' CHECK(policy_version='conservative-v1'),
 fee_bootstrap_reserve_lamports BIGINT NOT NULL DEFAULT 900880 CHECK(fee_bootstrap_reserve_lamports>=10000),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE network_shortages (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id UUID NOT NULL REFERENCES network_campaigns(id),
 demand_id UUID NOT NULL UNIQUE REFERENCES surge_demands(id),
 kind TEXT NOT NULL DEFAULT 'match' CHECK(kind IN ('match','event')),
 constraints_snapshot JSONB NOT NULL, detected_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 next_dispatch_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE network_market_observations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), coin_id TEXT NOT NULL CHECK(coin_id='solana'),
 price_usd NUMERIC(24,10) NOT NULL CHECK(price_usd>0), market_timestamp TIMESTAMPTZ NOT NULL,
 observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), source TEXT NOT NULL CHECK(source='coingecko_simple_price'),
 response_sha256 TEXT NOT NULL, endpoint TEXT NOT NULL,
 CHECK(market_timestamp<=observed_at AND market_timestamp>observed_at-INTERVAL '15 minutes')
);
CREATE TABLE network_treasury_observations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), address TEXT NOT NULL,
 chain TEXT NOT NULL CHECK(chain='solana:devnet'), genesis_hash TEXT NOT NULL CHECK(genesis_hash='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG'),
 balance_lamports BIGINT NOT NULL CHECK(balance_lamports>=0), slot BIGINT NOT NULL CHECK(slot>=0),
 observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE network_dispatch_rounds (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), shortage_id UUID NOT NULL REFERENCES network_shortages(id),
 round_number INTEGER NOT NULL CHECK(round_number>0), request_key TEXT NOT NULL UNIQUE,
 incentive_microusd BIGINT NOT NULL CHECK(incentive_microusd IN (0,500000,1000000,2000000)),
 decision JSONB NOT NULL, market_observation_id UUID REFERENCES network_market_observations(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), expires_at TIMESTAMPTZ NOT NULL CHECK(expires_at>created_at),
 UNIQUE(shortage_id,round_number)
);
ALTER TABLE surge_offers ADD COLUMN network_round_id UUID REFERENCES network_dispatch_rounds(id);
ALTER TABLE surge_offers DROP CONSTRAINT surge_offers_demand_id_recipient_user_id_key;
CREATE UNIQUE INDEX surge_legacy_offer_recipient ON surge_offers(demand_id,recipient_user_id) WHERE network_round_id IS NULL;
CREATE UNIQUE INDEX network_round_recipient ON surge_offers(network_round_id,recipient_user_id) WHERE network_round_id IS NOT NULL;
CREATE TABLE network_reservations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), round_id UUID NOT NULL UNIQUE REFERENCES network_dispatch_rounds(id),
 campaign_id UUID NOT NULL REFERENCES network_campaigns(id),
 state TEXT NOT NULL CHECK(state IN ('offered','accepted','qualified','quoted','pending','paid','released','completed_free')),
 reference_microusd BIGINT NOT NULL CHECK(reference_microusd>=0),
 fee_reserve_lamports BIGINT NOT NULL CHECK(fee_reserve_lamports>=0),
 winner_offer_id UUID UNIQUE REFERENCES surge_offers(id), entitlement_id UUID UNIQUE REFERENCES surge_reward_entitlements(id),
 locked_lamports BIGINT CHECK(locked_lamports>0), updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX network_reservations_campaign ON network_reservations(campaign_id,state);
CREATE TABLE network_worker_runs (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), worker_id TEXT NOT NULL, started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 finished_at TIMESTAMPTZ, processed INTEGER NOT NULL DEFAULT 0, errors JSONB NOT NULL DEFAULT '[]'
);
CREATE TRIGGER network_round_immutable BEFORE UPDATE OR DELETE ON network_dispatch_rounds FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_market_immutable BEFORE UPDATE OR DELETE ON network_market_observations FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_treasury_immutable BEFORE UPDATE OR DELETE ON network_treasury_observations FOR EACH ROW EXECUTE FUNCTION network_append_only();

CREATE FUNCTION network_offer_economics() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c UUID; s TEXT;
BEGIN
 IF NEW.network_round_id IS NULL THEN
   IF TG_OP='INSERT' AND EXISTS(SELECT 1 FROM network_shortages WHERE demand_id=NEW.demand_id) THEN RAISE EXCEPTION 'Campaign owns dispatch for this shortage' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND (OLD.network_round_id IS DISTINCT FROM NEW.network_round_id OR OLD.demand_id<>NEW.demand_id OR OLD.recipient_user_id<>NEW.recipient_user_id
 OR OLD.incentive_reference_usd IS DISTINCT FROM NEW.incentive_reference_usd OR OLD.incentive_tier<>NEW.incentive_tier OR OLD.expires_at<>NEW.expires_at) THEN
 RAISE EXCEPTION 'Network offer obligations are immutable' USING ERRCODE='23514'; END IF;
 IF NEW.status='accepted' AND (TG_OP='INSERT' OR OLD.status<>'accepted') THEN
 SELECT campaign_id,state INTO c,s FROM network_reservations WHERE round_id=NEW.network_round_id;
 PERFORM 1 FROM network_campaigns WHERE id=c FOR UPDATE;
 IF s<>'offered' OR NOT EXISTS(SELECT 1 FROM network_dispatch_rounds r WHERE r.id=NEW.network_round_id AND r.expires_at>clock_timestamp()) THEN
 RAISE EXCEPTION 'Network reservation is no longer offered' USING ERRCODE='23514'; END IF;
 UPDATE network_reservations SET state='accepted',winner_offer_id=NEW.id,updated_at=clock_timestamp() WHERE round_id=NEW.network_round_id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_offer_economic_guard BEFORE INSERT OR UPDATE ON surge_offers FOR EACH ROW EXECUTE FUNCTION network_offer_economics();

CREATE FUNCTION network_reservation_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO network_lifecycle_audit(event,entity_type,entity_id,previous_state,next_state,details)
 VALUES('reservation.transition','reservation',NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.state ELSE NULL END,NEW.state,
 jsonb_build_object('round_id',NEW.round_id,'campaign_id',NEW.campaign_id,'reference_microusd',NEW.reference_microusd,'locked_lamports',NEW.locked_lamports));
 RETURN NEW;
END $$;
CREATE TRIGGER network_reservation_history AFTER INSERT OR UPDATE ON network_reservations FOR EACH ROW EXECUTE FUNCTION network_reservation_audit();
CREATE FUNCTION network_entitlement_liability() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r network_reservations; next_state TEXT;
BEGIN
 SELECT nr.* INTO r FROM network_reservations nr WHERE nr.winner_offer_id=NEW.surge_offer_id;
 IF r.id IS NULL THEN RETURN NEW; END IF;
 PERFORM 1 FROM network_campaigns WHERE id=r.campaign_id FOR UPDATE;
 IF NEW.reference_reward_usd*1000000<>r.reference_microusd THEN RAISE EXCEPTION 'Entitlement differs from reserved obligation' USING ERRCODE='23514'; END IF;
 next_state:=CASE NEW.status WHEN 'pending_quote' THEN 'qualified' WHEN 'payout_pending' THEN 'pending' WHEN 'cancelled' THEN 'released' ELSE NEW.status END;
 UPDATE network_reservations SET state=next_state,entitlement_id=NEW.id,locked_lamports=NEW.reward_lamports,updated_at=clock_timestamp() WHERE id=r.id;
 RETURN NEW;
END $$;
CREATE TRIGGER network_entitlement_liability_sync AFTER INSERT OR UPDATE ON surge_reward_entitlements FOR EACH ROW EXECUTE FUNCTION network_entitlement_liability();

CREATE VIEW network_campaign_liabilities AS
SELECT c.id,c.budget_microusd,
 c.budget_microusd-COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state NOT IN ('released','completed_free')),0)::bigint available_microusd,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='offered'),0)::bigint reserved_offer_microusd,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='accepted'),0)::bigint contingent_microusd,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='qualified'),0)::bigint qualified_unquoted_microusd,
 COALESCE(SUM(r.locked_lamports) FILTER(WHERE r.state='quoted'),0)::bigint quoted_lamports,
 COALESCE(SUM(r.locked_lamports) FILTER(WHERE r.state='pending'),0)::bigint pending_lamports,
 COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state='paid'),0)::bigint paid_microusd,
 COALESCE(SUM(r.locked_lamports) FILTER(WHERE r.state='paid'),0)::bigint paid_lamports,
 COALESCE(SUM(r.fee_reserve_lamports) FILTER(WHERE r.state NOT IN ('paid','released','completed_free')),0)::bigint fee_bootstrap_reserve_lamports,
 COUNT(r.id) FILTER(WHERE r.state NOT IN ('paid','released','completed_free'))::int concurrent_obligations
FROM network_campaigns c LEFT JOIN network_reservations r ON r.campaign_id=c.id GROUP BY c.id;

CREATE FUNCTION network_reservation_budget_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c network_campaigns; used BIGINT;
BEGIN
 SELECT * INTO c FROM network_campaigns WHERE id=NEW.campaign_id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM network_dispatch_rounds r JOIN network_shortages s ON s.id=r.shortage_id WHERE r.id=NEW.round_id AND s.campaign_id=c.id AND r.incentive_microusd=NEW.reference_microusd) THEN
 RAISE EXCEPTION 'Reservation lineage is inconsistent' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (OLD.campaign_id<>NEW.campaign_id OR OLD.round_id<>NEW.round_id OR OLD.reference_microusd<>NEW.reference_microusd) THEN
 RAISE EXCEPTION 'Reservation obligation is immutable' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(reference_microusd),0) INTO used FROM network_reservations WHERE campaign_id=c.id AND id<>NEW.id AND state NOT IN ('released','completed_free');
 IF NEW.state NOT IN ('released','completed_free') AND used+NEW.reference_microusd>c.budget_microusd THEN
 RAISE EXCEPTION 'Campaign budget overcommit' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_reservation_budget BEFORE INSERT OR UPDATE ON network_reservations FOR EACH ROW EXECUTE FUNCTION network_reservation_budget_guard();

CREATE FUNCTION network_free_qualification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r network_reservations;
BEGIN
 SELECT * INTO r FROM network_reservations WHERE winner_offer_id=NEW.surge_offer_id AND reference_microusd=0;
 IF r.id IS NOT NULL AND NEW.status='qualified' THEN
   UPDATE network_reservations SET state='completed_free',updated_at=clock_timestamp() WHERE id=r.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_free_qualification_sync AFTER INSERT OR UPDATE ON surge_participation_qualifications FOR EACH ROW EXECUTE FUNCTION network_free_qualification();
