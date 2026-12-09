import { randomUUID } from "node:crypto";
import { dbPool } from "../config/db.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { paymentCollectionQueries } from "../db/queries/paymentCollectionQueries.js";
import { walletQueries } from "../db/queries/walletQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import type {
  JsonRecord,
  PaymentIntent,
  ProviderTransaction,
  WalletLedgerEntry,
  WalletLedgerEntryType,
  WalletTopupStatus
} from "../types/domain.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import { assertManualCollectionAccount } from "./manualCollectionAccount.js";
import {
  manualProviderReviewStatus,
  manualWalletTopupProviderTransactionId,
  paymentIntentReviewStatus,
  providerTransactionReviewStatus,
  walletTopupIntentReference
} from "./paymentCollectionService.js";
import { securityEventService } from "./securityEventService.js";
import {
  applyWalletDeltas,
  entryFundingReservationDeltas,
  holdReleaseDeltas,
  payoutCompletionDeltas,
  payoutRejectionDeltas,
  payoutReservationDeltas,
  type WalletDelta
} from "./walletAccounting.js";

const DEFAULT_CURRENCY = "NGN";

type SubmitTopupInput = {
  actor: AuthenticatedUser;
  amountMinor: number;
  collectionBankName: string;
  collectionAccountNumber: string;
  collectionAccountName: string;
  transferReference?: string;
  senderAccountName?: string;
  senderBankName?: string;
  proofUrl: string;
  proofNote?: string;
  metadata?: JsonRecord;
};

type ReviewTopupInput = {
  topupId: string;
  actor: AuthenticatedUser;
  decision: "approve" | "reject";
  note?: string;
};

type CreateHoldInput = {
  actor: AuthenticatedUser;
  userId: string;
  amountMinor: number;
  sourceType: "match_room" | "tournament";
  sourceId: string;
  reason: string;
  expiresAt?: Date;
  metadata?: JsonRecord;
};

type ReleaseHoldInput = {
  actor: AuthenticatedUser;
  userId: string;
  sourceType: "match_room" | "tournament";
  sourceId: string;
  reason: string;
};

type RequestPayoutInput = {
  actor: AuthenticatedUser;
  amountMinor: number;
  payoutRecipientName: string;
  payoutBankName: string;
  payoutAccountNumber: string;
  payoutBankCode?: string;
  payoutNote?: string;
  metadata?: JsonRecord;
};

type ReviewPayoutInput = {
  payoutRequestId: string;
  actor: AuthenticatedUser;
  decision: "mark_paid" | "reject";
  paymentReference?: string;
  note?: string;
};

type CreditWinningsInput = {
  userId: string;
  amountMinor: number;
  sourceType: "match_settlement" | "tournament_settlement";
  sourceId: string;
  actorUserId: string;
  currency?: string;
  metadata?: JsonRecord;
};

function assertPositiveAmount(amountMinor: number) {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new AppError("Amount must be greater than zero.", 400, "WALLET_AMOUNT_INVALID");
  }
}

function assertActiveWalletStatus(status: string) {
  if (status === "active") return;
  throw new AppError("This wallet is not active right now.", 409, "WALLET_NOT_ACTIVE");
}

async function ensureWalletUser(actor: AuthenticatedUser) {
  await appUserQueries.upsert({
    id: actor.id,
    email: actor.email,
    role: actor.role,
    status: actor.status
  });
}

function maskAccountNumber(accountNumber: string) {
  const digits = accountNumber.replace(/\D+/g, "");
  if (digits.length <= 4) return digits;
  return `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

function topupStatusFromDecision(decision: ReviewTopupInput["decision"]): Extract<WalletTopupStatus, "approved" | "rejected"> {
  return decision === "approve" ? "approved" : "rejected";
}

function payoutStatusFromDecision(decision: ReviewPayoutInput["decision"]) {
  return decision === "mark_paid" ? "paid" : "rejected";
}

export const walletService = {
  getOverview: async (actor: AuthenticatedUser) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: actor.id, email: actor.email, role: actor.role, status: actor.status },
        client
      );
      const account = await walletQueries.findOrCreateAccountForUpdate(actor.id, DEFAULT_CURRENCY, client);
      const ledgerEntries = await walletQueries.listLedgerEntries(account.id, 30, undefined, client);
      const topups = await walletQueries.listTopups({ userId: actor.id, limit: 20 }, client);
      const paymentIntents = await paymentCollectionQueries.listPaymentIntents({ userId: actor.id, limit: 20 }, client);
      const payoutRequests = await walletQueries.listPayoutRequests({ userId: actor.id, limit: 20 }, client);
      await client.query("COMMIT");
      return {
        account,
        ledger_entries: ledgerEntries,
        topups,
        payment_intents: paymentIntents,
        payout_requests: payoutRequests
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  getOverviewSummary: async (actor: AuthenticatedUser) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: actor.id, email: actor.email, role: actor.role, status: actor.status },
        client
      );
      const account = await walletQueries.findOrCreateAccountForUpdate(actor.id, DEFAULT_CURRENCY, client);
      await client.query("COMMIT");
      const [topups, payouts] = await Promise.all([
        walletQueries.summarizeTopups(actor.id),
        walletQueries.summarizePayoutRequests(actor.id)
      ]);
      return {
        account: {
          id: account.id,
          user_id: account.user_id,
          currency: account.currency,
          available_balance_minor: account.available_balance_minor,
          locked_balance_minor: account.locked_balance_minor,
          winnings_balance_minor: account.winnings_balance_minor,
          status: account.status,
          updated_at: account.updated_at
        },
        pending_topups: topups,
        pending_payouts: payouts
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  listLedgerEntries: async (actor: AuthenticatedUser, input: { limit?: number; cursor?: string }) => {
    await ensureWalletUser(actor);
    const account = await walletQueries.findAccount(actor.id, DEFAULT_CURRENCY);
    if (!account) return { ledger_entries: [], next_cursor: null };
    const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
    const rows = await walletQueries.listLedgerEntries(account.id, limit + 1, input.cursor);
    const page = rows.slice(0, limit);
    return {
      ledger_entries: page,
      next_cursor: rows.length > limit ? page.at(-1)?.created_at ?? null : null
    };
  },

  listTopups: async (actor: AuthenticatedUser, input: { status?: WalletTopupStatus; limit?: number; cursor?: string }) => {
    await ensureWalletUser(actor);
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
    const rows = await walletQueries.listTopups({ userId: actor.id, status: input.status, limit: limit + 1, cursor: input.cursor });
    const page = rows.slice(0, limit);
    return {
      topups: page,
      next_cursor: rows.length > limit ? page.at(-1)?.created_at ?? null : null
    };
  },

  listPayoutRequests: async (actor: AuthenticatedUser, input: { status?: string; limit?: number; cursor?: string }) => {
    await ensureWalletUser(actor);
    const status = input.status as Parameters<typeof walletQueries.listPayoutRequests>[0]["status"];
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
    const rows = await walletQueries.listPayoutRequests({ userId: actor.id, status, limit: limit + 1, cursor: input.cursor });
    const page = rows.slice(0, limit);
    return {
      payout_requests: page,
      next_cursor: rows.length > limit ? page.at(-1)?.created_at ?? null : null
    };
  },

  submitTopup: async (input: SubmitTopupInput) => {
    assertPositiveAmount(input.amountMinor);
    assertManualCollectionAccount({
      bankName: input.collectionBankName,
      accountNumber: input.collectionAccountNumber,
      accountName: input.collectionAccountName
    });

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );
      const account = await walletQueries.findOrCreateAccountForUpdate(input.actor.id, DEFAULT_CURRENCY, client);
      assertActiveWalletStatus(account.status);

      if (input.transferReference) {
        const duplicateReference = await walletQueries.findActiveTopupByReference(
          input.actor.id,
          input.transferReference,
          client
        );
        if (duplicateReference) {
          throw new AppError(
            "This transfer reference has already been submitted for your wallet.",
            409,
            "WALLET_TOPUP_DUPLICATE_REFERENCE"
          );
        }
      }

      const duplicateProof = await walletQueries.findActiveTopupByProofUrl(input.proofUrl, client);
      if (duplicateProof) {
        throw new AppError(
          "This payment proof has already been submitted. Upload a fresh receipt if this is a different transfer.",
          409,
          "WALLET_TOPUP_DUPLICATE_PROOF"
        );
      }

      const intentReference = walletTopupIntentReference();
      const providerReference = input.transferReference ?? intentReference;
      const paymentIntent = await paymentCollectionQueries.createPaymentIntent(
        {
          intentReference,
          userId: input.actor.id,
          walletAccountId: account.id,
          purpose: "wallet_topup",
          collectionMethod: "manual_bank_transfer",
          providerCode: "manual",
          providerReference,
          currency: account.currency,
          amountMinor: input.amountMinor,
          status: "submitted",
          sourceType: "wallet_topup",
          submittedAt: new Date(),
          metadata: {
            collection_bank_name: input.collectionBankName,
            collection_account_number: input.collectionAccountNumber,
            collection_account_name: input.collectionAccountName,
            transfer_reference: input.transferReference ?? null
          }
        },
        client
      );

      const topup = await walletQueries.createTopup(
        {
          walletAccountId: account.id,
          paymentIntentId: paymentIntent.id,
          userId: input.actor.id,
          currency: account.currency,
          amountMinor: input.amountMinor,
          collectionBankName: input.collectionBankName,
          collectionAccountNumber: input.collectionAccountNumber,
          collectionAccountName: input.collectionAccountName,
          transferReference: input.transferReference,
          senderAccountName: input.senderAccountName,
          senderBankName: input.senderBankName,
          proofUrl: input.proofUrl,
          proofNote: input.proofNote,
          metadata: input.metadata
        },
        client
      );
      const linkedPaymentIntent = await paymentCollectionQueries.attachPaymentIntentSource(
        {
          paymentIntentId: paymentIntent.id,
          sourceType: "wallet_topup",
          sourceId: topup.id,
          metadata: { wallet_topup_id: topup.id }
        },
        client
      );
      const providerTransaction = await paymentCollectionQueries.createProviderTransaction(
        {
          paymentIntentId: paymentIntent.id,
          userId: input.actor.id,
          providerCode: "manual",
          providerTransactionId: manualWalletTopupProviderTransactionId(topup.id),
          providerReference,
          providerStatus: "proof_submitted",
          status: "submitted",
          currency: account.currency,
          amountMinor: input.amountMinor,
          rawPayload: {
            transfer_reference: input.transferReference ?? null,
            sender_account_name: input.senderAccountName ?? null,
            sender_bank_name: input.senderBankName ?? null,
            proof_url: input.proofUrl
          },
          metadata: { wallet_topup_id: topup.id }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "wallet.topup.submitted",
        actor: input.actor,
        message: "Wallet top-up submitted.",
        metadata: { topup_id: topup.id, amount_minor: topup.amount_minor }
      });
      return { topup, payment_intent: linkedPaymentIntent, provider_transaction: providerTransaction };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  reviewTopup: async (input: ReviewTopupInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const topup = await walletQueries.findTopupForUpdate(input.topupId, client);
      if (!topup) throw new AppError("Wallet top-up was not found.", 404, "WALLET_TOPUP_NOT_FOUND");
      if (topup.status !== "submitted") {
        throw new AppError("Only submitted wallet top-ups can be reviewed.", 409, "WALLET_TOPUP_NOT_REVIEWABLE");
      }

      let ledgerEntries: WalletLedgerEntry[] = [];
      let transactionId: string | undefined;

      if (input.decision === "approve") {
        const account = await walletQueries.findOrCreateAccountForUpdate(topup.user_id, topup.currency, client);
        assertActiveWalletStatus(account.status);
        transactionId = randomUUID();
        ledgerEntries = await walletService.appendWalletTransaction(
          {
            account,
            deltas: [{ bucket: "available", direction: "credit", amountMinor: topup.amount_minor }],
            entryType: "manual_topup_approved",
            sourceType: "wallet_topup",
            sourceId: topup.id,
            transactionId,
            createdByUserId: input.actor.id,
            metadata: { reviewed_by_user_id: input.actor.id }
          },
          client
        );
      }

      const reviewedStatus = topupStatusFromDecision(input.decision);
      const reviewedTopup = await walletQueries.updateTopupReview(
        {
          topupId: topup.id,
          status: reviewedStatus,
          reviewedByUserId: input.actor.id,
          reviewNote: input.note,
          walletLedgerTransactionId: transactionId
        },
        client
      );
      let paymentIntent: PaymentIntent | null = null;
      let providerTransactions: ProviderTransaction[] = [];
      if (topup.payment_intent_id) {
        paymentIntent = await paymentCollectionQueries.updatePaymentIntentReview(
          {
            paymentIntentId: topup.payment_intent_id,
            status: paymentIntentReviewStatus(reviewedStatus),
            walletLedgerTransactionId: transactionId,
            metadata: {
              wallet_topup_id: topup.id,
              reviewed_by_user_id: input.actor.id,
              review_note: input.note ?? null
            }
          },
          client
        );
        if (!paymentIntent) {
          throw new AppError("This payment has already been reviewed.", 409, "PAYMENT_INTENT_ALREADY_REVIEWED");
        }
        providerTransactions = await paymentCollectionQueries.updateProviderTransactionsForIntentReview(
          {
            paymentIntentId: topup.payment_intent_id,
            status: providerTransactionReviewStatus(reviewedStatus),
            providerStatus: manualProviderReviewStatus(reviewedStatus),
            metadata: {
              wallet_topup_id: topup.id,
              reviewed_by_user_id: input.actor.id,
              review_note: input.note ?? null
            }
          },
          client
        );
      }

      await client.query("COMMIT");
      await securityEventService.record({
        event: `wallet.topup.${reviewedTopup.status}`,
        actor: input.actor,
        targetUserId: reviewedTopup.user_id,
        message: "Wallet top-up reviewed.",
        metadata: { topup_id: reviewedTopup.id, amount_minor: reviewedTopup.amount_minor }
      });
      return {
        topup: reviewedTopup,
        ledger_entries: ledgerEntries,
        payment_intent: paymentIntent,
        provider_transactions: providerTransactions
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  appendWalletTransaction: async (
    input: {
      account: {
        id: string;
        user_id: string;
        currency: string;
        available_balance_minor: number;
        locked_balance_minor: number;
        winnings_balance_minor: number;
      };
      deltas: WalletDelta[];
      entryType: WalletLedgerEntryType;
      sourceType: string;
      sourceId?: string | null;
      transactionId?: string;
      createdByUserId?: string | null;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<WalletLedgerEntry[]> => {
    const transactionId = input.transactionId ?? randomUUID();
    const nextBalances = applyWalletDeltas(
      {
        availableBalanceMinor: input.account.available_balance_minor,
        lockedBalanceMinor: input.account.locked_balance_minor,
        winningsBalanceMinor: input.account.winnings_balance_minor
      },
      input.deltas
    );

    await walletQueries.enableWalletWrite(db);
    await walletQueries.updateAccountBalances(input.account.id, nextBalances, db);

    const rows: WalletLedgerEntry[] = [];
    for (const [index, delta] of input.deltas.entries()) {
      rows.push(
        await walletQueries.createLedgerEntry(
          {
            transactionId,
            walletAccountId: input.account.id,
            userId: input.account.user_id,
            bucket: delta.bucket,
            entryType: input.entryType,
            direction: delta.direction,
            currency: input.account.currency,
            amountMinor: delta.amountMinor,
            balanceAfterAvailableMinor: nextBalances.availableBalanceMinor,
            balanceAfterLockedMinor: nextBalances.lockedBalanceMinor,
            balanceAfterWinningsMinor: nextBalances.winningsBalanceMinor,
            sourceType: input.sourceType,
            sourceId: input.sourceId,
            idempotencyKey: [
              input.sourceType,
              input.sourceId ?? "none",
              input.entryType,
              transactionId,
              index
            ].join(":"),
            metadata: input.metadata,
            createdByUserId: input.createdByUserId
          },
          db
        )
      );
    }

    return rows;
  },

  creditWinnings: async (input: CreditWinningsInput, db?: Queryable) => {
    assertPositiveAmount(input.amountMinor);
    const run = async (client: Queryable) => {
      const account = await walletQueries.findOrCreateAccountForUpdate(
        input.userId,
        input.currency ?? DEFAULT_CURRENCY,
        client
      );
      assertActiveWalletStatus(account.status);
      return walletService.appendWalletTransaction(
        {
          account,
          deltas: [{ bucket: "winnings", direction: "credit", amountMinor: input.amountMinor }],
          entryType: input.sourceType === "tournament_settlement"
            ? "tournament_winnings_credited"
            : "match_winnings_credited",
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          createdByUserId: input.actorUserId,
          metadata: input.metadata
        },
        client
      );
    };

    if (db) return run(db);

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const ledgerEntries = await run(client);
      await client.query("COMMIT");
      return ledgerEntries;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  createHold: async (input: CreateHoldInput) => {
    assertPositiveAmount(input.amountMinor);
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const account = await walletQueries.findOrCreateAccountForUpdate(input.userId, DEFAULT_CURRENCY, client);
      assertActiveWalletStatus(account.status);
      const reservation = entryFundingReservationDeltas(
        {
          availableBalanceMinor: account.available_balance_minor,
          winningsBalanceMinor: account.winnings_balance_minor
        },
        input.amountMinor
      );
      const metadata = {
        ...(input.metadata ?? {}),
        funding_split_minor: {
          available: reservation.split.availableMinor,
          winnings: reservation.split.winningsMinor
        }
      };
      const transactionId = randomUUID();
      const ledgerEntries = await walletService.appendWalletTransaction(
        {
          account,
          deltas: reservation.deltas,
          entryType: input.sourceType === "tournament" ? "tournament_hold_created" : "match_hold_created",
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          transactionId,
          createdByUserId: input.actor.id,
          metadata
        },
        client
      );

      const hold = await walletQueries.createHold(
        {
          walletAccountId: account.id,
          userId: input.userId,
          currency: account.currency,
          amountMinor: input.amountMinor,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          reason: input.reason,
          createdLedgerTransactionId: transactionId,
          expiresAt: input.expiresAt,
          metadata
        },
        client
      );

      await client.query("COMMIT");
      return { hold, ledger_entries: ledgerEntries };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  releaseHold: async (input: ReleaseHoldInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const account = await walletQueries.findOrCreateAccountForUpdate(input.userId, DEFAULT_CURRENCY, client);
      const hold = await walletQueries.findActiveHoldForUpdate(account.id, input.sourceType, input.sourceId, client);
      if (!hold) throw new AppError("Active wallet hold was not found.", 404, "WALLET_HOLD_NOT_FOUND");

      const transactionId = randomUUID();
      const ledgerEntries = await walletService.appendWalletTransaction(
        {
          account,
          deltas: holdReleaseDeltas(hold.amount_minor, hold.metadata),
          entryType: input.sourceType === "tournament" ? "tournament_hold_released" : "match_hold_released",
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          transactionId,
          createdByUserId: input.actor.id,
          metadata: { reason: input.reason }
        },
        client
      );
      const releasedHold = await walletQueries.updateHoldStatus(
        { holdId: hold.id, status: "released", ledgerTransactionId: transactionId },
        client
      );
      await client.query("COMMIT");
      return { hold: releasedHold, ledger_entries: ledgerEntries };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  requestPayout: async (input: RequestPayoutInput) => {
    assertPositiveAmount(input.amountMinor);
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );
      const account = await walletQueries.findOrCreateAccountForUpdate(input.actor.id, DEFAULT_CURRENCY, client);
      assertActiveWalletStatus(account.status);
      if (account.winnings_balance_minor < input.amountMinor) {
        throw new AppError(
          "Your winnings balance is not enough for this payout request.",
          409,
          "WALLET_WINNINGS_INSUFFICIENT"
        );
      }
      const transactionId = randomUUID();
      const payoutRequest = await walletQueries.createPayoutRequest(
        {
          walletAccountId: account.id,
          userId: input.actor.id,
          currency: account.currency,
          amountMinor: input.amountMinor,
          payoutRecipientName: input.payoutRecipientName,
          payoutBankName: input.payoutBankName,
          payoutAccountNumber: input.payoutAccountNumber.replace(/\D+/g, ""),
          payoutAccountNumberMasked: maskAccountNumber(input.payoutAccountNumber),
          payoutBankCode: input.payoutBankCode,
          payoutNote: input.payoutNote,
          requestedLedgerTransactionId: transactionId,
          metadata: input.metadata
        },
        client
      );
      const ledgerEntries = await walletService.appendWalletTransaction(
        {
          account,
          deltas: payoutReservationDeltas(input.amountMinor),
          entryType: "payout_requested",
          sourceType: "wallet_payout_request",
          sourceId: payoutRequest.id,
          transactionId,
          createdByUserId: input.actor.id,
          metadata: {
            payout_request_id: payoutRequest.id,
            payout_bank_name: input.payoutBankName
          }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "wallet.payout.requested",
        actor: input.actor,
        message: "Wallet payout requested.",
        metadata: { payout_request_id: payoutRequest.id, amount_minor: payoutRequest.amount_minor }
      });
      return { payout_request: payoutRequest, ledger_entries: ledgerEntries };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  reviewPayout: async (input: ReviewPayoutInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const payoutRequest = await walletQueries.findPayoutRequestForUpdate(input.payoutRequestId, client);
      if (!payoutRequest) throw new AppError("Wallet payout request was not found.", 404, "WALLET_PAYOUT_NOT_FOUND");
      const targetStatus = payoutStatusFromDecision(input.decision);
      if (payoutRequest.status !== "requested") {
        if (payoutRequest.status === targetStatus) {
          if (
            input.decision === "mark_paid" &&
            payoutRequest.payment_reference &&
            input.paymentReference &&
            payoutRequest.payment_reference !== input.paymentReference
          ) {
            throw new AppError(
              "This payout has already been marked complete with a different payment reference.",
              409,
              "WALLET_PAYOUT_REFERENCE_MISMATCH"
            );
          }

          await client.query("COMMIT");
          return { payout_request: payoutRequest, ledger_entries: [] };
        }

        throw new AppError("This payout request has already been reviewed.", 409, "WALLET_PAYOUT_ALREADY_REVIEWED");
      }

      let ledgerEntries: WalletLedgerEntry[] = [];
      let paidLedgerTransactionId: string | undefined;

      const account = await walletQueries.findOrCreateAccountForUpdate(
        payoutRequest.user_id,
        payoutRequest.currency,
        client
      );
      assertActiveWalletStatus(account.status);

      if (input.decision === "reject") {
        const transactionId = randomUUID();
        ledgerEntries = await walletService.appendWalletTransaction(
          {
            account,
            deltas: payoutRejectionDeltas(payoutRequest.amount_minor),
            entryType: "payout_rejected_returned",
            sourceType: "wallet_payout_request",
            sourceId: payoutRequest.id,
            transactionId,
            createdByUserId: input.actor.id,
            metadata: { review_note: input.note }
          },
          client
        );
      } else {
        const transactionId = randomUUID();
        ledgerEntries = await walletService.appendWalletTransaction(
          {
            account,
            deltas: payoutCompletionDeltas(payoutRequest.amount_minor),
            entryType: "payout_paid",
            sourceType: "wallet_payout_request",
            sourceId: payoutRequest.id,
            transactionId,
            createdByUserId: input.actor.id,
            metadata: {
              payment_reference: input.paymentReference,
              review_note: input.note
            }
          },
          client
        );
        paidLedgerTransactionId = transactionId;
      }

      const reviewedPayout = await walletQueries.updatePayoutRequestReview(
        {
          payoutRequestId: payoutRequest.id,
          status: targetStatus,
          reviewedByUserId: input.actor.id,
          reviewNote: input.note,
          paidLedgerTransactionId,
          paymentReference: input.decision === "mark_paid" ? input.paymentReference : undefined
        },
        client
      );
      if (!reviewedPayout) {
        throw new AppError("This payout request has already been reviewed.", 409, "WALLET_PAYOUT_ALREADY_REVIEWED");
      }

      await client.query("COMMIT");
      await securityEventService.record({
        event: `wallet.payout.${reviewedPayout.status}`,
        actor: input.actor,
        targetUserId: reviewedPayout.user_id,
        message: "Wallet payout reviewed.",
        metadata: {
          payout_request_id: reviewedPayout.id,
          amount_minor: reviewedPayout.amount_minor,
          payment_reference: reviewedPayout.payment_reference
        }
      });

      return { payout_request: reviewedPayout, ledger_entries: ledgerEntries };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
};
