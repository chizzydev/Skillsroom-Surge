import { describe, expect, it } from "vitest";
import {
  announcementQuerySchema,
  chatChannelParamsSchema,
  chatMessageSearchQuerySchema,
  pinChatMessageSchema,
  createAnnouncementSchema,
  createLivestreamSchema,
  createRoomInviteSchema,
  editChatMessageSchema,
  highlightsQuerySchema,
  leaderboardQuerySchema,
  livestreamQuerySchema,
  matchWinnerParamsSchema,
  respondInviteSchema,
  tournamentWinnerParamsSchema,
  updateNotificationPreferencesSchema
} from "./communityValidator.js";

describe("communityValidator", () => {
  it("accepts generated game channel slugs", () => {
    const parsed = chatChannelParamsSchema.parse({ channelIdOrSlug: "game_pubg-mobile" });

    expect(parsed.channelIdOrSlug).toBe("game_pubg-mobile");
  });

  it("accepts supported pin durations and rejects arbitrary values", () => {
    expect(pinChatMessageSchema.parse({ duration_hours: 168 }).duration_hours).toBe(168);
    expect(() => pinChatMessageSchema.parse({ duration_hours: 48 })).toThrow();
  });

  it("trims valid message edits and rejects empty edits", () => {
    expect(editChatMessageSchema.parse({ body: "  updated message  " }).body).toBe("updated message");
    expect(() => editChatMessageSchema.parse({ body: "   " })).toThrow();
  });

  it("accepts combined chat search filters and requires at least one", () => {
    const parsed = chatMessageSearchQuerySchema.parse({
      q: "final round",
      mentions: "me",
      links: "true",
      date_from: "2026-06-01",
      limit: "20"
    });

    expect(parsed.links).toBe(true);
    expect(parsed.limit).toBe(20);
    expect(() => chatMessageSearchQuerySchema.parse({})).toThrow();
  });

  it("accepts room invites", () => {
    const parsed = createRoomInviteSchema.parse({
      match_room_id: "00000000-0000-4000-8000-000000000001",
      invitee_user_id: "player-2",
      message: "Run this room?"
    });

    expect(parsed.invitee_user_id).toBe("player-2");
  });

  it("accepts room invites by visible room code", () => {
    const parsed = createRoomInviteSchema.parse({
      match_room_code: "SR8K21",
      invitee_username: "chizzy_cod"
    });

    expect(parsed.match_room_code).toBe("SR8K21");
  });

  it("normalizes boolean preference inputs", () => {
    const parsed = updateNotificationPreferencesSchema.parse({
      in_app_enabled: "true",
      in_app_sound_enabled: false,
      email_enabled: "false",
      sms_enabled: false,
      room_invites_enabled: true,
      match_updates_enabled: true,
      marketing_enabled: false
    });

    expect(parsed.in_app_enabled).toBe(true);
    expect(parsed.in_app_sound_enabled).toBe(false);
  });

  it("rejects invalid invite responses", () => {
    expect(() => respondInviteSchema.parse({ response: "maybe" })).toThrow();
  });

  it("accepts public leaderboard filters", () => {
    const parsed = leaderboardQuerySchema.parse({
      game_slug: "cod-mobile",
      city: "Lagos",
      campus: "UNILAG",
      region: "NG",
      limit: "25"
    });

    expect(parsed.limit).toBe(25);
    expect(parsed.game_slug).toBe("cod-mobile");
  });

  it("rejects unsafe leaderboard game slugs", () => {
    expect(() => leaderboardQuerySchema.parse({ game_slug: "cod mobile!" })).toThrow();
  });

  it("accepts highlight and winner params", () => {
    const highlight = highlightsQuerySchema.parse({ limit: "6" });
    const tournament = tournamentWinnerParamsSchema.parse({ tournamentId: "00000000-0000-4000-8000-000000000001" });
    const match = matchWinnerParamsSchema.parse({ matchRoomId: "00000000-0000-4000-8000-000000000002" });

    expect(highlight.limit).toBe(6);
    expect(tournament.tournamentId).toContain("00000000");
    expect(match.matchRoomId).toContain("00000000");
  });

  it("accepts platform and tournament announcement filters", () => {
    const parsed = announcementQuerySchema.parse({
      scope: "tournament",
      category: "tournament_update",
      priority: "high",
      status: "published",
      limit: "12"
    });

    expect(parsed.limit).toBe(12);
    expect(parsed.scope).toBe("tournament");
  });

  it("requires tournament id for tournament announcements", () => {
    expect(() =>
      createAnnouncementSchema.parse({
        scope: "tournament",
        category: "tournament_update",
        priority: "normal",
        title: "Bracket updated",
        summary: "Round one pairings were adjusted after check-in.",
        body: "Round one pairings were adjusted after late check-in verification."
      })
    ).toThrow();
  });

  it("accepts platform announcements with only title and body", () => {
    const parsed = createAnnouncementSchema.parse({
      scope: "platform",
      category: "announcement",
      priority: "normal",
      title: "Weekend room update",
      summary: "",
      body: "Weekend rooms now support clearer funding and result updates for players.",
      cta_label: "",
      cta_url: ""
    });

    expect(parsed.summary).toBeUndefined();
    expect(parsed.cta_label).toBeUndefined();
    expect(parsed.cta_url).toBeUndefined();
  });

  it("does not block announcements when CTA details are incomplete", () => {
    const parsed = createAnnouncementSchema.parse({
      scope: "platform",
      category: "announcement",
      priority: "normal",
      title: "Open rooms update",
      body: "Players can now follow room updates more clearly from the room page.",
      cta_label: "Open rooms",
      cta_url: ""
    });

    expect(parsed.cta_label).toBe("Open rooms");
    expect(parsed.cta_url).toBeUndefined();
  });

  it("accepts tournament and match livestream payloads", () => {
    const tournamentLink = createLivestreamSchema.parse({
      target_type: "tournament",
      tournament_id: "00000000-0000-4000-8000-000000000003",
      provider: "kick",
      title: "Main stream",
      stream_url: "https://kick.com/skillsroom"
    });
    const matchLink = livestreamQuerySchema.parse({
      target_type: "match_room",
      match_room_id: "00000000-0000-4000-8000-000000000002"
    });

    expect(tournamentLink.provider).toBe("kick");
    expect(matchLink.target_type).toBe("match_room");
  });
});
