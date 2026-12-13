/** Validate names, never include secret values in configuration errors. */
export function assertProductionPolicy(config: Record<string, unknown>) {
  if(config.SERVICE_ROLE!=="payout-worker"&&(config.SETTLEMENT_SIGNER_SECRET||config.SETTLEMENT_ENABLED))
    throw new Error("Unsafe production configuration: WORKER_ONLY_SETTLEMENT_SIGNER");
  if (config.NODE_ENV !== "production") return;
  const failures: string[] = [];
  const require = (condition: unknown, name: string) => {
    if (!condition) failures.push(name);
  };
  if (config.SERVICE_ROLE !== "payout-worker") {
    require(!config.SETTLEMENT_SIGNER_SECRET, "WORKER_ONLY_SETTLEMENT_SIGNER");
    require(!config.SETTLEMENT_ENABLED, "WORKER_ONLY_SETTLEMENT_ENABLEMENT");
  }
  if (config.SERVICE_ROLE === "payout-worker") {
    require(config.SURGE_PAYOUT_ENABLED === false, "LEGACY_PAYOUT_DISABLED");
    require(!config.SURGE_REWARD_WALLET_PATH && !config.SURGE_REWARD_WALLET_SECRET_KEY,"NO_LEGACY_SIGNER");
    for (const name of ["SETTLEMENT_RESOURCE_ID","SETTLEMENT_DATABASE_ID"])
      require(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(config[name]??"")),name);
    require(/^[a-f0-9]{64}$/.test(String(config.DEPLOYMENT_REVISION??"")) &&
      config.DEPLOYMENT_REVISION===config.SETTLEMENT_APPROVED_REVISION,"SETTLEMENT_APPROVED_REVISION");
    require(Boolean(config.SETTLEMENT_SIGNER_ADDRESS),"SETTLEMENT_SIGNER_ADDRESS");
    require(Boolean(config.SETTLEMENT_SIGNER_SECRET),"SETTLEMENT_SIGNER_SECRET");
    require(Number(config.DB_POOL_MAX)>=2 && Number(config.DB_POOL_MAX)<=8,"SETTLEMENT_DB_POOL_MAX");
    try{
      const db=new URL(String(config.DATABASE_URL));
      require(["postgres:","postgresql:"].includes(db.protocol)&&!/^(localhost|127\.|\[::1\])/.test(db.hostname)&&
        !/witness|skillsroom_surge_e[0-5]/i.test(db.pathname),"DATABASE_RELEASE_BOUNDARY");
      require(new URL(String(config.SURGE_SOLANA_RPC_URL)).protocol==="https:","SETTLEMENT_HTTPS_RPC");
    }catch{failures.push("SETTLEMENT_NETWORK_BOUNDARY");}
    // Signing does not require API session/admin keys, email, or object storage.
    for(const name of ["RELEASE_BOOTSTRAP_ADMIN_PASSWORD","RESEND_API_KEY","EXPO_PUSH_ACCESS_TOKEN","EVIDENCE_S3_SECRET_ACCESS_KEY"])
      require(!config[name],"UNRELATED_SECRET_IN_PAYOUT_WORKER");
    if(failures.length)throw new Error(`Unsafe production configuration: ${[...new Set(failures)].join(", ")}`);
    return;
  }
  const secure = (name: string) => {
    const value = String(config[name] ?? "");
    require(value.length >= 32 &&
      !/change.before|local-|example|placeholder/i.test(value), name);
  };
  require(config.AUTH_PROVIDER === "skill-rooms", "AUTH_PROVIDER");
  require(config.RELEASE_JUDGE_MODE === true,"RELEASE_JUDGE_MODE");
  secure("SKILL_ROOMS_ACCESS_TOKEN_SECRET");
  secure("ADMIN_STEP_UP_SECRET");
  secure("CHAT_MEDIA_SIGNING_SECRET");
  secure("METRICS_BEARER_TOKEN");
  require(config.ADMIN_STEP_UP_REQUIRED === true, "ADMIN_STEP_UP_REQUIRED");
  for (const name of ["API_BASE_URL", "WEB_APP_ORIGIN"]) {
    try {
      const u = new URL(String(config[name]));
      require(u.protocol === "https:" &&
        !/^(localhost|127\.|\[::1\])/.test(u.hostname), name);
    } catch {
      failures.push(name);
    }
  }
  try {
    const db = new URL(String(config.DATABASE_URL));
    require(["postgres:", "postgresql:"].includes(db.protocol) &&
      !/^(localhost|127\.|\[::1\])/.test(db.hostname), "DATABASE_URL");
    require(!/witness|skillsroom_surge_e[0-5]/i.test(
      db.pathname,
    ), "DATABASE_RELEASE_BOUNDARY");
  } catch {
    failures.push("DATABASE_URL");
  }
  require(Number(config.DB_POOL_MAX) <= 20, "DB_POOL_MAX");
  require([1, 2].includes(Number(config.TRUST_PROXY_HOPS)), "TRUST_PROXY_HOPS");
  require(config.EVIDENCE_STORAGE_PROVIDER ===
    "s3_compatible", "EVIDENCE_STORAGE_PROVIDER");
  require(config.ALLOW_UNSAFE_LOCAL_EVIDENCE_STORAGE ===
    false, "ALLOW_UNSAFE_LOCAL_EVIDENCE_STORAGE");
  for (const name of [
    "EVIDENCE_S3_BUCKET",
    "EVIDENCE_S3_REGION",
    "EVIDENCE_S3_ENDPOINT",
    "EVIDENCE_S3_ACCESS_KEY_ID",
    "EVIDENCE_S3_SECRET_ACCESS_KEY",
    "COINGECKO_API_KEY",
    "SURGE_SOLANA_RPC_URL",
    "NETWORK_E5_TREASURY_ADDRESS",
  ])
    require(typeof config[name] === "string" &&
      String(config[name]).length > 0, name);
  require(config.SURGE_PAYOUT_ENABLED ===
    false, "JUDGE_PAYOUTS_MUST_REMAIN_DISABLED");
  require(!config.SURGE_REWARD_WALLET_PATH &&
    !config.SURGE_REWARD_WALLET_SECRET_KEY, "NO_RELEASE_SIGNER_IN_API");
  require(config.NETWORK_E5_TREASURY_ADDRESS !==
    "Gs4CGRTTpKM8bjBkUsLeXj3tecL1MRAd4R5BX7KtnUCo", "NON_WITNESS_TREASURY");
  if (failures.length)
    throw new Error(
      `Unsafe production configuration: ${[...new Set(failures)].join(", ")}`,
    );
}
