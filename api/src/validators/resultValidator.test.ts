import { describe, expect, it } from "vitest";
import {
  requestMoreResultProofSchema,
  respondToResultClaimSchema,
  respondToResultProofRequestSchema,
  submitResultClaimSchema,
} from "./resultValidator.js";

const evidenceFileUrl = "/api/evidence-files/evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png";

describe("resultValidator", () => {
  it.each(["link", "video", "note"])("rejects %s-only result proof without an image", (type) => {
    expect(() =>
      submitResultClaimSchema.parse({
        claimed_winner_participant_id: "00000000-0000-4000-8000-000000000001",
        evidence: [{ evidence_type: type, uri: "https://example.invalid/proof", title: "Extra proof" }],
      }),
    ).toThrow("Upload at least one image");
  });
  it("accepts image proof with an optional additional link and no score", () => {
    const result = submitResultClaimSchema.parse({
      claimed_winner_participant_id: "00000000-0000-4000-8000-000000000001",
      evidence: [
        { evidence_type: "screenshot", uri: evidenceFileUrl },
        { evidence_type: "link", uri: "https://example.invalid/extra" },
      ],
    });
    expect(result.score_summary).toBeUndefined();
    expect(result.evidence).toHaveLength(2);
  });
  it("accepts a result claim with screenshot evidence", () => {
    const parsed = submitResultClaimSchema.parse({
      claimed_winner_participant_id: "00000000-0000-4000-8000-000000000001",
      score_summary: "2-1",
      evidence: [
        {
          evidence_type: "screenshot",
          uri: evidenceFileUrl,
          title: "Final scoreboard",
        },
      ],
    });

    expect(parsed.score_summary).toBe("2-1");
  });

  it("accepts a result claim without a score summary", () => {
    const parsed = submitResultClaimSchema.parse({
      claimed_winner_participant_id: "00000000-0000-4000-8000-000000000001",
      evidence: [
        {
          evidence_type: "screenshot",
          uri: evidenceFileUrl,
          title: "Final scoreboard",
        },
      ],
    });

    expect(parsed.score_summary).toBeUndefined();
  });

  it("rejects loose internal evidence file paths", () => {
    expect(() =>
      submitResultClaimSchema.parse({
        claimed_winner_participant_id: "00000000-0000-4000-8000-000000000001",
        score_summary: "2-1",
        evidence: [
          {
            evidence_type: "screenshot",
            uri: "/api/evidence-files/scoreboard.png",
            title: "Final scoreboard",
          },
        ],
      }),
    ).toThrow();
  });

  it("requires a URI for media evidence", () => {
    expect(() =>
      submitResultClaimSchema.parse({
        claimed_winner_participant_id: "00000000-0000-4000-8000-000000000001",
        score_summary: "2-1",
        evidence: [{ evidence_type: "video", title: "Replay" }],
      }),
    ).toThrow();
  });

  it("allows note-only dispute responses", () => {
    const parsed = respondToResultClaimSchema.parse({
      response: "dispute",
      note: "Scoreboard does not show the full final round.",
      evidence: [{ evidence_type: "note", title: "Issue", notes: "Missing final kill screen." }],
    });

    expect(parsed.response).toBe("dispute");
  });

  it("accepts a clear admin request for more result proof", () => {
    const parsed = requestMoreResultProofSchema.parse({
      target: "both",
      message: "Upload the final scoreboard with both player names visible.",
    });

    expect(parsed.target).toBe("both");
  });

  it("requires proof when responding to a proof request", () => {
    expect(() => respondToResultProofRequestSchema.parse({ note: "I need more time." })).toThrow();

    const parsed = respondToResultProofRequestSchema.parse({
      note: "Final scoreboard attached.",
      evidence: [{ evidence_type: "screenshot", uri: evidenceFileUrl, title: "Requested scoreboard" }],
    });

    expect(parsed.evidence).toHaveLength(1);
  });
});
