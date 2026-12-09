import { describe, expect, it } from "vitest";
import { createMatchChallengeSchema, createMatchRoomSchema, joinMatchRoomSchema, listMatchChallengesQuerySchema, transitionMatchRoomSchema } from "./matchRoomValidator.js";

describe("matchRoomValidator", () => {
  it("accepts a valid closed-beta room request", () => {
    const parsed = createMatchRoomSchema.parse({
      game_slug: "ea-sports-fc-mobile",
      ruleset_slug: "ea-sports-fc-mobile-head-to-head",
      entry_amount_minor: 200000,
      commission_bps: 1000,
      title: "Quick room"
    });

    expect(parsed).toMatchObject({
      game_slug: "ea-sports-fc-mobile",
      ruleset_slug: "ea-sports-fc-mobile-head-to-head",
      open_on_create: false,
      entry_amount_minor: 200000
    });
  });

  it("can request a room to open immediately after creation", () => {
    const parsed = createMatchRoomSchema.parse({
      game_slug: "ea-sports-fc-mobile",
      ruleset_slug: "ea-sports-fc-mobile-head-to-head",
      entry_amount_minor: 10000,
      open_on_create: true
    });

    expect(parsed.open_on_create).toBe(true);
  });

  it("rejects unreasonable entry amounts", () => {
    expect(() =>
      createMatchRoomSchema.parse({
        game_slug: "ea-sports-fc-mobile",
        ruleset_slug: "ea-sports-fc-mobile-head-to-head",
        entry_amount_minor: 10_000_001
      })
    ).toThrow();
  });

  it("requires a clear transition reason", () => {
    expect(() =>
      transitionMatchRoomSchema.parse({
        to_status: "funded",
        reason: "ok"
      })
    ).toThrow();
  });

  it("normalizes join codes", () => {
    expect(joinMatchRoomSchema.parse({ room_code: "sr8k21" })).toEqual({
      room_code: "SR8K21"
    });
  });

  it("accepts a public challenge listing request", () => {
    const parsed = createMatchChallengeSchema.parse({
      game_slug: "ea-sports-fc-mobile",
      ruleset_slug: "ea-sports-fc-mobile-head-to-head",
      entry_amount_minor: 200000,
      title: "Sunday evening challenge",
      platform: "Mobile",
      region: "Lagos",
      skill_level: "competitive"
    });

    expect(parsed).toMatchObject({
      visibility: "public",
      platform: "Mobile",
      region: "Lagos",
      skill_level: "competitive"
    });
  });

  it("keeps challenge filters bounded", () => {
    expect(() =>
      listMatchChallengesQuerySchema.parse({
        skill_level: "legendary",
        limit: 500
      })
    ).toThrow();
  });

  it("accepts the mine challenge scope", () => {
    const parsed = listMatchChallengesQuerySchema.parse({
      scope: "mine",
      visibility: "private",
      limit: 12
    });

    expect(parsed).toMatchObject({
      scope: "mine",
      visibility: "private",
      limit: 12
    });
  });
});
