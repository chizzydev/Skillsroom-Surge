import type { ResultReviewDecision } from "../types/domain.js";

export type SurgeQualificationReviewOutcome = "qualified" | "blocked" | "revoked" | null;

export function surgeQualificationOutcomeForReviewDecision(
  decision: ResultReviewDecision
): SurgeQualificationReviewOutcome {
  if ([
    "approve_claim",
    "approve_disputed_claim",
    "award_opponent_after_dispute_review",
    "approve_no_response",
    "opponent_timeout_awarded",
    "proof_request_timeout_awarded"
  ].includes(decision)) {
    return "qualified";
  }
  if (decision === "mark_disputed") return "blocked";
  if (["reject_claim", "void_match"].includes(decision)) return "revoked";
  return null;
}
