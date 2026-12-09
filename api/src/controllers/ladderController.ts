import type { Request, Response } from "express";
import { ladderService } from "../services/ladderService.js";
import type { LadderPeriod, LadderSnapshotStatus } from "../db/queries/engagementQueries.js";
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

export const ladderController = {
  listSnapshots: async (req: Request, res: Response) => {
    const snapshots = await ladderService.listSnapshots({
      period: req.query.period as LadderPeriod | undefined,
      status: req.query.status as LadderSnapshotStatus | undefined,
      limit: Number(req.query.limit ?? 20)
    });
    res.json(ok({ snapshots }));
  },

  snapshotDetail: async (req: Request, res: Response) => {
    res.json(ok(await ladderService.snapshotDetail(requiredParam(req.params.id, "id"))));
  },

  refreshSnapshot: async (req: Request, res: Response) => {
    const result = await ladderService.refreshSnapshot({
      actor: requireUser(req),
      period: req.body.period,
      gameSlug: req.body.game_slug,
      city: req.body.city,
      note: req.body.note
    });
    res.status(201).json(ok(result));
  },

  publishSnapshot: async (req: Request, res: Response) => {
    const snapshot = await ladderService.publishSnapshot({
      actor: requireUser(req),
      snapshotId: requiredParam(req.params.id, "id"),
      note: req.body.note
    });
    res.json(ok({ snapshot }));
  },

  resetSnapshot: async (req: Request, res: Response) => {
    const snapshot = await ladderService.resetSnapshot({
      actor: requireUser(req),
      snapshotId: requiredParam(req.params.id, "id"),
      reason: req.body.reason
    });
    res.json(ok({ snapshot }));
  },

  reviewEntry: async (req: Request, res: Response) => {
    const entry = await ladderService.reviewEntry({
      actor: requireUser(req),
      entryId: requiredParam(req.params.entryId, "entryId"),
      decision: req.body.decision,
      note: req.body.note
    });
    res.json(ok({ entry }));
  }
};
