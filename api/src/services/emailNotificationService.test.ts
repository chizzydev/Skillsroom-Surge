import { describe, expect, it } from "vitest";
import { isHighPriorityEmailNotificationType, isNotificationTypeAllowedForEmail } from "./emailNotificationService.js";
import type { NotificationPreference } from "../types/domain.js";

const enabledPreferences: NotificationPreference = {
  user_id: "user-1",
  in_app_enabled: true,
  in_app_sound_enabled: true,
  email_enabled: true,
  sms_enabled: false,
  room_invites_enabled: true,
  match_updates_enabled: true,
  marketing_enabled: false,
  quiet_hours_start: null,
  quiet_hours_end: null,
  updated_at: new Date(0).toISOString()
};

describe("email notification policy", () => {
  it("allows high-priority player action and announcement notifications", () => {
    expect(isHighPriorityEmailNotificationType("platform_announcement")).toBe(true);
    expect(isHighPriorityEmailNotificationType("match_result_response_required")).toBe(true);
    expect(isHighPriorityEmailNotificationType("match_result_more_proof_requested")).toBe(true);
  });

  it("keeps routine match flow notifications out of email", () => {
    expect(isHighPriorityEmailNotificationType("match_result_accepted")).toBe(false);
    expect(isHighPriorityEmailNotificationType("match_result_disputed")).toBe(false);
    expect(isHighPriorityEmailNotificationType("match_result_review_approve_claim")).toBe(false);
  });

  it("still respects user category preferences for eligible email types", () => {
    expect(isNotificationTypeAllowedForEmail("match_result_response_required", enabledPreferences)).toBe(true);
    expect(isNotificationTypeAllowedForEmail("match_result_response_required", { ...enabledPreferences, match_updates_enabled: false })).toBe(false);
    expect(isNotificationTypeAllowedForEmail("room_invite", { ...enabledPreferences, room_invites_enabled: false })).toBe(false);
    expect(isNotificationTypeAllowedForEmail("platform_announcement", { ...enabledPreferences, match_updates_enabled: false, room_invites_enabled: false })).toBe(true);
    expect(isNotificationTypeAllowedForEmail("match_result_response_required", { ...enabledPreferences, email_enabled: false })).toBe(false);
  });
});
