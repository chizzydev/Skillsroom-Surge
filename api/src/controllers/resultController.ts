import type { Request, Response } from "express";
import { resultReviewService } from "../services/resultReviewService.js";
import type { ResultClaimStatus, ResultReviewDecision } from "../types/domain.js";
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

export const resultController = {
  submitClaim: async (req: Request, res: Response) => {
    const claim = await resultReviewService.submitResultClaim({
      matchRoomId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      claimedWinnerParticipantId: req.body.claimed_winner_participant_id,
      scoreSummary: req.body.score_summary,
      note: req.body.note,
      evidence: req.body.evidence.map((item: Record<string, unknown>) => ({
        evidenceType: item.evidence_type,
        uri: item.uri,
        title: item.title,
        notes: item.notes
      }))
    });

    res.status(201).json(ok({ claim }));
  },

  roomResults: async (req: Request, res: Response) => {
    const overview = await resultReviewService.getRoomResults(requiredParam(req.params.id, "id"), requireUser(req));
    res.json(ok(overview));
  },

  respond: async (req: Request, res: Response) => {
    const response = await resultReviewService.respondToClaim({
      claimId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      response: req.body.response,
      note: req.body.note,
      evidence: req.body.evidence?.map((item: Record<string, unknown>) => ({
        evidenceType: item.evidence_type,
        uri: item.uri,
        title: item.title,
        notes: item.notes
      }))
    });

    res.status(201).json(ok({ response }));
  },

  queue: async (req: Request, res: Response) => {
    const claims = await resultReviewService.listResultQueue(
      req.query.status as ResultClaimStatus | undefined,
      Number(req.query.limit ?? 25)
    );
    res.json(ok({ claims }));
  },

  review: async (req: Request, res: Response) => {
    const claim = await resultReviewService.reviewClaim({
      claimId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      decision: req.body.decision as ResultReviewDecision,
      note: req.body.note
    });

    res.json(ok({ claim }));
  },

  requestMoreProof: async (req: Request, res: Response) => {
    const proofRequest = await resultReviewService.requestMoreProof({
      claimId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      target: req.body.target,
      message: req.body.message
    });

    res.status(201).json(ok({ proof_request: proofRequest }));
  },

  respondToProofRequest: async (req: Request, res: Response) => {
    const response = await resultReviewService.respondToProofRequest({
      proofRequestId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      note: req.body.note,
      evidence: req.body.evidence.map((item: Record<string, unknown>) => ({
        evidenceType: item.evidence_type,
        uri: item.uri,
        title: item.title,
        notes: item.notes
      }))
    });

    res.status(201).json(ok({ response }));
  }
};
