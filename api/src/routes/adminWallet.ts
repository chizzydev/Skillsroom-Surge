import { Router } from "express";
import { walletController } from "../controllers/walletController.js";
import { requireAdminStepUp } from "../middleware/requireAdminStepUp.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireAnyRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  listWalletPayoutsQuerySchema,
  listWalletTopupsQuerySchema,
  reviewWalletPayoutSchema,
  reviewWalletTopupSchema,
  walletDashboardQuerySchema,
  walletPayoutParamsSchema,
  walletTopupParamsSchema
} from "../validators/walletValidator.js";

export const adminWalletRouter = Router();

adminWalletRouter.get(
  "/dashboard",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ query: walletDashboardQuerySchema }),
  asyncHandler(walletController.dashboard)
);

adminWalletRouter.get(
  "/topups",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ query: listWalletTopupsQuerySchema }),
  asyncHandler(walletController.topupQueue)
);

adminWalletRouter.post(
  "/topups/:id/review",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  requireAdminStepUp,
  validateRequest({ params: walletTopupParamsSchema, body: reviewWalletTopupSchema }),
  asyncHandler(walletController.reviewTopup)
);

adminWalletRouter.get(
  "/payout-requests",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  validateRequest({ query: listWalletPayoutsQuerySchema }),
  asyncHandler(walletController.payoutQueue)
);

adminWalletRouter.post(
  "/payout-requests/:id/review",
  requireAuth,
  requireAnyRole(["admin", "owner"]),
  requireAdminStepUp,
  validateRequest({ params: walletPayoutParamsSchema, body: reviewWalletPayoutSchema }),
  asyncHandler(walletController.reviewPayout)
);
