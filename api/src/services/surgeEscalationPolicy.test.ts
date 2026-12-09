import { describe, expect, it } from "vitest";
import { surgeIncentiveForCompletedDispatches } from "./surgeEscalationPolicy.js";

describe("Surge paid escalation policy", () => {
  it("starts unpaid", () => {
    expect(surgeIncentiveForCompletedDispatches(0)).toEqual({
      dispatchMode: "targeted_unpaid",
      incentiveTier: "normal",
      referenceUsd: null
    });
  });

  it("moves to a $0.50 match boost only after one delivered round has ended", () => {
    expect(surgeIncentiveForCompletedDispatches(1)).toEqual({
      dispatchMode: "match_boost",
      incentiveTier: "match_boost",
      referenceUsd: 0.5
    });
  });

  it("moves to $1 Surge after two delivered rounds", () => {
    expect(surgeIncentiveForCompletedDispatches(2)).toEqual({
      dispatchMode: "surge",
      incentiveTier: "surge",
      referenceUsd: 1
    });
  });

  it("caps later rounds at the $2 Final Call tier", () => {
    expect(surgeIncentiveForCompletedDispatches(3)).toEqual({
      dispatchMode: "final_call",
      incentiveTier: "final_call",
      referenceUsd: 2
    });
    expect(surgeIncentiveForCompletedDispatches(99).referenceUsd).toBe(2);
  });

  it("fails safe to the unpaid tier for invalid counts", () => {
    expect(surgeIncentiveForCompletedDispatches(Number.NaN).referenceUsd).toBeNull();
    expect(surgeIncentiveForCompletedDispatches(-7).referenceUsd).toBeNull();
  });
});
