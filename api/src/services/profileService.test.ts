import { describe, expect, it } from "vitest";
import { buildTrustBadges } from "./profileService.js";

describe("buildTrustBadges", () => {
  it("builds visible player trust signals without exposing private warning details", () => {
    const badges = buildTrustBadges({
      profileComplete: true,
      primaryGameStatus: "verified",
      completedMatches: 24,
      disputeRate: 4,
      noShowRate: 0,
      fundingReliability: 96,
      evidenceQuality: 92,
      hasPrivateCaution: true
    });

    expect(badges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "verified_profile", label: "Verified profile", value: "Ready", tone: "strong" }),
        expect.objectContaining({ key: "verified_game_handle", label: "Game handle check", value: "Verified", tone: "strong" }),
        expect.objectContaining({ key: "completed_matches", label: "Completed matches", value: "24", tone: "strong" }),
        expect.objectContaining({ key: "dispute_rate", label: "Dispute rate", value: "4%", tone: "good" }),
        expect.objectContaining({ key: "no_show_rate", label: "No-show rate", value: "0%", tone: "strong" }),
        expect.objectContaining({ key: "funding_reliability", label: "Payment reliability", value: "96%", tone: "strong" }),
        expect.objectContaining({ key: "evidence_quality", label: "Proof quality", value: "92%", tone: "good" }),
        expect.objectContaining({ key: "extra_review", label: "Extra review", value: "Active", tone: "watch" })
      ])
    );
    expect(JSON.stringify(badges).toLowerCase()).not.toContain("risk flag");
    expect(JSON.stringify(badges).toLowerCase()).not.toContain("watchlisted");
    expect(JSON.stringify(badges).toLowerCase()).not.toContain("banned");
  });

  it("marks new payment and proof history as new instead of pretending certainty", () => {
    const badges = buildTrustBadges({
      profileComplete: false,
      primaryGameStatus: null,
      completedMatches: 0,
      disputeRate: 0,
      noShowRate: 0,
      fundingReliability: null,
      evidenceQuality: null,
      hasPrivateCaution: false
    });

    expect(badges.find((badge) => badge.key === "funding_reliability")).toMatchObject({ value: "New", tone: "new" });
    expect(badges.find((badge) => badge.key === "evidence_quality")).toMatchObject({ value: "New", tone: "new" });
    expect(badges.some((badge) => badge.key === "extra_review")).toBe(false);
  });
});
