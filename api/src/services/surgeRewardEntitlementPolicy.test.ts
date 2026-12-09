import { describe, expect, it } from "vitest";
import { isSurgeRewardEntitlementEligible } from "./surgeRewardEntitlementPolicy.js";

describe("Surge reward entitlement law", () => {
  it("does not entitle an unpaid qualified match", () => {
    expect(isSurgeRewardEntitlementEligible({
      qualificationStatus: "qualified",
      incentiveTier: "normal",
      incentiveReferenceUsd: null
    })).toBe(false);
  });

  it("does not entitle paid activity before qualification", () => {
    for (const qualificationStatus of ["pending", "blocked", "revoked"] as const) {
      expect(isSurgeRewardEntitlementEligible({
        qualificationStatus,
        incentiveTier: "surge",
        incentiveReferenceUsd: 1
      })).toBe(false);
    }
  });

  it("entitles qualified paid activity", () => {
    expect(isSurgeRewardEntitlementEligible({
      qualificationStatus: "qualified",
      incentiveTier: "match_boost",
      incentiveReferenceUsd: "0.500000"
    })).toBe(true);
  });

  it("rejects zero, negative, and invalid reward references", () => {
    for (const value of [0, -1, "0", "not-a-number"] as const) {
      expect(isSurgeRewardEntitlementEligible({
        qualificationStatus: "qualified",
        incentiveTier: "surge",
        incentiveReferenceUsd: value
      })).toBe(false);
    }
  });
});
