import { describe, expect, it } from "vitest";
import { reviewFundingSubmissionSchema, submitManualFundingSchema } from "./fundingValidator.js";

const proofFileUrl = "/api/evidence-files/evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png";

describe("fundingValidator", () => {
  it("accepts a clear manual funding submission", () => {
    const parsed = submitManualFundingSchema.parse({
      amount_minor: 200000,
      collection_bank_name: "Opay",
      collection_account_number: "8134979631",
      collection_account_name: "Chizaram Anthony Chukwuka",
      transfer_reference: "OPAY-TRX-2026-0001",
      sender_account_name: "Ada Player",
      sender_bank_name: "OPay",
      proof_url: proofFileUrl,
      proof_note: "Exact transfer sent."
    });

    expect(parsed.amount_minor).toBe(200000);
    expect(parsed.transfer_reference).toBe("OPAY-TRX-2026-0001");
  });

  it("rejects tiny or zero funding amounts", () => {
    expect(() =>
      submitManualFundingSchema.parse({
        amount_minor: 0,
        sender_account_name: "Ada Player",
        sender_bank_name: "OPay",
        proof_url: proofFileUrl
      })
    ).toThrow();
  });

  it("rejects loose internal proof paths", () => {
    expect(() =>
      submitManualFundingSchema.parse({
        amount_minor: 200000,
        sender_account_name: "Ada Player",
        sender_bank_name: "OPay",
        proof_url: "/api/evidence-files/demo-proof.png"
      })
    ).toThrow();
  });

  it("requires an explicit review decision", () => {
    expect(() => reviewFundingSubmissionSchema.parse({ note: "confirmed" })).toThrow();
  });
});
