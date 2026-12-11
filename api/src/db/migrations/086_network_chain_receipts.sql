CREATE TABLE network_chain_receipts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), entitlement_id UUID NOT NULL REFERENCES surge_reward_entitlements(id),
 transaction_signature TEXT NOT NULL, chain TEXT NOT NULL CHECK(chain='solana:devnet'),
 slot BIGINT NOT NULL, commitment TEXT NOT NULL CHECK(commitment IN ('confirmed','finalized')),
 reward_lamports BIGINT NOT NULL CHECK(reward_lamports>0), bootstrap_lamports BIGINT NOT NULL CHECK(bootstrap_lamports>=0),
 fee_lamports BIGINT NOT NULL CHECK(fee_lamports>=0), payer TEXT NOT NULL, recipient TEXT NOT NULL,
 observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), UNIQUE(transaction_signature,commitment)
);
CREATE TRIGGER network_chain_receipt_immutable BEFORE UPDATE OR DELETE ON network_chain_receipts FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE FUNCTION network_quote_provenance_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.quote_price_usd IS NOT NULL AND NEW.metadata->'network_market_observation_id' IS DISTINCT FROM OLD.metadata->'network_market_observation_id'
 THEN RAISE EXCEPTION 'Market observation reference is immutable after quote lock' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_quote_provenance BEFORE UPDATE ON surge_reward_entitlements FOR EACH ROW EXECUTE FUNCTION network_quote_provenance_guard();
