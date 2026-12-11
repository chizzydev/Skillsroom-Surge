-- Serialize session/link/grant revocation with first broadcast. A paid chain fact
-- can still be reconciled; a revoked authorization cannot create a new effect.
CREATE FUNCTION network_wallet_revocation_fence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('network-wallet-user:' || OLD.user_id::text,0));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER network_session_revoke_fence BEFORE UPDATE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION network_wallet_revocation_fence();
CREATE TRIGGER network_identity_revoke_fence BEFORE UPDATE ON network_wallet_identities FOR EACH ROW EXECUTE FUNCTION network_wallet_revocation_fence();
CREATE TRIGGER network_authorization_revoke_fence BEFORE UPDATE ON network_wallet_authorizations FOR EACH ROW EXECUTE FUNCTION network_wallet_revocation_fence();
