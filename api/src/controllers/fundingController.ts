import type { Request, Response } from "express";
import { manualFundingService } from "../services/manualFundingService.js";
import type { ManualFundingSubmissionStatus } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";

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

export const fundingController = {
  submitForRoom: async (req: Request, res: Response) => {
    const submission = await manualFundingService.submitFunding({
      matchRoomId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      amountMinor: req.body.amount_minor,
      collectionBankName: req.body.collection_bank_name,
      collectionAccountNumber: req.body.collection_account_number,
      collectionAccountName: req.body.collection_account_name,
      transferReference: req.body.transfer_reference,
      senderAccountName: req.body.sender_account_name,
      senderBankName: req.body.sender_bank_name,
      payoutRecipientName: req.body.payout_recipient_name,
      payoutBankName: req.body.payout_bank_name,
      payoutAccountNumber: req.body.payout_account_number,
      payoutBankCode: req.body.payout_bank_code,
      payoutNote: req.body.payout_note,
      proofUrl: req.body.proof_url,
      proofNote: req.body.proof_note
    });

    res.status(201).json(ok({ submission }));
  },

  payWithBalance: async (req: Request, res: Response) => {
    const result = await manualFundingService.payWithBalance({
      matchRoomId: requiredParam(req.params.id, "id"),
      actor: requireUser(req)
    });

    res.status(201).json(ok(result));
  },

  roomFunding: async (req: Request, res: Response) => {
    const overview = await manualFundingService.getRoomFunding(requiredParam(req.params.id, "id"), requireUser(req));
    res.json(ok(overview));
  },

  queue: async (req: Request, res: Response) => {
    const submissions = await manualFundingService.listFundingQueue(
      req.query.status as ManualFundingSubmissionStatus | undefined,
      Number(req.query.limit ?? 25)
    );
    res.json(ok({ submissions }));
  },

  review: async (req: Request, res: Response) => {
    const submission = await manualFundingService.reviewFunding({
      submissionId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      decision: req.body.decision,
      note: req.body.note
    });

    res.json(ok({ submission }));
  }
};
