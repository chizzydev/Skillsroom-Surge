import { Router } from "express";
import { playerController } from "../controllers/playerController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { playerEngagementQuerySchema } from "../validators/playerValidator.js";

export const playerRouter = Router();

playerRouter.get("/home-summary", requireAuth, asyncHandler(playerController.homeSummary));
playerRouter.get(
  "/engagement",
  requireAuth,
  validateRequest({ query: playerEngagementQuerySchema }),
  asyncHandler(playerController.engagement)
);
