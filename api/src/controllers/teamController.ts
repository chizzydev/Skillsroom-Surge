import type { Request, Response } from "express";
import { teamService } from "../services/teamService.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { buildRequestContext } from "../utils/requestMeta.js";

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

export const teamController = {
  members: async (req: Request, res: Response) => {
    const members = await teamService.listMembers(requireUser(req));
    res.json(ok({ members }));
  },

  updateRole: async (req: Request, res: Response) => {
    const members = await teamService.updateRole({
      actor: requireUser(req),
      userId: requiredParam(req.params.userId, "userId"),
      role: req.body.role,
      note: req.body.note,
      context: buildRequestContext(req)
    });
    res.json(ok({ members }));
  },

  retireTestAccount: async (req: Request, res: Response) => {
    const members = await teamService.retireTestAccount({
      actor: requireUser(req),
      userId: requiredParam(req.params.userId, "userId"),
      reason: req.body.reason,
      context: buildRequestContext(req)
    });
    res.json(ok({ members }));
  }
};
