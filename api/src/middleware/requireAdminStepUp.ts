import type { NextFunction, Request, Response } from "express";
import { verifyStepUpToken } from "../services/adminStepUpService.js";
import { AppError } from "../utils/AppError.js";

export function requireAdminStepUp(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.authUser) {
      throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
    }

    verifyStepUpToken(req.authUser, req.header("x-admin-step-up") || undefined);
    next();
  } catch (error) {
    next(error);
  }
}
