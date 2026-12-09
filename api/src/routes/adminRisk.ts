import { Router } from "express";
import { riskController } from "../controllers/riskController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireAdminStepUp } from "../middleware/requireAdminStepUp.js";
import { requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  createModerationActionSchema,
  createRiskFlagSchema,
  createRoomHoldSchema,
  releaseRoomHoldSchema,
  riskFlagParamsSchema,
  riskQueueQuerySchema,
  roomHoldParamsSchema,
  roomHoldQueueQuerySchema,
  updateRiskFlagStatusSchema
} from "../validators/riskValidator.js";

export const adminRiskRouter = Router();

adminRiskRouter.get("/dashboard", requireAuth, requireRole("support"), asyncHandler(riskController.dashboard));

adminRiskRouter.get(
  "/flags",
  requireAuth,
  requireRole("support"),
  validateRequest({ query: riskQueueQuerySchema }),
  asyncHandler(riskController.riskFlags)
);

adminRiskRouter.post(
  "/flags",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ body: createRiskFlagSchema }),
  asyncHandler(riskController.createRiskFlag)
);

adminRiskRouter.patch(
  "/flags/:id",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: riskFlagParamsSchema, body: updateRiskFlagStatusSchema }),
  asyncHandler(riskController.updateRiskFlag)
);

adminRiskRouter.get("/actions", requireAuth, requireRole("support"), asyncHandler(riskController.moderationActions));

adminRiskRouter.post(
  "/actions",
  requireAuth,
  requireRole("admin"),
  requireAdminStepUp,
  validateRequest({ body: createModerationActionSchema }),
  asyncHandler(riskController.createModerationAction)
);

adminRiskRouter.get(
  "/room-holds",
  requireAuth,
  requireRole("support"),
  validateRequest({ query: roomHoldQueueQuerySchema }),
  asyncHandler(riskController.roomHolds)
);

adminRiskRouter.post(
  "/room-holds",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ body: createRoomHoldSchema }),
  asyncHandler(riskController.createRoomHold)
);

adminRiskRouter.post(
  "/room-holds/:id/release",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: roomHoldParamsSchema, body: releaseRoomHoldSchema }),
  asyncHandler(riskController.releaseRoomHold)
);
