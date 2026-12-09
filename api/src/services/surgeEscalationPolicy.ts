export type SurgeDispatchMode = "targeted_unpaid" | "match_boost" | "surge" | "final_call";
export type SurgeIncentiveTier = "normal" | "match_boost" | "surge" | "final_call";

export type SurgeIncentivePolicy = {
  dispatchMode: SurgeDispatchMode;
  incentiveTier: SurgeIncentiveTier;
  referenceUsd: number | null;
};

export function surgeIncentiveForCompletedDispatches(completedDispatches: number): SurgeIncentivePolicy {
  const count = Number.isFinite(completedDispatches) ? Math.max(0, Math.floor(completedDispatches)) : 0;
  if (count === 0) return { dispatchMode: "targeted_unpaid", incentiveTier: "normal", referenceUsd: null };
  if (count === 1) return { dispatchMode: "match_boost", incentiveTier: "match_boost", referenceUsd: 0.5 };
  if (count === 2) return { dispatchMode: "surge", incentiveTier: "surge", referenceUsd: 1 };
  return { dispatchMode: "final_call", incentiveTier: "final_call", referenceUsd: 2 };
}

export function surgeRewardLabel(referenceUsd: number | null) {
  return referenceUsd && referenceUsd > 0 ? `$${referenceUsd.toFixed(2)}` : null;
}
