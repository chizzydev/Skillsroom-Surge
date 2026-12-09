import type { Request, Response } from "express";
import { riskService } from "../services/riskService.js";
import type { RoomHoldStatus, UserRiskFlag } from "../types/domain.js";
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

export const riskController = {
  dashboard: async (_req: Request, res: Response) => {
    res.json(ok(await riskService.dashboard()));
  },

  createRiskFlag: async (req: Request, res: Response) => {
    const flag = await riskService.createRiskFlag({
      actor: requireUser(req),
      userId: req.body.user_id,
      flagType: req.body.flag_type,
      severity: req.body.severity,
      summary: req.body.summary
    });
    res.status(201).json(ok({ flag }));
  },

  updateRiskFlag: async (req: Request, res: Response) => {
    const flag = await riskService.updateRiskFlagStatus(
      requiredParam(req.params.id, "id"),
      req.body.status,
      requireUser(req)
    );
    res.json(ok({ flag }));
  },

  riskFlags: async (req: Request, res: Response) => {
    const flags = await riskService.listRiskFlags(req.query.status as UserRiskFlag["status"] | undefined);
    res.json(ok({ flags }));
  },

  createModerationAction: async (req: Request, res: Response) => {
    const action = await riskService.createModerationAction({
      actor: requireUser(req),
      targetUserId: req.body.target_user_id,
      matchRoomId: req.body.match_room_id,
      riskFlagId: req.body.risk_flag_id,
      actionType: req.body.action_type,
      severity: req.body.severity,
      summary: req.body.summary,
      expiresAt: req.body.expires_at ? new Date(req.body.expires_at) : undefined
    });
    res.status(201).json(ok({ action }));
  },

  moderationActions: async (_req: Request, res: Response) => {
    const actions = await riskService.listModerationActions();
    res.json(ok({ actions }));
  },

  createRoomHold: async (req: Request, res: Response) => {
    const hold = await riskService.createRoomHold({
      actor: requireUser(req),
      matchRoomId: req.body.match_room_id,
      reason: req.body.reason,
      severity: req.body.severity
    });
    res.status(201).json(ok({ hold }));
  },

  releaseRoomHold: async (req: Request, res: Response) => {
    const hold = await riskService.releaseRoomHold(
      requiredParam(req.params.id, "id"),
      requireUser(req),
      req.body.release_note
    );
    res.json(ok({ hold }));
  },

  roomHolds: async (req: Request, res: Response) => {
    const holds = await riskService.listRoomHolds(req.query.status as RoomHoldStatus | undefined);
    res.json(ok({ holds }));
  }
};
