import { describe, expect, it } from "vitest";
import { assertClaimCanBeReviewed, isResultResponseWindowExpired } from "./resultClaimPolicy.js";
import { AppError } from "../utils/AppError.js";

const now = new Date("2026-07-18T08:00:00.000Z").getTime();
const futureDue = new Date(now + 60 * 60 * 1000).toISOString();
const pastDue = new Date(now - 60 * 1000).toISOString();

describe("resultClaimPolicy", () => {
  it("keeps winner approval locked until the opponent agrees", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "submitted", opponent_response_due_at: futureDue }, "approve_claim", now)
    ).toThrow(AppError);
  });

  it("keeps agreed winner approval locked when the opponent disputes", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "opponent_disputed", opponent_response_due_at: futureDue }, "approve_claim", now)
    ).toThrow(AppError);
  });

  it("allows normal winner approval after the opponent agrees", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "opponent_agreed", opponent_response_due_at: futureDue }, "approve_claim", now)
    ).not.toThrow();
  });

  it("allows dispute review approval after the opponent disputes", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "opponent_disputed", opponent_response_due_at: futureDue }, "approve_disputed_claim", now)
    ).not.toThrow();
  });

  it("allows opponent award after the opponent disputes", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "opponent_disputed", opponent_response_due_at: futureDue }, "award_opponent_after_dispute_review", now)
    ).not.toThrow();
  });

  it("keeps dispute review approval locked for non-disputed claims", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "submitted", opponent_response_due_at: futureDue }, "approve_disputed_claim", now)
    ).toThrow(AppError);
    expect(() =>
      assertClaimCanBeReviewed({ status: "opponent_agreed", opponent_response_due_at: futureDue }, "approve_disputed_claim", now)
    ).toThrow(AppError);
  });

  it("keeps opponent award locked for non-disputed claims", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "submitted", opponent_response_due_at: futureDue }, "award_opponent_after_dispute_review", now)
    ).toThrow(AppError);
    expect(() =>
      assertClaimCanBeReviewed({ status: "opponent_agreed", opponent_response_due_at: futureDue }, "award_opponent_after_dispute_review", now)
    ).toThrow(AppError);
  });

  it("keeps no-response approval locked while the 24-hour response window is active", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "submitted", opponent_response_due_at: futureDue }, "approve_no_response", now)
    ).toThrow(AppError);
  });

  it("allows no-response approval after the response deadline passes", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "submitted", opponent_response_due_at: pastDue }, "approve_no_response", now)
    ).not.toThrow();
  });

  it("allows timeout award after the response deadline passes", () => {
    expect(() =>
      assertClaimCanBeReviewed({ status: "submitted", opponent_response_due_at: pastDue }, "opponent_timeout_awarded", now)
    ).not.toThrow();
  });

  it("treats an overdue marker as an expired response window", () => {
    expect(isResultResponseWindowExpired({ opponent_response_due_at: futureDue, opponent_response_overdue_at: pastDue }, now)).toBe(true);
  });
});
