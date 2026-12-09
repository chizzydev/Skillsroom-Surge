import { describe, expect, it } from "vitest";
import { refreshLadderSnapshotSchema, reviewLadderEntrySchema } from "./ladderValidator.js";

describe("ladderValidator", () => {
  it("accepts a scoped ladder refresh request", () => {
    const parsed = refreshLadderSnapshotSchema.parse({
      period: "weekly",
      game_slug: "ea-sports-fc-mobile",
      city: "Lagos",
      note: "Weekly review refresh"
    });

    expect(parsed.period).toBe("weekly");
    expect(parsed.game_slug).toBe("ea-sports-fc-mobile");
  });

  it("requires a review note before hiding a ladder entry", () => {
    expect(() => reviewLadderEntrySchema.parse({ decision: "hide" })).toThrow();
  });
});
