import { Router } from "express";
import { ladderController } from "../controllers/ladderController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  ladderSnapshotEntryParamsSchema,
  ladderSnapshotParamsSchema,
  ladderSnapshotQuerySchema,
  publishLadderSnapshotSchema,
  refreshLadderSnapshotSchema,
  resetLadderSnapshotSchema,
  reviewLadderEntrySchema
} from "../validators/ladderValidator.js";

export const adminLaddersRouter = Router();

adminLaddersRouter.get(
  "/snapshots",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ query: ladderSnapshotQuerySchema }),
  asyncHandler(ladderController.listSnapshots)
);

adminLaddersRouter.get(
  "/snapshots/:id",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: ladderSnapshotParamsSchema }),
  asyncHandler(ladderController.snapshotDetail)
);

adminLaddersRouter.post(
  "/snapshots/refresh",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ body: refreshLadderSnapshotSchema }),
  asyncHandler(ladderController.refreshSnapshot)
);

adminLaddersRouter.post(
  "/snapshots/:id/publish",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: ladderSnapshotParamsSchema, body: publishLadderSnapshotSchema }),
  asyncHandler(ladderController.publishSnapshot)
);

adminLaddersRouter.post(
  "/snapshots/:id/reset",
  requireAuth,
  requireRole("admin"),
  validateRequest({ params: ladderSnapshotParamsSchema, body: resetLadderSnapshotSchema }),
  asyncHandler(ladderController.resetSnapshot)
);

adminLaddersRouter.post(
  "/entries/:entryId/review",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: ladderSnapshotEntryParamsSchema, body: reviewLadderEntrySchema }),
  asyncHandler(ladderController.reviewEntry)
);
