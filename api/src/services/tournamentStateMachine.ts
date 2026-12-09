import type { TournamentStatus } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";

const allowedTransitions: Record<TournamentStatus, TournamentStatus[]> = {
  draft: ["published", "registration_open", "cancelled"],
  published: ["registration_open", "registration_locked", "cancelled"],
  registration_open: ["registration_locked", "cancelled"],
  registration_locked: ["seeding", "cancelled"],
  seeding: ["in_progress", "registration_locked", "cancelled"],
  in_progress: ["awaiting_results", "under_review", "disputed", "settlement_pending", "cancelled", "voided"],
  awaiting_results: ["under_review", "disputed", "settlement_pending", "voided"],
  under_review: ["in_progress", "disputed", "settlement_pending", "voided"],
  disputed: ["under_review", "settlement_pending", "cancelled", "voided"],
  settlement_pending: ["completed", "refunded", "cancelled", "voided"],
  completed: [],
  cancelled: [],
  refunded: [],
  voided: []
};

export function assertTournamentTransition(from: TournamentStatus, to: TournamentStatus) {
  if (!allowedTransitions[from]?.includes(to)) {
    throw new AppError(
      `Cannot transition tournament from ${from} to ${to}.`,
      409,
      "INVALID_TOURNAMENT_STATE_TRANSITION"
    );
  }
}

export function listAllowedTournamentTransitions(from: TournamentStatus) {
  return allowedTransitions[from] ?? [];
}
