import { Router } from "express";
import { profileController } from "../controllers/profileController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireAnyRole, requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import {
  adminGameAccountQuerySchema,
  gameAccountParamsSchema,
  reviewGameAccountSchema,
  upsertGameAccountSchema,
  upsertPayoutProfileSchema,
  upsertProfileSchema,
  userIdParamsSchema
} from "../validators/profileValidator.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const profilesRouter = Router();

profilesRouter.get("/me", requireAuth, asyncHandler(profileController.me));
profilesRouter.get("/me/game-accounts", requireAuth, asyncHandler(profileController.meGameAccounts));
profilesRouter.get("/me/payout-profile", requireAuth, asyncHandler(profileController.mePayoutProfile));
profilesRouter.get("/me/settlements", requireAuth, asyncHandler(profileController.meSettlementHistory));
profilesRouter.get(
  "/trust/:userId",
  requireAuth,
  validateRequest({ params: userIdParamsSchema }),
  asyncHandler(profileController.trustSummary)
);
profilesRouter.put(
  "/me",
  requireAuth,
  validateRequest({ body: upsertProfileSchema }),
  asyncHandler(profileController.upsertProfile)
);
profilesRouter.post(
  "/me/game-accounts",
  requireAuth,
  validateRequest({ body: upsertGameAccountSchema }),
  asyncHandler(profileController.upsertGameAccount)
);
profilesRouter.put(
  "/me/payout-profile",
  requireAuth,
  validateRequest({ body: upsertPayoutProfileSchema }),
  asyncHandler(profileController.upsertPayoutProfile)
);
profilesRouter.get(
  "/admin/game-accounts",
  requireAuth,
  requireRole("support"),
  validateRequest({ query: adminGameAccountQuerySchema }),
  asyncHandler(profileController.adminGameAccounts)
);
profilesRouter.patch(
  "/admin/game-accounts/:accountId",
  requireAuth,
  requireAnyRole(["moderator", "admin", "owner"]),
  validateRequest({ params: gameAccountParamsSchema, body: reviewGameAccountSchema }),
  asyncHandler(profileController.reviewGameAccount)
);
profilesRouter.get(
  "/admin/:userId",
  requireAuth,
  requireRole("support"),
  validateRequest({ params: userIdParamsSchema }),
  asyncHandler(profileController.adminShow)
);
