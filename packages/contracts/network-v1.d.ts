/** Wire contract. Monetary and native integer quantities returned by PostgreSQL are decimal strings. */
export type CampaignState =
  | "draft"
  | "scheduled"
  | "active"
  | "paused"
  | "exhausted"
  | "ended"
  | "cancelled";
export type LiabilityState =
  | "offered"
  | "accepted"
  | "qualified"
  | "quoted"
  | "pending"
  | "paid"
  | "released"
  | "completed_free";
export type CampaignPolicy = {
  name: string;
  gameId: string;
  platform: string;
  region: string;
  skillLevel: "beginner" | "casual" | "competitive" | "expert" | "any";
  startsAt: string;
  endsAt: string;
  budgetMicrousd: number;
  maximumMicrousd: 0 | 500000 | 1000000 | 2000000;
  concurrency: number;
};
export type WalletChallenge = {
  id: string;
  message: string;
  expires_at: string;
  recovery_token: string;
};
export type VerifiedWalletAuthorization = {
  authorization_id: string;
  identity_id: string;
  wallet_address: string;
  chain: "solana:devnet" | "solana:mainnet";
  expires_at: string;
};
export type MetricRatio = {
  numerator: number;
  denominator: number;
  value: number | null;
};
export type RadarCohort = {
  game_id: string;
  game_slug: string;
  game_name: string;
  platform: string;
  region: string;
  skill_level: string;
  demand_count: number;
  event_demand_count?: number;
  ready_supply: number;
  highest_incentive_usd: string | null;
  expires_at: string;
  observed_at: string;
  severity: "normal" | "high" | "critical";
  target: string;
};
export type RadarSnapshot = {
  observed_at: string;
  source: "authoritative_postgresql";
  cohorts: RadarCohort[];
};
