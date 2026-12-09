import { beforeEach, describe, expect, it, vi } from "vitest";
import { analyticsService } from "./analyticsService.js";
import { analyticsQueries } from "../db/queries/analyticsQueries.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";

vi.mock("../db/queries/analyticsQueries.js", () => ({
  analyticsQueries: {
    trackEvent: vi.fn(),
    summary: vi.fn(),
    searchUserCandidates: vi.fn(),
    updateSettings: vi.fn(),
    excludeUser: vi.fn(),
    removeExcludedUser: vi.fn()
  }
}));

vi.mock("../db/queries/appUserQueries.js", () => ({
  appUserQueries: {
    findById: vi.fn()
  }
}));

const actor: AuthenticatedUser = {
  id: "player-1",
  email: "player@example.com",
  role: "player",
  status: "active"
};

describe("analyticsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("persists only allowlisted primitive metadata for client events", async () => {
    vi.mocked(analyticsQueries.trackEvent).mockResolvedValue({ id: "event-1" });

    await analyticsService.track({
      actor,
      eventName: "wallet.topup_submitted",
      platform: "android",
      sessionId: "session-123",
      metadata: {
        surface: "wallet",
        entry_type: "manual_transfer",
        proof_url: "https://example.test/receipt.png",
        bank_account: "1234567890",
        nested: { unsafe: true },
        amount_minor: 10000
      }
    });

    expect(analyticsQueries.trackEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "wallet.topup_submitted",
      userId: actor.id,
      metadata: {
        surface: "wallet",
        entry_type: "manual_transfer"
      }
    }));
  });

  it("rejects reserved admin event names from client tracking", async () => {
    await expect(analyticsService.track({
      actor,
      eventName: "admin.analytics.opened",
      platform: "web"
    })).rejects.toMatchObject({
      statusCode: 400,
      code: "ANALYTICS_EVENT_NOT_ALLOWED"
    });

    expect(analyticsQueries.trackEvent).not.toHaveBeenCalled();
  });

  it("accepts anonymous web page views without attaching personal data", async () => {
    vi.mocked(analyticsQueries.trackEvent).mockResolvedValue({ id: "event-1" });

    await analyticsService.track({
      actor: null,
      eventName: "screen.viewed",
      platform: "web",
      sessionId: "anon-web-session-123",
      screen: "home",
      path: "/",
      metadata: { surface: "public_web", source: "direct" }
    });

    expect(analyticsQueries.trackEvent).toHaveBeenCalledWith(expect.objectContaining({
      eventName: "screen.viewed",
      platform: "web",
      userId: null,
      sessionId: "anon-web-session-123",
      screen: "home",
      path: "/",
      metadata: { surface: "public_web", source: "direct" }
    }));
  });

  it("rejects anonymous analytics events that are not privacy-clean page views", async () => {
    await expect(analyticsService.track({
      actor: null,
      eventName: "wallet.topup_opened",
      platform: "web",
      sessionId: "anon-web-session-123",
      screen: "wallet",
      path: "/wallet"
    })).rejects.toMatchObject({
      statusCode: 400,
      code: "ANALYTICS_EVENT_NOT_ALLOWED"
    });

    await expect(analyticsService.track({
      actor: null,
      eventName: "screen.viewed",
      platform: "web",
      sessionId: "anon-web-session-123",
      screen: "room_detail",
      path: "/matches/[matchId]",
      matchRoomId: "11111111-1111-4111-8111-111111111111"
    })).rejects.toMatchObject({
      statusCode: 400,
      code: "ANALYTICS_EVENT_NOT_ALLOWED"
    });

    expect(analyticsQueries.trackEvent).not.toHaveBeenCalled();
  });

  it("verifies a user exists before adding an analytics exclusion", async () => {
    vi.mocked(appUserQueries.findById).mockResolvedValue({
      id: "test-user",
      email: "test@example.com",
      role: "player"
    } as never);
    vi.mocked(analyticsQueries.excludeUser).mockResolvedValue({
      user_id: "test-user",
      email: "test@example.com",
      display_name: "Test User",
      role: "player",
      reason: "Internal QA device",
      created_by_user_id: "admin-1",
      created_at: "2026-07-29T08:00:00.000Z"
    });

    const excluded = await analyticsService.excludeUser({
      actor: { ...actor, id: "admin-1", role: "admin" },
      userId: "test-user",
      reason: "Internal QA device"
    });

    expect(excluded.user_id).toBe("test-user");
    expect(analyticsQueries.excludeUser).toHaveBeenCalledWith({
      userId: "test-user",
      reason: "Internal QA device",
      actorUserId: "admin-1"
    });
  });

  it("does not add an exclusion for an unknown user", async () => {
    vi.mocked(appUserQueries.findById).mockResolvedValue(null);

    await expect(analyticsService.excludeUser({
      actor: { ...actor, role: "admin" },
      userId: "missing-user",
      reason: "Internal QA device"
    })).rejects.toMatchObject({
      statusCode: 404,
      code: "ANALYTICS_USER_NOT_FOUND"
    });

    expect(analyticsQueries.excludeUser).not.toHaveBeenCalled();
  });
});
