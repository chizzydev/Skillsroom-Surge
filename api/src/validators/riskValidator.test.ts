import { describe, expect, it } from "vitest";
import { createModerationActionSchema, createRiskFlagSchema, createRoomHoldSchema } from "./riskValidator.js";

describe("riskValidator", () => {
  it("accepts a clear risk flag", () => {
    const parsed = createRiskFlagSchema.parse({
      user_id: "player-1",
      flag_type: "duplicate_account",
      severity: "high",
      summary: "Same COD handle appeared on two profiles."
    });

    expect(parsed.severity).toBe("high");
  });

  it("requires moderation action target", () => {
    expect(() =>
      createModerationActionSchema.parse({
        action_type: "warn",
        severity: "medium",
        summary: "Suspicious behavior"
      })
    ).toThrow();
  });

  it("requires a valid room hold reason", () => {
    expect(() =>
      createRoomHoldSchema.parse({
        match_room_id: "00000000-0000-4000-8000-000000000001",
        severity: "critical",
        reason: "no"
      })
    ).toThrow();
  });
});
