import { describe, expect, it } from "vitest";
import {
  analyticsSummaryQuerySchema,
  analyticsUserSearchQuerySchema,
  excludeAnalyticsUserSchema,
  trackAnalyticsEventSchema,
  updateAnalyticsSettingsSchema
} from "./analyticsValidator.js";

describe("analyticsValidator", () => {
  it("accepts restrained first-party event payloads", () => {
    const parsed = trackAnalyticsEventSchema.parse({
      event_name: "room.result_submitted",
      platform: "android",
      session_id: "mobile-session-123",
      app_version: "1.0.2",
      screen: "room_detail",
      entity_type: "match_room",
      entity_id: "room-123",
      match_room_id: "11111111-1111-4111-8111-111111111111",
      metadata: {
        surface: "rooms",
        status: "active",
        ignored_nested: { proof_url: "not accepted by service metadata cleaner" }
      },
      occurred_at: "2026-07-29T08:00:00.000Z"
    });

    expect(parsed.event_name).toBe("room.result_submitted");
    expect(parsed.platform).toBe("android");
  });

  it("rejects malformed or uppercase event names", () => {
    expect(() => trackAnalyticsEventSchema.parse({
      event_name: "Room Result Submitted",
      platform: "web"
    })).toThrow();
  });

  it("bounds admin summary ranges to release-friendly windows", () => {
    expect(analyticsSummaryQuerySchema.parse({}).days).toBe(28);
    expect(analyticsSummaryQuerySchema.parse({ days: "90" }).days).toBe(90);
    expect(() => analyticsSummaryQuerySchema.parse({ days: "365" })).toThrow();
  });

  it("requires meaningful analytics user search terms", () => {
    expect(analyticsUserSearchQuerySchema.parse({ q: " player@example.com ", limit: "8" })).toEqual({
      q: "player@example.com",
      limit: 8
    });
    expect(() => analyticsUserSearchQuerySchema.parse({ q: "p" })).toThrow();
    expect(() => analyticsUserSearchQuerySchema.parse({ q: "player", limit: "50" })).toThrow();
  });

  it("rejects future reporting cutover dates", () => {
    const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    expect(() => updateAnalyticsSettingsSchema.parse({
      production_activity_starts_at: future,
      production_revenue_starts_at: future,
      note: "Move production reporting after launch."
    })).toThrow();
  });

  it("requires an explicit reason when excluding a user", () => {
    expect(excludeAnalyticsUserSchema.parse({
      user_id: "user-1",
      reason: "Internal QA device"
    })).toEqual({
      user_id: "user-1",
      reason: "Internal QA device"
    });
    expect(() => excludeAnalyticsUserSchema.parse({ user_id: "user-1", reason: "QA" })).toThrow();
  });
});
