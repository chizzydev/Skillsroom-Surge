import { Router } from "express";
import { tournamentController } from "../controllers/tournamentController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireAdminStepUp } from "../middleware/requireAdminStepUp.js";
import {
  tournamentAdminMutationLimiter,
  tournamentMoneyMutationLimiter,
  tournamentPlayerMutationLimiter
} from "../middleware/rateLimiter.js";
import { requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  applyTournamentCumulativeScoresSchema,
  createTournamentSchema,
  generateTournamentStructureSchema,
  grantTournamentHostSchema,
  linkTournamentMatchRoomsSchema,
  listTournamentsQuerySchema,
  listTournamentContributionsQuerySchema,
  payTournamentEntryWithBalanceSchema,
  registerTournamentSchema,
  reserveTournamentRefundsSchema,
  reserveTournamentSettlementSchema,
  reviewTournamentMatchResultSchema,
  reviewTournamentContributionSchema,
  seedTournamentSchema,
  submitTournamentContributionSchema,
  tournamentDetailQuerySchema,
  tournamentSliceQuerySchema,
  tournamentContributionParamsSchema,
  tournamentMatchParamsSchema,
  tournamentParamsSchema,
  transitionTournamentSchema,
  updateTournamentHostEventSchema
} from "../validators/tournamentValidator.js";

export const tournamentsRouter = Router();

tournamentsRouter.get(
  "/",
  requireAuth,
  validateRequest({ query: listTournamentsQuerySchema }),
  asyncHandler(tournamentController.list)
);

tournamentsRouter.post(
  "/",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("moderator"),
  validateRequest({ body: createTournamentSchema }),
  asyncHandler(tournamentController.create)
);

tournamentsRouter.get(
  "/:id",
  requireAuth,
  validateRequest({ params: tournamentParamsSchema, query: tournamentDetailQuerySchema }),
  asyncHandler(tournamentController.detail)
);

tournamentsRouter.get(
  "/:id/entrants",
  requireAuth,
  validateRequest({ params: tournamentParamsSchema, query: tournamentSliceQuerySchema }),
  asyncHandler(tournamentController.entrants)
);

tournamentsRouter.get(
  "/:id/bracket",
  requireAuth,
  validateRequest({ params: tournamentParamsSchema, query: tournamentSliceQuerySchema }),
  asyncHandler(tournamentController.bracket)
);

tournamentsRouter.get(
  "/:id/funding",
  requireAuth,
  validateRequest({ params: tournamentParamsSchema, query: tournamentSliceQuerySchema }),
  asyncHandler(tournamentController.funding)
);

tournamentsRouter.get(
  "/:id/result-reviews",
  requireAuth,
  validateRequest({ params: tournamentParamsSchema }),
  asyncHandler(tournamentController.resultReviews)
);

tournamentsRouter.get(
  "/:id/activity",
  requireAuth,
  validateRequest({ params: tournamentParamsSchema }),
  asyncHandler(tournamentController.activity)
);

tournamentsRouter.get(
  "/:id/hosts",
  requireAuth,
  validateRequest({ params: tournamentParamsSchema }),
  asyncHandler(tournamentController.listHosts)
);

tournamentsRouter.post(
  "/:id/hosts",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireAdminStepUp,
  validateRequest({ params: tournamentParamsSchema, body: grantTournamentHostSchema }),
  asyncHandler(tournamentController.grantHost)
);

tournamentsRouter.patch(
  "/:id/host-event",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireAdminStepUp,
  validateRequest({ params: tournamentParamsSchema, body: updateTournamentHostEventSchema }),
  asyncHandler(tournamentController.updateHostEvent)
);

tournamentsRouter.post(
  "/:id/register",
  tournamentPlayerMutationLimiter,
  requireAuth,
  validateRequest({ params: tournamentParamsSchema, body: registerTournamentSchema }),
  asyncHandler(tournamentController.register)
);

tournamentsRouter.post(
  "/:id/check-in",
  tournamentPlayerMutationLimiter,
  requireAuth,
  validateRequest({ params: tournamentParamsSchema }),
  asyncHandler(tournamentController.checkIn)
);

tournamentsRouter.post(
  "/:id/contributions",
  tournamentMoneyMutationLimiter,
  requireAuth,
  validateRequest({ params: tournamentParamsSchema, body: submitTournamentContributionSchema }),
  asyncHandler(tournamentController.submitContribution)
);

tournamentsRouter.post(
  "/:id/balance-entry",
  tournamentMoneyMutationLimiter,
  requireAuth,
  validateRequest({ params: tournamentParamsSchema, body: payTournamentEntryWithBalanceSchema }),
  asyncHandler(tournamentController.payEntryWithBalance)
);

tournamentsRouter.post(
  "/:id/transitions",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: tournamentParamsSchema, body: transitionTournamentSchema }),
  asyncHandler(tournamentController.transition)
);

tournamentsRouter.post(
  "/:id/seeding",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: tournamentParamsSchema, body: seedTournamentSchema }),
  asyncHandler(tournamentController.seed)
);

tournamentsRouter.post(
  "/:id/structure",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: tournamentParamsSchema, body: generateTournamentStructureSchema }),
  asyncHandler(tournamentController.generateStructure)
);

tournamentsRouter.post(
  "/:id/match-rooms",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("moderator"),
  requireAdminStepUp,
  validateRequest({ params: tournamentParamsSchema, body: linkTournamentMatchRoomsSchema }),
  asyncHandler(tournamentController.linkMatchRooms)
);

tournamentsRouter.post(
  "/:id/cumulative-scores",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("moderator"),
  requireAdminStepUp,
  validateRequest({ params: tournamentParamsSchema, body: applyTournamentCumulativeScoresSchema }),
  asyncHandler(tournamentController.applyCumulativeScores)
);

tournamentsRouter.post(
  "/:id/matches/:matchId/result-review",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("moderator"),
  requireAdminStepUp,
  validateRequest({ params: tournamentMatchParamsSchema, body: reviewTournamentMatchResultSchema }),
  asyncHandler(tournamentController.reviewMatchResult)
);

tournamentsRouter.post(
  "/:id/settlement",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("admin"),
  requireAdminStepUp,
  validateRequest({ params: tournamentParamsSchema, body: reserveTournamentSettlementSchema }),
  asyncHandler(tournamentController.reserveSettlement)
);

tournamentsRouter.post(
  "/:id/refunds",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("admin"),
  requireAdminStepUp,
  validateRequest({ params: tournamentParamsSchema, body: reserveTournamentRefundsSchema }),
  asyncHandler(tournamentController.reserveRefunds)
);

tournamentsRouter.get(
  "/admin/contributions",
  requireAuth,
  requireRole("support"),
  validateRequest({ query: listTournamentContributionsQuerySchema }),
  asyncHandler(tournamentController.contributionQueue)
);

tournamentsRouter.post(
  "/admin/contributions/:id/review",
  tournamentAdminMutationLimiter,
  requireAuth,
  requireRole("support"),
  requireAdminStepUp,
  validateRequest({ params: tournamentContributionParamsSchema, body: reviewTournamentContributionSchema }),
  asyncHandler(tournamentController.reviewContribution)
);
