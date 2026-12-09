import { Router } from "express";
import { streamingAccountController } from "../controllers/streamingAccountController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  assignTournamentStreamerSchema,
  completeStreamingOauthSchema,
  manualStreamingAccountSchema,
  startStreamingOauthSchema,
  streamingAccountParamsSchema,
  tournamentStreamerParamsSchema
} from "../validators/streamingAccountValidator.js";

export const streamingAccountsRouter = Router();

streamingAccountsRouter.get("/accounts", requireAuth, asyncHandler(streamingAccountController.mine));

streamingAccountsRouter.post(
  "/oauth/start",
  requireAuth,
  validateRequest({ body: startStreamingOauthSchema }),
  asyncHandler(streamingAccountController.startOauth)
);

streamingAccountsRouter.post(
  "/oauth/complete",
  validateRequest({ body: completeStreamingOauthSchema }),
  asyncHandler(streamingAccountController.completeOauth)
);

streamingAccountsRouter.post(
  "/accounts/manual",
  requireAuth,
  validateRequest({ body: manualStreamingAccountSchema }),
  asyncHandler(streamingAccountController.connectManual)
);

streamingAccountsRouter.post(
  "/accounts/:accountId/sync",
  requireAuth,
  validateRequest({ params: streamingAccountParamsSchema }),
  asyncHandler(streamingAccountController.sync)
);

streamingAccountsRouter.delete(
  "/accounts/:accountId",
  requireAuth,
  validateRequest({ params: streamingAccountParamsSchema }),
  asyncHandler(streamingAccountController.disconnect)
);

streamingAccountsRouter.get(
  "/tournaments/:tournamentId/streamers",
  validateRequest({ params: tournamentStreamerParamsSchema }),
  asyncHandler(streamingAccountController.tournamentStreamers)
);

streamingAccountsRouter.post(
  "/tournaments/:tournamentId/streamers",
  requireAuth,
  validateRequest({ params: tournamentStreamerParamsSchema, body: assignTournamentStreamerSchema }),
  asyncHandler(streamingAccountController.assignTournamentStreamer)
);
