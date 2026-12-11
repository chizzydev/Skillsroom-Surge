import { describe, it, expect } from "vitest";
import { minimumIncentive, nativeCoverage, wilson } from "./networkPolicy.js";
import { validateNetworkMarket } from "./marketTreasuryService.js";
describe("conservative network policies", () => {
  it.each([0, 1, 5, 30, 100])(
    "bounds probability intervals at sample size %s",
    (n) => {
      for (let successes = 0; successes <= n; successes++) {
        const b = wilson(successes, n);
        expect(b.lower).toBeGreaterThanOrEqual(0);
        expect(b.upper).toBeLessThanOrEqual(1);
        expect(b.lower).toBeLessThanOrEqual(b.upper);
      }
    },
  );
  it("never exceeds the campaign cap or uses a lower tier after a failed round", () => {
    for (let round = 1; round < 8; round++)
      for (const maximum of [0, 500000, 1000000, 2000000]) {
        const decision = minimumIncentive({ round, maximum, evidence: [] });
        if (decision.amount !== null) {
          expect(decision.amount).toBeLessThanOrEqual(maximum);
          expect(decision.amount).toBeGreaterThanOrEqual(
            [0, 500000, 1000000, 2000000][Math.min(round - 1, 3)]!,
          );
        }
      }
  });
  it("retains fixed cold-start fallback for weak/high-risk evidence", () => {
    const e = {
      incentive: 500000,
      exposures: 100,
      accepted: 80,
      completed: 80,
      qualified: 80,
      disputed: 30,
    };
    expect(
      minimumIncentive({ round: 1, maximum: 2000000, evidence: [e] }).reason,
    ).toBe("fixed_ladder_cold_start");
  });
  it("uses exact integer coverage with rounding up and explicit volatility headroom", () => {
    expect(nativeCoverage("3.0000000000", 1000000n)).toBe(400000000n);
    expect(nativeCoverage("7.0000000000", 1n)).toBe(172n);
    expect(nativeCoverage("1.0000000000", 0n)).toBe(0n);
  });
  it("estimates round fill probability independently from five-candidate exposure fanout", () => {
    const decision = minimumIncentive({
      round: 1,
      maximum: 500000,
      evidence: [
        {
          incentive: 500000,
          attempts: 100,
          exposures: 500,
          accepted: 90,
          completed: 90,
          qualified: 90,
          disputed: 0,
        },
      ],
    });
    expect(decision).toMatchObject({
      amount: 500000,
      reason: "cohort_confidence_bounds",
    });
    expect(decision.estimates[0]!.fill.lower).toBeGreaterThan(0.8);
  });
  it("rejects a paid tier with sufficiently strong adverse risk evidence", () => {
    expect(
      minimumIncentive({
        round: 2,
        maximum: 500000,
        evidence: [
          {
            incentive: 500000,
            attempts: 100,
            exposures: 500,
            accepted: 90,
            completed: 90,
            qualified: 90,
            disputed: 50,
          },
        ],
      }),
    ).toMatchObject({ amount: null, reason: "historical_risk_bound" });
  });
  it("preserves provider decimal precision and rejects future/stale/ambiguous observations", () => {
    const now = new Date("2026-12-11T12:00:00Z"),
      timestamp = Math.floor(now.getTime() / 1000);
    expect(
      validateNetworkMarket(
        `{"solana":{"usd":57.99282470839123,"last_updated_at":${timestamp}}}`,
        now,
      ).priceUsd,
    ).toBe("57.9928247084");
    for (const ts of [timestamp + 1, timestamp - 301, 0, -1])
      expect(() =>
        validateNetworkMarket(
          `{"solana":{"usd":100,"last_updated_at":${ts}}}`,
          now,
        ),
      ).toThrow();
    expect(() =>
      validateNetworkMarket(
        `{"solana":{"usd":100,"last_updated_at":${timestamp}},"another":{"usd":1}}`,
        now,
      ),
    ).toThrow();
  });
});
