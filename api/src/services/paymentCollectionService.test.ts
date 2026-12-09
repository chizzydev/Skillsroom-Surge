import { describe, expect, it } from "vitest";
import {
  manualProviderReviewStatus,
  manualWalletTopupProviderTransactionId,
  paymentIntentReviewStatus,
  providerTransactionReviewStatus,
  walletTopupIntentReference
} from "./paymentCollectionService.js";

describe("paymentCollectionService", () => {
  it("creates provider-neutral wallet top-up references", () => {
    expect(walletTopupIntentReference()).toMatch(/^SR-TOPUP-[0-9a-f-]{36}$/);
  });

  it("creates stable manual provider transaction IDs from wallet top-ups", () => {
    expect(manualWalletTopupProviderTransactionId("11111111-1111-4111-8111-111111111111"))
      .toBe("manual-wallet-topup:11111111-1111-4111-8111-111111111111");
  });

  it("maps manual top-up approval into provider-ready collection statuses", () => {
    expect(paymentIntentReviewStatus("approved")).toBe("succeeded");
    expect(providerTransactionReviewStatus("approved")).toBe("successful");
    expect(manualProviderReviewStatus("approved")).toBe("manual_approved");
  });

  it("maps manual top-up rejection into provider-ready collection statuses", () => {
    expect(paymentIntentReviewStatus("rejected")).toBe("failed");
    expect(providerTransactionReviewStatus("rejected")).toBe("failed");
    expect(manualProviderReviewStatus("rejected")).toBe("manual_rejected");
  });
});
