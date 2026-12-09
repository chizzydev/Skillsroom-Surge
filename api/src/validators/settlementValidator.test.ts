import { describe, expect, it } from "vitest";
import { completePayoutSchema, completeRefundSchema, reserveRefundsSchema, reserveSettlementSchema } from "./settlementValidator.js";

describe("settlementValidator", () => {
  it("accepts a settlement reservation request", () => {
    const parsed = reserveSettlementSchema.parse({
      match_room_id: "00000000-0000-4000-8000-000000000001",
      notes: "Approved result and funding reviewed."
    });

    expect(parsed.match_room_id).toContain("00000000");
  });

  it("accepts payout completion with proof link and optional bank reference", () => {
    const parsed = completePayoutSchema.parse({
      payout_reference: "TX-1",
      completion_proof_url: "/api/evidence-files/evidence-v1_room_user_123e4567-e89b-12d3-a456-426614174000.png"
    });
    expect(parsed.payout_reference).toBe("TX-1");
  });

  it("requires payout proof for payout completion", () => {
    expect(() => completePayoutSchema.parse({ payout_reference: "TX-1" })).toThrow();
  });

  it("accepts refund completion with proof link and optional bank reference", () => {
    const parsed = completeRefundSchema.parse({
      refund_reference: "RF-1",
      completion_proof_url: "https://example.com/refund-proof.png"
    });
    expect(parsed.refund_reference).toBe("RF-1");
  });

  it("requires a clear refund reason", () => {
    expect(() =>
      reserveRefundsSchema.parse({
        match_room_id: "00000000-0000-4000-8000-000000000001",
        reason: "no"
      })
    ).toThrow();
  });
});
