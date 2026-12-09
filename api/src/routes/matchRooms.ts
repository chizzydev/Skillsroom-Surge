import { Router } from "express";
import { fundingController } from "../controllers/fundingController.js";
import { matchRoomController } from "../controllers/matchRoomController.js";
import { resultController } from "../controllers/resultController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import {
  createMatchChallengeSchema,
  createMatchRoomSchema,
  listMatchChallengesQuerySchema,
  matchRoomDetailQuerySchema,
  matchChallengeParamsSchema,
  joinMatchRoomSchema,
  listMatchRoomsQuerySchema,
  matchRoomParamsSchema,
  transitionMatchRoomSchema
} from "../validators/matchRoomValidator.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { payRoomWithBalanceSchema, submitManualFundingSchema } from "../validators/fundingValidator.js";
import {
  respondToResultClaimSchema,
  respondToResultProofRequestSchema,
  resultClaimParamsSchema,
  resultProofRequestParamsSchema,
  submitResultClaimSchema
} from "../validators/resultValidator.js";

export const matchRoomsRouter = Router();

matchRoomsRouter.get(
  "/",
  requireAuth,
  validateRequest({ query: listMatchRoomsQuerySchema }),
  asyncHandler(matchRoomController.list)
);

matchRoomsRouter.get(
  "/status-counts",
  requireAuth,
  asyncHandler(matchRoomController.statusCounts)
);

matchRoomsRouter.get(
  "/challenges",
  requireAuth,
  validateRequest({ query: listMatchChallengesQuerySchema }),
  asyncHandler(matchRoomController.listChallenges)
);

matchRoomsRouter.post(
  "/challenges",
  requireAuth,
  validateRequest({ body: createMatchChallengeSchema }),
  asyncHandler(matchRoomController.createChallenge)
);

matchRoomsRouter.post(
  "/challenges/:challengeId/accept",
  requireAuth,
  validateRequest({ params: matchChallengeParamsSchema }),
  asyncHandler(matchRoomController.acceptChallenge)
);

matchRoomsRouter.post(
  "/",
  requireAuth,
  validateRequest({ body: createMatchRoomSchema }),
  asyncHandler(matchRoomController.create)
);

matchRoomsRouter.post(
  "/join",
  requireAuth,
  validateRequest({ body: joinMatchRoomSchema }),
  asyncHandler(matchRoomController.join)
);

matchRoomsRouter.get(
  "/:id/timeline",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema }),
  asyncHandler(matchRoomController.timeline)
);

matchRoomsRouter.get(
  "/:id",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema, query: matchRoomDetailQuerySchema }),
  asyncHandler(matchRoomController.summary)
);

matchRoomsRouter.post(
  "/:id/tournament-check-in",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema }),
  asyncHandler(matchRoomController.tournamentCheckIn)
);

matchRoomsRouter.post(
  "/:id/start-play",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema }),
  asyncHandler(matchRoomController.startPlay)
);

matchRoomsRouter.get(
  "/:id/funding",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema }),
  asyncHandler(fundingController.roomFunding)
);

matchRoomsRouter.post(
  "/:id/funding-submissions",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema, body: submitManualFundingSchema }),
  asyncHandler(fundingController.submitForRoom)
);

matchRoomsRouter.post(
  "/:id/balance-funding",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema, body: payRoomWithBalanceSchema }),
  asyncHandler(fundingController.payWithBalance)
);

matchRoomsRouter.get(
  "/:id/results",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema }),
  asyncHandler(resultController.roomResults)
);

matchRoomsRouter.post(
  "/:id/result-claims",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema, body: submitResultClaimSchema }),
  asyncHandler(resultController.submitClaim)
);

matchRoomsRouter.post(
  "/result-claims/:id/responses",
  requireAuth,
  validateRequest({ params: resultClaimParamsSchema, body: respondToResultClaimSchema }),
  asyncHandler(resultController.respond)
);

matchRoomsRouter.post(
  "/result-proof-requests/:id/responses",
  requireAuth,
  validateRequest({ params: resultProofRequestParamsSchema, body: respondToResultProofRequestSchema }),
  asyncHandler(resultController.respondToProofRequest)
);

matchRoomsRouter.post(
  "/:id/open",
  requireAuth,
  validateRequest({ params: matchRoomParamsSchema }),
  asyncHandler(matchRoomController.open)
);

matchRoomsRouter.post(
  "/:id/transitions",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: matchRoomParamsSchema, body: transitionMatchRoomSchema }),
  asyncHandler(matchRoomController.transition)
);
