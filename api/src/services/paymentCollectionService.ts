import { randomUUID } from "node:crypto";
import type { PaymentIntentStatus, ProviderTransactionStatus, WalletTopupStatus } from "../types/domain.js";

export function walletTopupIntentReference() {
  return `SR-TOPUP-${randomUUID()}`;
}

export function manualWalletTopupProviderTransactionId(topupId: string) {
  return `manual-wallet-topup:${topupId}`;
}

export function paymentIntentReviewStatus(
  topupStatus: Extract<WalletTopupStatus, "approved" | "rejected">
): Extract<PaymentIntentStatus, "succeeded" | "failed"> {
  return topupStatus === "approved" ? "succeeded" : "failed";
}

export function providerTransactionReviewStatus(
  topupStatus: Extract<WalletTopupStatus, "approved" | "rejected">
): Extract<ProviderTransactionStatus, "successful" | "failed"> {
  return topupStatus === "approved" ? "successful" : "failed";
}

export function manualProviderReviewStatus(topupStatus: Extract<WalletTopupStatus, "approved" | "rejected">) {
  return topupStatus === "approved" ? "manual_approved" : "manual_rejected";
}
