import { describe, expect, it } from "vitest";
import {
  reviewWalletPayoutSchema,
  reviewWalletTopupSchema,
  submitWalletTopupSchema
} from "./walletValidator.js";

const proofFileUrl = "/api/evidence-files/evidence-v1_wallet_user456_11111111-1111-4111-8111-111111111111.png";

describe("walletValidator", () => {
  it("accepts a clear wallet top-up submission", () => {
    const parsed = submitWalletTopupSchema.parse({
      amount_minor: 500000,
      collection_bank_name: "Opay",
      collection_account_number: "8134979631",
      collection_account_name: "Chizaram Anthony Chukwuka",
      transfer_reference: "OPAY-WALLET-0001",
      sender_account_name: "Ada Player",
      sender_bank_name: "OPay",
      proof_url: proofFileUrl,
      proof_note: "Wallet top-up transfer sent."
    });

    expect(parsed.amount_minor).toBe(500000);
    expect(parsed.transfer_reference).toBe("OPAY-WALLET-0001");
  });

  it("rejects loose proof paths", () => {
    expect(() =>
      submitWalletTopupSchema.parse({
        amount_minor: 500000,
        collection_bank_name: "Opay",
        collection_account_number: "8134979631",
        collection_account_name: "Chizaram Anthony Chukwuka",
        proof_url: "/api/evidence-files/wallet-proof.png"
      })
    ).toThrow();
  });

  it("requires explicit admin review decisions", () => {
    expect(() => reviewWalletTopupSchema.parse({ note: "confirmed" })).toThrow();
  });

  it("requires a bank transfer reference before marking a payout complete", () => {
    expect(() => reviewWalletPayoutSchema.parse({ decision: "mark_paid" })).toThrow(
      "Add the bank transfer reference before marking this payout paid."
    );
  });

  it("requires a clear reason before rejecting a payout", () => {
    expect(() => reviewWalletPayoutSchema.parse({ decision: "reject" })).toThrow(
      "Add a short reason before rejecting this payout."
    );
  });
});
