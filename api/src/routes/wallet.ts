import { Router } from "express";
import { walletController } from "../controllers/walletController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { requestWalletPayoutSchema, submitWalletTopupSchema } from "../validators/walletValidator.js";

export const walletRouter = Router();

walletRouter.get("/", requireAuth, asyncHandler(walletController.overview));
walletRouter.get("/ledger", requireAuth, asyncHandler(walletController.ledger));
walletRouter.get("/topups", requireAuth, asyncHandler(walletController.topups));
walletRouter.get("/payout-requests", requireAuth, asyncHandler(walletController.payoutRequests));

walletRouter.post(
  "/topups",
  requireAuth,
  validateRequest({ body: submitWalletTopupSchema }),
  asyncHandler(walletController.submitTopup)
);

walletRouter.post(
  "/payout-requests",
  requireAuth,
  validateRequest({ body: requestWalletPayoutSchema }),
  asyncHandler(walletController.requestPayout)
);
