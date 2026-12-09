import { describe, expect, it } from "vitest";
import { surgeQualificationOutcomeForReviewDecision } from "./surgeQualificationPolicy.js";

const approved = [
  "approve_claim",
  "approve_disputed_claim",
  "award_opponent_after_dispute_review",
  "approve_no_response",
  "opponent_timeout_awarded",
  "proof_request_timeout_awarded"
] as const;

describe("Surge participation qualification policy", () => {
  it.each(approved)("qualifies resolved competitive activity for %s", (decision) => {
    expect(surgeQualificationOutcomeForReviewDecision(decision)).toBe("qualified");
  });

  it("blocks while adjudication is unresolved", () => {
    expect(surgeQualificationOutcomeForReviewDecision("mark_disputed")).toBe("blocked");
  });

  it("revokes rejected result claims", () => {
    expect(surgeQualificationOutcomeForReviewDecision("reject_claim")).toBe("revoked");
  });

  it("revokes void matches", () => {
    expect(surgeQualificationOutcomeForReviewDecision("void_match")).toBe("revoked");
  });
});
