import { describe, it, expect } from "vitest";
import { assertProductionPolicy } from "./productionPolicy.js";
function valid() {
  return {
    NODE_ENV: "production",
    AUTH_PROVIDER: "skill-rooms",
    RELEASE_JUDGE_MODE:true,
    SKILL_ROOMS_ACCESS_TOKEN_SECRET: "a".repeat(48),
    ADMIN_STEP_UP_SECRET: "b".repeat(48),
    CHAT_MEDIA_SIGNING_SECRET: "c".repeat(48),
    METRICS_BEARER_TOKEN: "d".repeat(48),
    ADMIN_STEP_UP_REQUIRED: true,
    API_BASE_URL: "https://release.example.com",
    WEB_APP_ORIGIN: "https://release.example.com",
    DATABASE_URL:
      "postgres://release:private@postgres.railway.internal/railway",
    DB_POOL_MAX: 8,
    TRUST_PROXY_HOPS: 1,
    EVIDENCE_STORAGE_PROVIDER: "s3_compatible",
    ALLOW_UNSAFE_LOCAL_EVIDENCE_STORAGE: false,
    EVIDENCE_S3_BUCKET: "private",
    EVIDENCE_S3_REGION: "auto",
    EVIDENCE_S3_ENDPOINT: "https://storage.example.com",
    EVIDENCE_S3_ACCESS_KEY_ID: "test-public-id",
    EVIDENCE_S3_SECRET_ACCESS_KEY: "not-a-real-key",
    COINGECKO_API_KEY: "not-a-real-key",
    SURGE_SOLANA_RPC_URL: "https://api.devnet.solana.com",
    NETWORK_E5_TREASURY_ADDRESS: "fresh-designated-public-address",
    SURGE_PAYOUT_ENABLED: false,
  };
}
describe("release configuration boundary", () => {
  it('accepts a dedicated payout worker without API/admin/email/storage credentials',()=>{
    const config={NODE_ENV:'production',SERVICE_ROLE:'payout-worker',SURGE_PAYOUT_ENABLED:false,
      DATABASE_URL:'postgres://worker:private@postgres.railway.internal/railway',DB_POOL_MAX:4,
      SURGE_SOLANA_RPC_URL:'https://api.devnet.solana.com',DEPLOYMENT_REVISION:'a'.repeat(64),SETTLEMENT_APPROVED_REVISION:'a'.repeat(64),
      SETTLEMENT_RESOURCE_ID:'00000000-0000-4000-8000-000000000001',SETTLEMENT_DATABASE_ID:'00000000-0000-4000-8000-000000000002',
      SETTLEMENT_SIGNER_ADDRESS:'public-address-validated-by-runtime',SETTLEMENT_SIGNER_SECRET:'unit-boundary-placeholder'};
    expect(()=>assertProductionPolicy(config)).not.toThrow();
    expect(()=>assertProductionPolicy({...config,RESEND_API_KEY:'must-not-be-copied'})).toThrow('UNRELATED_SECRET_IN_PAYOUT_WORKER');
    expect(()=>assertProductionPolicy({...config,DATABASE_URL:'postgres://x@127.0.0.1:55432/witness'})).toThrow('DATABASE_RELEASE_BOUNDARY');
  });
  it.each(['api','worker'])('rejects settlement secrets in every %s environment',SERVICE_ROLE=>{
    for(const NODE_ENV of ['test','development','production'])
      expect(()=>assertProductionPolicy({...valid(),NODE_ENV,SERVICE_ROLE,SETTLEMENT_SIGNER_SECRET:'private-test-value'})).toThrow('WORKER_ONLY_SETTLEMENT_SIGNER');
  });
  it("accepts explicit remote configuration with payouts disabled", () =>
    expect(() => assertProductionPolicy(valid())).not.toThrow());
  it.each([
    ["AUTH_PROVIDER", "dev"],
    ["ADMIN_STEP_UP_REQUIRED", false],
    [
      "SKILL_ROOMS_ACCESS_TOKEN_SECRET",
      "skill-rooms-local-access-token-secret-change-before-production",
    ],
    ["API_BASE_URL", "http://127.0.0.1:4100"],
    ["DATABASE_URL", "postgres://postgres@127.0.0.1:55432/witness"],
    [
      "DATABASE_URL",
      "postgres://a:b@remote.example.com/skillsroom_surge_e5_dev",
    ],
    ["DB_POOL_MAX", 100],
    ["EVIDENCE_STORAGE_PROVIDER", "local"],
    ["ALLOW_UNSAFE_LOCAL_EVIDENCE_STORAGE", true],
    ["COINGECKO_API_KEY", undefined],
    ["SURGE_PAYOUT_ENABLED", true],
    ["SETTLEMENT_SIGNER_SECRET", "must-never-reach-the-api"],
    ["SETTLEMENT_ENABLED", true],
    ["SURGE_REWARD_WALLET_PATH", "/private/key.json"],
    [
      "NETWORK_E5_TREASURY_ADDRESS",
      "Gs4CGRTTpKM8bjBkUsLeXj3tecL1MRAd4R5BX7KtnUCo",
    ],
  ])("rejects unsafe %s without exposing values", (key, value) => {
    const config = { ...valid(), [key as string]: value };
    expect(() => assertProductionPolicy(config)).toThrow(
      /Unsafe production configuration/,
    );
    try {
      assertProductionPolicy(config);
    } catch (error) {
      if (key === "COINGECKO_API_KEY")
        expect(String(error)).not.toContain("not-a-real-key");
    }
  });
});
