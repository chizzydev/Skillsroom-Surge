import { Router } from "express";
import { analyticsController } from "../controllers/analyticsController.js";
import { optionalAuth, requireAuth } from "../middleware/requireAuth.js";
import { requireAnyRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  analyticsExcludedUserParamsSchema,
  analyticsSummaryQuerySchema,
  analyticsUserSearchQuerySchema,
  excludeAnalyticsUserSchema,
  trackAnalyticsEventSchema,
  updateAnalyticsSettingsSchema
} from "../validators/analyticsValidator.js";

export const analyticsRouter = Router();
export const adminAnalyticsRouter = Router();

analyticsRouter.post(
  "/events",
  optionalAuth,
  validateRequest({ body: trackAnalyticsEventSchema }),
  asyncHandler(analyticsController.trackEvent)
);

adminAnalyticsRouter.get(
  "/summary",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ query: analyticsSummaryQuerySchema }),
  asyncHandler(analyticsController.adminSummary)
);

adminAnalyticsRouter.get(
  "/users/search",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ query: analyticsUserSearchQuerySchema }),
  asyncHandler(analyticsController.searchUsers)
);

adminAnalyticsRouter.patch(
  "/settings",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ body: updateAnalyticsSettingsSchema }),
  asyncHandler(analyticsController.updateSettings)
);

adminAnalyticsRouter.post(
  "/excluded-users",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ body: excludeAnalyticsUserSchema }),
  asyncHandler(analyticsController.excludeUser)
);

adminAnalyticsRouter.delete(
  "/excluded-users/:userId",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ params: analyticsExcludedUserParamsSchema }),
  asyncHandler(analyticsController.removeExcludedUser)
);
