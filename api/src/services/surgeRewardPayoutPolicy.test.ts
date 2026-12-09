import { describe, expect, it } from "vitest";
import { lockedRewardLamports, payoutCanResume, payoutCanStart, payoutIsFinal } from "./surgeRewardPayoutPolicy.js";

describe("Surge E4 payout policy", () => {
  it("uses the already locked integer lamports without recomputing from USD", () => {
    expect(lockedRewardLamports("8296274")).toBe(8_296_274);
    expect(lockedRewardLamports(10_000_000)).toBe(10_000_000);
  });

  it("rejects absent, zero, negative, or unsafe locked amounts", () => {
    expect(() => lockedRewardLamports(null)).toThrow();
    expect(() => lockedRewardLamports("0")).toThrow();
    expect(() => lockedRewardLamports("-1")).toThrow();
    expect(() => lockedRewardLamports((BigInt(Number.MAX_SAFE_INTEGER) + 1n).toString())).toThrow();
  });

  it("starts only from quoted and resumes only the already reserved transaction", () => {
    expect(payoutCanStart("quoted", "8296274", null)).toBe(true);
    expect(payoutCanStart("pending_quote", "8296274", null)).toBe(false);
    expect(payoutCanResume("payout_pending", "abc")).toBe(true);
    expect(payoutCanResume("payout_pending", null)).toBe(false);
  });

  it("treats paid as final only with signature and paid timestamp", () => {
    expect(payoutIsFinal("paid", "sig", "2026-12-09T09:00:00.000Z")).toBe(true);
    expect(payoutIsFinal("paid", null, "2026-12-09T09:00:00.000Z")).toBe(false);
  });
});
