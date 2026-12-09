import express, { Router } from "express";
import { evidenceAuditController } from "../controllers/evidenceAuditController.js";
import { evidenceUploadController } from "../controllers/evidenceUploadController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { evidenceAccessAuditSchema, evidenceAuditQuerySchema } from "../validators/evidenceAuditValidator.js";
import { evidenceFileParamsSchema, evidenceUploadParamsSchema, initiateEvidenceUploadSchema } from "../validators/evidenceUploadValidator.js";

export const evidenceAuditRouter = Router();

evidenceAuditRouter.post(
  "/access-events",
  requireAuth,
  validateRequest({ body: evidenceAccessAuditSchema }),
  asyncHandler(evidenceAuditController.recordAccess)
);

evidenceAuditRouter.get(
  "/access-events",
  requireAuth,
  requireRole("support"),
  validateRequest({ query: evidenceAuditQuerySchema }),
  asyncHandler(evidenceAuditController.listAccessEvents)
);

evidenceAuditRouter.get(
  "/files/:fileName",
  requireAuth,
  validateRequest({ params: evidenceFileParamsSchema }),
  asyncHandler(evidenceUploadController.readFile)
);

evidenceAuditRouter.post(
  "/uploads",
  requireAuth,
  validateRequest({ body: initiateEvidenceUploadSchema }),
  asyncHandler(evidenceUploadController.initiate)
);

evidenceAuditRouter.put(
  "/uploads/:uploadId/content",
  requireAuth,
  express.raw({ type: "application/octet-stream", limit: "80mb" }),
  validateRequest({ params: evidenceUploadParamsSchema }),
  asyncHandler(evidenceUploadController.storeContent)
);

evidenceAuditRouter.post(
  "/uploads/:uploadId/complete",
  requireAuth,
  validateRequest({ params: evidenceUploadParamsSchema }),
  asyncHandler(evidenceUploadController.complete)
);
