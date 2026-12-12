CREATE TABLE network_seeker_verifications (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),user_id TEXT NOT NULL REFERENCES app_users(id),
 identity_id UUID NOT NULL REFERENCES network_wallet_identities(id),authorization_id UUID NOT NULL REFERENCES network_wallet_authorizations(id),
 wallet_address TEXT NOT NULL,chain TEXT NOT NULL DEFAULT 'solana:mainnet' CHECK(chain='solana:mainnet'),
 genesis_hash TEXT NOT NULL CHECK(genesis_hash='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'),
 observed_slot BIGINT NOT NULL CHECK(observed_slot>0),status TEXT NOT NULL CHECK(status IN ('verified','not_held')),
 review_recommended BOOLEAN NOT NULL DEFAULT false,checked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 expires_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()+INTERVAL '15 minutes'
);
CREATE TABLE network_seeker_tokens (
 verification_id UUID NOT NULL REFERENCES network_seeker_verifications(id),mint TEXT NOT NULL,
 token_account TEXT NOT NULL,member_number TEXT NOT NULL CHECK(member_number~'^[0-9]+$'),PRIMARY KEY(verification_id,mint)
);
CREATE INDEX network_seeker_recent_user ON network_seeker_verifications(user_id,checked_at DESC);
CREATE INDEX network_seeker_mint_history ON network_seeker_tokens(mint);
CREATE TRIGGER network_seeker_verification_immutable BEFORE UPDATE OR DELETE ON network_seeker_verifications FOR EACH ROW EXECUTE FUNCTION network_append_only();
CREATE TRIGGER network_seeker_token_immutable BEFORE UPDATE OR DELETE ON network_seeker_tokens FOR EACH ROW EXECUTE FUNCTION network_append_only();
