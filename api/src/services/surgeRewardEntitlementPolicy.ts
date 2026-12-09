export type RewardEntitlementEligibilityInput = {
  qualificationStatus: "pending" | "qualified" | "blocked" | "revoked";
  incentiveTier: "normal" | "match_boost" | "surge" | "final_call";
  incentiveReferenceUsd: string | number | null | undefined;
};

export function isSurgeRewardEntitlementEligible(input: RewardEntitlementEligibilityInput) {
  if (input.qualificationStatus !== "qualified") return false;
  if (input.incentiveTier === "normal") return false;
  if (input.incentiveReferenceUsd === null || input.incentiveReferenceUsd === undefined) return false;
  const amount = Number(input.incentiveReferenceUsd);
  return Number.isFinite(amount) && amount > 0;
}
