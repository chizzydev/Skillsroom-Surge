import { Router } from "express";
import { fundingController } from "../controllers/fundingController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireAdminStepUp } from "../middleware/requireAdminStepUp.js";
import { requireAnyRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  fundingSubmissionParamsSchema,
  listFundingSubmissionsQuerySchema,
  reviewFundingSubmissionSchema
} from "../validators/fundingValidator.js";

export const adminFundingRouter = Router();

adminFundingRouter.get(
  "/submissions",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ query: listFundingSubmissionsQuerySchema }),
  asyncHandler(fundingController.queue)
);

adminFundingRouter.post(
  "/submissions/:id/review",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  requireAdminStepUp,
  validateRequest({ params: fundingSubmissionParamsSchema, body: reviewFundingSubmissionSchema }),
  asyncHandler(fundingController.review)
);
