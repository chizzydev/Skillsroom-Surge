-- Add provenance for timestamped CoinGecko SOL/USD snapshots without rewriting older quotes.
CREATE OR REPLACE FUNCTION e5d_quote_observation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE field TEXT;
BEGIN
  IF OLD.quote_price_usd IS NOT NULL THEN
    FOREACH field IN ARRAY ARRAY['coingecko_market_timestamp','coingecko_timestamp_kind','coingecko_coin_id'] LOOP
      IF NEW.metadata->field IS DISTINCT FROM OLD.metadata->field THEN RAISE EXCEPTION 'Quote observation is immutable' USING ERRCODE='23514'; END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS e5d_quote_observation_guard ON surge_reward_entitlements;
CREATE TRIGGER e5d_quote_observation_guard BEFORE UPDATE ON surge_reward_entitlements FOR EACH ROW EXECUTE FUNCTION e5d_quote_observation_guard();
