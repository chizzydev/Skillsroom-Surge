import type { Request, Response } from "express";
import { paymentCollectionQueries } from "../db/queries/paymentCollectionQueries.js";
import { walletQueries } from "../db/queries/walletQueries.js";
import { walletService } from "../services/walletService.js";
import type { WalletPayoutRequestStatus, WalletTopupStatus } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { setCache } from "../utils/httpCache.js";

function requireUser(req: Request) {
  if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  return req.authUser;
}

function requiredParam(value: unknown, name: string) {
  if (typeof value !== "string") {
    throw new AppError(`Route parameter ${name} is required.`, 400, "ROUTE_PARAM_REQUIRED");
  }

  return value;
}

export const walletController = {
  overview: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    const actor = requireUser(req);
    const overview = req.query.view === "summary"
      ? await walletService.getOverviewSummary(actor)
      : await walletService.getOverview(actor);
    res.json(ok(overview));
  },

  ledger: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok(await walletService.listLedgerEntries(requireUser(req), {
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      cursor: typeof req.query.cursor === "string" ? req.query.cursor : undefined
    })));
  },

  topups: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok(await walletService.listTopups(requireUser(req), {
      status: req.query.status as WalletTopupStatus | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      cursor: typeof req.query.cursor === "string" ? req.query.cursor : undefined
    })));
  },

  payoutRequests: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok(await walletService.listPayoutRequests(requireUser(req), {
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      cursor: typeof req.query.cursor === "string" ? req.query.cursor : undefined
    })));
  },

  submitTopup: async (req: Request, res: Response) => {
    const result = await walletService.submitTopup({
      actor: requireUser(req),
      amountMinor: req.body.amount_minor,
      collectionBankName: req.body.collection_bank_name,
      collectionAccountNumber: req.body.collection_account_number,
      collectionAccountName: req.body.collection_account_name,
      transferReference: req.body.transfer_reference,
      senderAccountName: req.body.sender_account_name,
      senderBankName: req.body.sender_bank_name,
      proofUrl: req.body.proof_url,
      proofNote: req.body.proof_note,
      metadata: req.body.metadata
    });

    res.status(201).json(ok(result));
  },

  requestPayout: async (req: Request, res: Response) => {
    const result = await walletService.requestPayout({
      actor: requireUser(req),
      amountMinor: req.body.amount_minor,
      payoutRecipientName: req.body.payout_recipient_name,
      payoutBankName: req.body.payout_bank_name,
      payoutAccountNumber: req.body.payout_account_number,
      payoutBankCode: req.body.payout_bank_code,
      payoutNote: req.body.payout_note,
      metadata: req.body.metadata
    });

    res.status(201).json(ok(result));
  },

  topupQueue: async (req: Request, res: Response) => {
    const topups = await walletQueries.listTopups({
      status: req.query.status as WalletTopupStatus | undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25
    });
    res.json(ok({ topups }));
  },

  reviewTopup: async (req: Request, res: Response) => {
    const result = await walletService.reviewTopup({
      topupId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      decision: req.body.decision,
      note: req.body.note
    });

    res.json(ok(result));
  },

  payoutQueue: async (req: Request, res: Response) => {
    const payoutRequests = await walletQueries.listPayoutRequests({
      status: req.query.status as WalletPayoutRequestStatus | undefined,
      limit: req.query.limit ? Number(req.query.limit) : 25
    });
    res.json(ok({ payout_requests: payoutRequests }));
  },

  reviewPayout: async (req: Request, res: Response) => {
    const result = await walletService.reviewPayout({
      payoutRequestId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      decision: req.body.decision,
      paymentReference: req.body.payment_reference,
      note: req.body.note
    });

    res.json(ok(result));
  },

  dashboard: async (req: Request, res: Response) => {
    const limit = req.query.limit ? Number(req.query.limit) : 25;
    const [
      pendingTopups,
      pendingPaymentIntents,
      pendingProviderTransactions,
      receivedWebhookEvents,
      suspiciousDuplicates,
      activeHolds,
      payoutRequests,
      recentLedgerEntries,
      roomTimeline,
      tournamentTimeline
    ] =
      await Promise.all([
        walletQueries.listTopups({ status: "submitted", limit }),
        paymentCollectionQueries.listPaymentIntents({ status: "submitted", limit }),
        paymentCollectionQueries.listProviderTransactions({ status: "submitted", limit }),
        paymentCollectionQueries.listWebhookEvents({ status: "received", limit }),
        walletQueries.listSuspiciousTopupGroups(20),
        walletQueries.listActiveHolds({ userId: req.query.user_id as string | undefined, limit }),
        walletQueries.listPayoutRequests({ status: "requested", limit }),
        walletQueries.listRecentLedgerEntries({ userId: req.query.user_id as string | undefined, limit }),
        typeof req.query.match_room_id === "string"
          ? walletQueries.listRoomFinancialTimeline(req.query.match_room_id)
          : Promise.resolve([]),
        typeof req.query.tournament_id === "string"
          ? walletQueries.listTournamentFinancialTimeline(req.query.tournament_id)
          : Promise.resolve([])
      ]);

    res.json(ok({
      pending_topups: pendingTopups,
      pending_payment_intents: pendingPaymentIntents,
      pending_provider_transactions: pendingProviderTransactions,
      received_webhook_events: receivedWebhookEvents,
      suspicious_duplicates: suspiciousDuplicates,
      active_holds: activeHolds,
      payout_requests: payoutRequests,
      recent_ledger_entries: recentLedgerEntries,
      room_financial_timeline: roomTimeline,
      tournament_financial_timeline: tournamentTimeline,
      guardrails: [
        "Client never decides balance.",
        "Client never decides entry amount.",
        "Client never credits wallet.",
        "Client never unlocks funds.",
        "Server uses database transactions for every money movement.",
        "Sensitive admin actions require step-up."
      ]
    }));
  }
};
