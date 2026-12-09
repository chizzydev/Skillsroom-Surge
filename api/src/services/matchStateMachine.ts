import type { MatchRoomStatus } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";

const allowedTransitions: Record<MatchRoomStatus, MatchRoomStatus[]> = {
  draft: ["open", "cancelled"],
  open: ["awaiting_funding", "cancelled"],
  awaiting_funding: ["funding_review", "cancelled"],
  funding_review: ["funded", "awaiting_funding", "cancelled", "voided"],
  funded: ["active", "cancelled", "refunded"],
  active: ["awaiting_results", "disputed", "voided"],
  awaiting_results: ["under_review", "disputed", "voided"],
  under_review: ["settlement_pending", "disputed", "voided"],
  disputed: ["settlement_pending", "refunded", "voided"],
  settlement_pending: ["completed", "refunded"],
  completed: [],
  cancelled: [],
  refunded: [],
  voided: []
};

export function assertMatchTransition(from: MatchRoomStatus, to: MatchRoomStatus) {
  if (!allowedTransitions[from]?.includes(to)) {
    throw new AppError(
      `Cannot transition match room from ${from} to ${to}.`,
      409,
      "INVALID_MATCH_STATE_TRANSITION"
    );
  }
}

export function listAllowedMatchTransitions(from: MatchRoomStatus) {
  return allowedTransitions[from] ?? [];
}
