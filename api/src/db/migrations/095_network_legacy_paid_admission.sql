-- Existing accepted obligations and their settlement/recovery remain valid.
-- Newly published paid offers must originate in a reserved campaign round.
CREATE FUNCTION network_legacy_paid_admission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.network_round_id IS NULL AND COALESCE(NEW.incentive_reference_usd,0)>0 THEN
  IF (TG_OP='INSERT' AND NEW.status IN ('created','delivered','viewed')) THEN
   RAISE EXCEPTION 'Paid publication requires a reserved campaign round' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND COALESCE(NEW.incentive_reference_usd,0)>COALESCE(OLD.incentive_reference_usd,0) THEN
   RAISE EXCEPTION 'Unreserved offer liability cannot increase' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_legacy_paid_admission_guard BEFORE INSERT OR UPDATE ON surge_offers
 FOR EACH ROW EXECUTE FUNCTION network_legacy_paid_admission();
