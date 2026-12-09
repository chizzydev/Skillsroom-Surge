import { describe, expect, it } from "vitest";
import { playerEngagementQuerySchema } from "./playerValidator.js";

describe("playerEngagementQuerySchema", () => {
  it("accepts game and city filters for ladders", () => {
    const parsed = playerEngagementQuerySchema.parse({
      game_slug: "ea-sports-fc-mobile",
      city: "Lagos"
    });

    expect(parsed).toEqual({ game_slug: "ea-sports-fc-mobile", city: "Lagos" });
  });

  it("rejects unsafe game slugs", () => {
    expect(() => playerEngagementQuerySchema.parse({ game_slug: "free fire!" })).toThrow();
  });
});
