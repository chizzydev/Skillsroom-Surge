import type { Request, Response } from "express";
import { settlementService } from "../services/settlementService.js";
import { tournamentService } from "../services/tournamentService.js";
import type {
  PayoutStatus,
  RefundStatus,
  SettlementStatus,
  TournamentPayoutStatus,
  TournamentRefundStatus,
  TournamentSettlementStatus
} from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { logger } from "../utils/logger.js";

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

export const settlementController = {
  reserveSettlement: async (req: Request, res: Response) => {
    const result = await settlementService.reserveSettlement({
      matchRoomId: req.body.match_room_id,
      actor: requireUser(req),
      notes: req.body.notes
    });
    res.status(201).json(ok(result));
  },

  completePayout: async (req: Request, res: Response) => {
    const payoutId = requiredParam(req.params.id, "id");
    const actor = requireUser(req);
    try {
      const result = await settlementService.completePayout({
        payoutId,
        actor,
        payoutReference: req.body.payout_reference,
        completionProofUrl: req.body.completion_proof_url
      });
      res.json(ok(result));
    } catch (error) {
      logger.warn(
        {
          err: error,
          requestId: req.requestId,
          payoutId,
          actorUserId: actor.id,
          hasCompletionProofUrl: Boolean(req.body.completion_proof_url),
          hasPayoutReference: Boolean(req.body.payout_reference)
        },
        "Manual payout completion failed"
      );
      throw error;
    }
  },

  updatePayoutInstructions: async (req: Request, res: Response) => {
    const payout = await settlementService.updatePayoutInstructions({
      payoutId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      recipientName: req.body.recipient_name,
      bankName: req.body.bank_name,
      accountNumber: req.body.account_number,
      bankCode: req.body.bank_code,
      payoutNote: req.body.payout_note,
      useFallback: req.body.use_fallback
    });
    res.json(ok({ payout }));
  },

  reserveRefunds: async (req: Request, res: Response) => {
    const result = await settlementService.reserveRefunds({
      matchRoomId: req.body.match_room_id,
      actor: requireUser(req),
      reason: req.body.reason
    });
    res.status(201).json(ok(result));
  },

  completeRefund: async (req: Request, res: Response) => {
    const refundId = requiredParam(req.params.id, "id");
    const actor = requireUser(req);
    try {
      const refund = await settlementService.completeRefund({
        refundId,
        actor,
        refundReference: req.body.refund_reference,
        completionProofUrl: req.body.completion_proof_url
      });
      res.json(ok({ refund }));
    } catch (error) {
      logger.warn(
        {
          err: error,
          requestId: req.requestId,
          refundId,
          actorUserId: actor.id,
          hasCompletionProofUrl: Boolean(req.body.completion_proof_url),
          hasRefundReference: Boolean(req.body.refund_reference)
        },
        "Manual refund completion failed"
      );
      throw error;
    }
  },

  updateRefundInstructions: async (req: Request, res: Response) => {
    const refund = await settlementService.updateRefundInstructions({
      refundId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      recipientName: req.body.recipient_name,
      bankName: req.body.bank_name,
      accountNumber: req.body.account_number,
      bankCode: req.body.bank_code,
      payoutNote: req.body.payout_note,
      useFallback: req.body.use_fallback
    });
    res.json(ok({ refund }));
  },

  settlements: async (req: Request, res: Response) => {
    try {
      const settlements = await settlementService.listSettlements(
        req.query.status as SettlementStatus | undefined,
        Number(req.query.limit ?? 25)
      );
      res.json(ok({ settlements }));
    } catch (error) {
      logger.warn({ err: error, requestId: req.requestId, status: req.query.status }, "Settlement queue load failed");
      throw error;
    }
  },

  payouts: async (req: Request, res: Response) => {
    try {
      const payouts = await settlementService.listPayouts(
        req.query.status as PayoutStatus | undefined,
        Number(req.query.limit ?? 25)
      );
      res.json(ok({ payouts }));
    } catch (error) {
      logger.warn({ err: error, requestId: req.requestId, status: req.query.status }, "Payout queue load failed");
      throw error;
    }
  },

  refunds: async (req: Request, res: Response) => {
    try {
      const refunds = await settlementService.listRefunds(
        req.query.status as RefundStatus | undefined,
        Number(req.query.limit ?? 25)
      );
      res.json(ok({ refunds }));
    } catch (error) {
      logger.warn({ err: error, requestId: req.requestId, status: req.query.status }, "Refund queue load failed");
      throw error;
    }
  },

  tournamentSettlements: async (req: Request, res: Response) => {
    try {
      const settlements = await tournamentService.listSettlements(
        req.query.status as TournamentSettlementStatus | undefined,
        Number(req.query.limit ?? 25)
      );
      res.json(ok({ settlements }));
    } catch (error) {
      logger.warn({ err: error, requestId: req.requestId, status: req.query.status }, "Tournament settlement queue load failed");
      throw error;
    }
  },

  tournamentPayouts: async (req: Request, res: Response) => {
    try {
      const payouts = await tournamentService.listPayouts(
        req.query.status as TournamentPayoutStatus | undefined,
        Number(req.query.limit ?? 25)
      );
      res.json(ok({ payouts }));
    } catch (error) {
      logger.warn({ err: error, requestId: req.requestId, status: req.query.status }, "Tournament payout queue load failed");
      throw error;
    }
  },

  completeTournamentPayout: async (req: Request, res: Response) => {
    const payoutId = requiredParam(req.params.id, "id");
    const actor = requireUser(req);
    try {
      const result = await tournamentService.completePayout({
        payoutId,
        actor,
        payoutReference: req.body.payout_reference,
        completionProofUrl: req.body.completion_proof_url
      });
      res.json(ok(result));
    } catch (error) {
      logger.warn(
        {
          err: error,
          requestId: req.requestId,
          payoutId,
          actorUserId: actor.id,
          hasCompletionProofUrl: Boolean(req.body.completion_proof_url),
          hasPayoutReference: Boolean(req.body.payout_reference)
        },
        "Tournament manual payout completion failed"
      );
      throw error;
    }
  },

  updateTournamentPayoutInstructions: async (req: Request, res: Response) => {
    const payout = await tournamentService.updatePayoutInstructions({
      payoutId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      recipientName: req.body.recipient_name,
      bankName: req.body.bank_name,
      accountNumber: req.body.account_number,
      bankCode: req.body.bank_code,
      payoutNote: req.body.payout_note,
      useFallback: req.body.use_fallback
    });
    res.json(ok({ payout }));
  },

  tournamentRefunds: async (req: Request, res: Response) => {
    try {
      const refunds = await tournamentService.listRefunds(
        req.query.status as TournamentRefundStatus | undefined,
        Number(req.query.limit ?? 25)
      );
      res.json(ok({ refunds }));
    } catch (error) {
      logger.warn({ err: error, requestId: req.requestId, status: req.query.status }, "Tournament refund queue load failed");
      throw error;
    }
  },

  completeTournamentRefund: async (req: Request, res: Response) => {
    const refundId = requiredParam(req.params.id, "id");
    const actor = requireUser(req);
    try {
      const result = await tournamentService.completeRefund({
        refundId,
        actor,
        refundReference: req.body.refund_reference,
        completionProofUrl: req.body.completion_proof_url
      });
      res.json(ok(result));
    } catch (error) {
      logger.warn(
        {
          err: error,
          requestId: req.requestId,
          refundId,
          actorUserId: actor.id,
          hasCompletionProofUrl: Boolean(req.body.completion_proof_url),
          hasRefundReference: Boolean(req.body.refund_reference)
        },
        "Tournament manual refund completion failed"
      );
      throw error;
    }
  },

  updateTournamentRefundInstructions: async (req: Request, res: Response) => {
    const refund = await tournamentService.updateRefundInstructions({
      refundId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      recipientName: req.body.recipient_name,
      bankName: req.body.bank_name,
      accountNumber: req.body.account_number,
      bankCode: req.body.bank_code,
      payoutNote: req.body.payout_note,
      useFallback: req.body.use_fallback
    });
    res.json(ok({ refund }));
  }
};
