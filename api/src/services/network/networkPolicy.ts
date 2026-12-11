export const INCENTIVES = [0, 500000, 1000000, 2000000] as const;
export type CohortEvidence = {
  incentive: number;
  exposures: number;
  attempts?: number;
  accepted: number;
  completed: number;
  disputed: number;
  qualified: number;
};
export function wilson(successes: number, samples: number) {
  if (!samples) return { lower: 0, upper: 1 };
  const p = successes / samples,
    z = 1.96,
    d = 1 + (z * z) / samples;
  const center = (p + (z * z) / (2 * samples)) / d,
    span =
      (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * samples)) / samples)) / d;
  return {
    lower: Math.max(0, center - span),
    upper: Math.min(1, center + span),
  };
}
export function minimumIncentive(input: {
  round: number;
  maximum: number;
  evidence: CohortEvidence[];
}) {
  const floor = INCENTIVES[Math.min(input.round - 1, INCENTIVES.length - 1)]!;
  const eligible = INCENTIVES.filter((v) => v >= floor && v <= input.maximum);
  if (!eligible.length)
    return {
      amount: null,
      version: "conservative-v1",
      reason: "maximum_reached",
      estimates: [],
    };
  const estimates = input.evidence.map((e) => ({
    ...e,
    fill: wilson(e.accepted, e.attempts ?? e.exposures),
    completion: wilson(e.completed, e.accepted),
    dispute: wilson(e.disputed, e.accepted),
    qualification: wilson(e.qualified, e.accepted),
    expectedRewardMicrousdPerQualified: e.qualified
      ? (e.incentive * e.accepted) / e.qualified
      : null,
  }));
  const safe = estimates
    .filter(
      (e) =>
        eligible.includes(e.incentive as (typeof INCENTIVES)[number]) &&
        (e.attempts ?? e.exposures) >= 40 &&
        e.accepted >= 30 &&
        e.fill.lower >= 0.5 &&
        e.completion.lower >= 0.8 &&
        e.dispute.upper <= 0.12 &&
        e.qualification.lower >= 0.75,
    )
    .sort((a, b) => a.incentive - b.incentive)[0];
  const floorEvidence = estimates.find((e) => e.incentive === eligible[0]);
  if (
    !safe &&
    floorEvidence &&
    (floorEvidence.attempts ?? floorEvidence.exposures) >= 40 &&
    floorEvidence.accepted >= 30 &&
    (floorEvidence.dispute.lower > 0.12 || floorEvidence.completion.upper < 0.8)
  )
    return {
      amount: null,
      version: "conservative-v1",
      reason: "historical_risk_bound",
      estimates,
    };
  return {
    amount: safe?.incentive ?? eligible[0]!,
    version: "conservative-v1",
    reason: safe ? "cohort_confidence_bounds" : "fixed_ladder_cold_start",
    estimates,
  };
}
export const usdFromMicros = (micros: number) => (micros / 1e6).toFixed(6);
export function nativeCoverage(price: string, unquotedMicros: bigint) {
  const units = BigInt(price.replace(".", ""));
  // ceil(USD / SOL price) plus 20% volatility headroom. Never touches locked units.
  return (
    (unquotedMicros * 10000000000000n * 120n + units * 100n - 1n) /
    (units * 100n)
  );
}
