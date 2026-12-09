import type { ResultClaimStatus, ResultReviewDecision } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";

export const RESULT_RESPONSE_WINDOW_HOURS = 24;
export const RESULT_RESPONSE_REMINDER_LEAD_HOURS = 2;

export function isResultResponseWindowExpired(
  claim: { opponent_response_due_at?: string | null; opponent_response_overdue_at?: string | null },
  now = Date.now()
) {
  if (claim.opponent_response_overdue_at) return true;
  const responseDueAt = claim.opponent_response_due_at ? new Date(claim.opponent_response_due_at).getTime() : Number.NaN;
  return Number.isFinite(responseDueAt) && responseDueAt <= now;
}

export function assertClaimCanBeReviewed(
  claim: { status: ResultClaimStatus; opponent_response_due_at?: string | null; opponent_response_overdue_at?: string | null },
  decision: ResultReviewDecision,
  now = Date.now()
) {
  const responseWindowExpired = isResultResponseWindowExpired(claim, now);

  if (decision === "approve_claim" && claim.status !== "opponent_agreed") {
    throw new AppError(
      "Agreed result approval is available only after the opponent accepts the result.",
      409,
      "RESULT_CLAIM_OPPONENT_AGREEMENT_REQUIRED"
    );
  }

  if (decision === "approve_disputed_claim" && claim.status !== "opponent_disputed") {
    throw new AppError(
      "Dispute review approval is available only for results that the opponent disputed.",
      409,
      "RESULT_CLAIM_DISPUTE_REVIEW_REQUIRED"
    );
  }

  if (decision === "award_opponent_after_dispute_review" && claim.status !== "opponent_disputed") {
    throw new AppError(
      "Opponent award is available only after a result has been disputed and reviewed.",
      409,
      "RESULT_CLAIM_DISPUTE_REVIEW_REQUIRED"
    );
  }

  if ((decision === "approve_no_response" || decision === "opponent_timeout_awarded") && (claim.status !== "submitted" || !responseWindowExpired)) {
    throw new AppError(
      "No-response approval is available only after the opponent response window has expired.",
      409,
      "RESULT_CLAIM_RESPONSE_WINDOW_ACTIVE"
    );
  }

  if (decision === "reject_claim" && claim.status === "opponent_agreed") {
    throw new AppError(
      "The opponent has agreed to this result. Approve the agreed result, mark it disputed with a review reason, or void the match if the proof is invalid.",
      409,
      "RESULT_CLAIM_REJECTION_NEEDS_DISPUTE"
    );
  }
}
