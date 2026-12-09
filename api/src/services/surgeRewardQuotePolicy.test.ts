import { describe, expect, it } from "vitest";
import { calculateRewardLamports, shouldReuseLockedQuote } from "./surgeRewardQuotePolicy.js";

describe("Surge E3B quote policy", () => {
  it("converts USD reference reward to integer lamports without payout clamps", () => {
    expect(calculateRewardLamports(0.5, 50)).toBe(10_000_000);
    expect(calculateRewardLamports(1, 100)).toBe(10_000_000);
  });

  it("floors fractional lamports deterministically", () => {
    expect(calculateRewardLamports(0.5, 60.0569)).toBe(Math.floor((0.5 / 60.0569) * 1_000_000_000));
  });

  it("rejects invalid market observations", () => {
    expect(() => calculateRewardLamports(0.5, 0)).toThrow();
    expect(() => calculateRewardLamports(0, 60)).toThrow();
  });

  it("reuses an already locked quote instead of repricing", () => {
    expect(shouldReuseLockedQuote("quoted", "60.0000000000", "8333333")).toBe(true);
    expect(shouldReuseLockedQuote("pending_quote", null, null)).toBe(false);
  });
});
