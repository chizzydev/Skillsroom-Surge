-- Additive network identity foundation. AuthUser.id remains app_users.id.
CREATE TABLE network_wallet_challenges (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id TEXT REFERENCES app_users(id),
 session_id UUID REFERENCES auth_sessions(id),
 wallet_address TEXT NOT NULL,
 chain TEXT NOT NULL CHECK(chain IN ('solana:devnet','solana:mainnet')),
 purpose TEXT NOT NULL CHECK(purpose IN ('link','login','payout')),
 domain TEXT NOT NULL,
 nonce TEXT NOT NULL UNIQUE,
 message TEXT NOT NULL,
 issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 expires_at TIMESTAMPTZ NOT NULL,
 consumed_at TIMESTAMPTZ,
 proof_sha256 TEXT,
 recovery_sha256 TEXT NOT NULL,
 delivery_ciphertext TEXT,
 CHECK(expires_at>issued_at),
 CHECK((purpose='login' AND user_id IS NULL AND session_id IS NULL) OR (purpose<>'login' AND user_id IS NOT NULL AND session_id IS NOT NULL)),
 CHECK((consumed_at IS NULL)=(proof_sha256 IS NULL))
);
CREATE TABLE network_wallet_identities (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id TEXT NOT NULL REFERENCES app_users(id),
 wallet_address TEXT NOT NULL,
 linked_by_challenge_id UUID NOT NULL UNIQUE REFERENCES network_wallet_challenges(id),
 linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 revoked_at TIMESTAMPTZ,
 revocation_reason TEXT
);
CREATE UNIQUE INDEX network_wallet_active_owner ON network_wallet_identities(wallet_address) WHERE revoked_at IS NULL;
CREATE TABLE network_wallet_authorizations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 identity_id UUID NOT NULL REFERENCES network_wallet_identities(id),
 user_id TEXT NOT NULL REFERENCES app_users(id),
 session_id UUID NOT NULL REFERENCES auth_sessions(id),
 challenge_id UUID NOT NULL UNIQUE REFERENCES network_wallet_challenges(id),
 chain TEXT NOT NULL CHECK(chain IN ('solana:devnet','solana:mainnet')),
 authorized_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 login_session BOOLEAN NOT NULL DEFAULT FALSE,
 expires_at TIMESTAMPTZ NOT NULL,
 revoked_at TIMESTAMPTZ,
 CHECK(expires_at>authorized_at)
);
CREATE INDEX network_wallet_session_lookup ON network_wallet_authorizations(user_id,session_id,expires_at) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX network_wallet_selected_session ON network_wallet_authorizations(session_id,chain) WHERE revoked_at IS NULL;
CREATE TABLE network_lifecycle_audit (
 sequence BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 actor_user_id TEXT REFERENCES app_users(id),
 session_id UUID REFERENCES auth_sessions(id),
 event TEXT NOT NULL,
 entity_type TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 previous_state TEXT,
 next_state TEXT,
 request_reference TEXT,
 idempotency_reference TEXT UNIQUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 details JSONB NOT NULL DEFAULT '{}'
);
CREATE OR REPLACE FUNCTION network_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Lifecycle history is append only' USING ERRCODE='23514'; END $$;
CREATE TRIGGER network_audit_immutable BEFORE UPDATE OR DELETE ON network_lifecycle_audit FOR EACH ROW EXECUTE FUNCTION network_append_only();
