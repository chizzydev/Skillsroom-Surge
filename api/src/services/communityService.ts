import { dbPool } from "../config/db.js";
import { communityAnnouncementQueries } from "../db/queries/communityAnnouncementQueries.js";
import { communityLivestreamQueries } from "../db/queries/communityLivestreamQueries.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { communityClanQueries } from "../db/queries/communityClanQueries.js";
import { organizerQueries, type OrganizerBrand } from "../db/queries/organizerQueries.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import { communityReferralService } from "./communityReferralService.js";
import { gameQueries } from "../db/queries/gameQueries.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import { resultQueries } from "../db/queries/resultQueries.js";
import { settlementQueries } from "../db/queries/settlementQueries.js";
import { tournamentQueries, type TournamentDetail } from "../db/queries/tournamentQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type {
  CommunityAnnouncementCategory,
  CommunityAnnouncementPriority,
  CommunityAnnouncementScope,
  CommunityAnnouncementStatus,
  CommunityLivestreamProvider,
  CommunityLivestreamTargetType,
  CommunityLivestreamVisibility,
  CommunityClanVisibility,
  JsonRecord,
  NotificationStatus,
  UserNotification,
  RoomInviteStatus,
  TournamentHostRole,
  TournamentMatch,
  TournamentStanding
} from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { isProfileComplete, normalizeUsername } from "../utils/identity.js";
import { scheduleNotificationEmailPayloads, scheduleNotificationEmails } from "./emailNotificationService.js";
import { internalJobService } from "./internalJobService.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";

type CreateInviteInput = {
  actor: AuthenticatedUser;
  matchRoomId?: string;
  matchRoomCode?: string;
  inviteeUserId?: string;
  inviteeUsername?: string;
  message?: string;
};

type RespondInviteInput = {
  actor: AuthenticatedUser;
  inviteId: string;
  response: "accepted" | "declined";
};

type PublicIdentity = {
  user_id: string;
  username: string | null;
  display_name: string | null;
  city: string | null;
  campus: string | null;
  rank_path: string | null;
};

async function assertProfileReady(userId: string, db: Parameters<typeof profileQueries.findProfileByUserId>[1]) {
  const profile = await profileQueries.findProfileByUserId(userId, db);
  const primaryCount = await profileQueries.countPrimaryGameAccounts(userId, db);
  const complete = isProfileComplete({
    username: profile?.username,
    ageConfirmedAt: profile?.age_confirmed_at,
    primaryGameAccountCount: primaryCount
  });

  if (!complete) {
    throw new AppError(
      "Complete your player profile and primary game account before accepting room invites.",
      409,
      "PLAYER_PROFILE_INCOMPLETE"
    );
  }
}

function accountPubliclyVisible(status: string | undefined) {
  return status === "active";
}

function moderationPubliclyVisible(status: string | undefined) {
  return !["restricted", "suspended", "banned"].includes(status ?? "clear");
}

async function loadPublicIdentity(userId: string, db: Parameters<typeof profileQueries.findProfileByUserId>[1]): Promise<PublicIdentity | null> {
  const [user, profile] = await Promise.all([appUserQueries.findById(userId, db), profileQueries.findProfileByUserId(userId, db)]);
  if (!user || !accountPubliclyVisible(user.status) || !moderationPubliclyVisible(user.moderation_status)) return null;
  if (!profile || profile.visibility !== "public") {
    return {
      user_id: userId,
      username: null,
      display_name: null,
      city: null,
      campus: null,
      rank_path: null
    };
  }

  return {
    user_id: userId,
    username: profile.username,
    display_name: profile.display_name,
    city: profile.city,
    campus: profile.campus,
    rank_path: `/community/players/${encodeURIComponent(userId)}`
  };
}

async function loadPublicIdentities(userIds: string[], db: Queryable): Promise<Map<string, PublicIdentity | null>> {
  const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
  if (!uniqueUserIds.length) return new Map();
  const result = await db.query<{
    user_id: string;
    user_status: string;
    moderation_status: string | null;
    username: string | null;
    display_name: string | null;
    city: string | null;
    campus: string | null;
    visibility: string | null;
  }>(
    `SELECT
       u.id AS user_id,
       u.status AS user_status,
       u.moderation_status,
       p.username,
       p.display_name,
       p.city,
       p.campus,
       p.visibility
     FROM app_users u
     LEFT JOIN player_profiles p ON p.user_id = u.id
     WHERE u.id = ANY($1::text[])`,
    [uniqueUserIds]
  );
  const rowsByUserId = new Map(result.rows.map((row) => [row.user_id, row]));
  const identities = new Map<string, PublicIdentity | null>();
  for (const userId of uniqueUserIds) {
    const row = rowsByUserId.get(userId);
    if (!row || !accountPubliclyVisible(row.user_status) || !moderationPubliclyVisible(row.moderation_status ?? undefined)) {
      identities.set(userId, null);
      continue;
    }
    if (row.visibility !== "public") {
      identities.set(userId, { user_id: userId, username: null, display_name: null, city: null, campus: null, rank_path: null });
      continue;
    }
    identities.set(userId, {
      user_id: userId,
      username: row.username,
      display_name: row.display_name,
      city: row.city,
      campus: row.campus,
      rank_path: `/community/players/${encodeURIComponent(userId)}`
    });
  }
  return identities;
}

function publicName(identity: PublicIdentity | null, fallback: string) {
  return identity?.display_name || identity?.username || fallback;
}

function matchPrizeSignal(hasSettlement: boolean) {
  return hasSettlement ? "Prize queued" : "Winner crowned";
}

function tournamentPrizeSignal(detail: TournamentDetail) {
  const statuses = detail.prize_allocations.map((item) => item.status);
  if (statuses.some((status) => ["queued", "paid"].includes(status))) return "Prize queued";
  if (statuses.some((status) => ["reserved", "planned"].includes(status))) return "Prize reserved";
  return "Winner crowned";
}

function publicTournamentStandings(detail: TournamentDetail) {
  const deduped = new Map<string, TournamentStanding>();
  const ordered = [...detail.standings].sort((left, right) => {
    const leftPrimary = left.stage_id === null ? 0 : 1;
    const rightPrimary = right.stage_id === null ? 0 : 1;
    if (leftPrimary !== rightPrimary) return leftPrimary - rightPrimary;
    if ((left.rank ?? 9999) !== (right.rank ?? 9999)) return (left.rank ?? 9999) - (right.rank ?? 9999);
    if (left.points !== right.points) return Number(right.points) - Number(left.points);
    return right.wins - left.wins;
  });

  for (const standing of ordered) {
    if (!deduped.has(standing.entry_id)) deduped.set(standing.entry_id, standing);
  }

  return [...deduped.values()].sort((left, right) => (left.rank ?? 9999) - (right.rank ?? 9999));
}

function tournamentEntryLabel(detail: TournamentDetail, entryId: string | null) {
  const entry = detail.entries.find((item) => item.id === entryId);
  return entry?.team_name ?? entry?.display_name ?? "Entry";
}

function matchSidesForWinnerPage(match: TournamentMatch, detail: TournamentDetail) {
  return detail.match_sides
    .filter((side) => side.tournament_match_id === match.id)
    .sort((left, right) => left.side_index - right.side_index);
}

function slugifyClan(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function isOperator(actor: AuthenticatedUser) {
  return ["support", "moderator", "admin", "owner"].includes(actor.role);
}

function defaultHostPermissions(role: TournamentHostRole): JsonRecord {
  if (role === "sponsor") return { view_finances: true, manage_sponsors: false, manage_event: false };
  return { manage_event: true, manage_sponsors: true, view_finances: true };
}

function hostCanManageEvent(role: TournamentHostRole, permissions: JsonRecord) {
  const merged = { ...defaultHostPermissions(role), ...permissions };
  return merged.manage_event === true;
}

async function assertAnnouncementManagementAccess(
  input: { actor: AuthenticatedUser; scope: CommunityAnnouncementScope; tournamentId?: string | null },
  db: Parameters<typeof tournamentQueries.findById>[1]
) {
  if (input.scope === "platform") {
    if (!isOperator(input.actor)) {
      throw new AppError("Only platform operators can manage platform announcements.", 403, "COMMUNITY_ANNOUNCEMENT_FORBIDDEN");
    }
    return { tournament: null };
  }

  if (!input.tournamentId) {
    throw new AppError("Tournament announcements require a tournament.", 400, "COMMUNITY_ANNOUNCEMENT_TOURNAMENT_REQUIRED");
  }

  const tournament = await tournamentQueries.findById(input.tournamentId, db);
  if (!tournament) throw new AppError("Tournament not found.", 404, "TOURNAMENT_NOT_FOUND");
  if (isOperator(input.actor) || tournament.created_by_user_id === input.actor.id) return { tournament };

  const host = await tournamentQueries.findActiveHostForUser(input.tournamentId, input.actor.id, db);
  if (!host || !hostCanManageEvent(host.role, host.permissions)) {
    throw new AppError("You do not have announcement access for this tournament.", 403, "COMMUNITY_TOURNAMENT_ANNOUNCEMENT_FORBIDDEN");
  }

  return { tournament };
}

function announcementFeedTitle(item: { scope: CommunityAnnouncementScope; tournament_title?: string | null; title: string }) {
  return item.scope === "tournament" && item.tournament_title ? `${item.tournament_title}: ${item.title}` : item.title;
}

function announcementSummary(summary: string | undefined, body: string) {
  const explicit = summary?.replace(/\s+/g, " ").trim();
  if (explicit) return explicit;

  const derived = body.replace(/\s+/g, " ").trim();
  if (derived.length <= 280) return derived;
  return `${derived.slice(0, 277).trimEnd()}...`;
}

function announcementCta(label: string | undefined, url: string | undefined) {
  const ctaLabel = label?.trim();
  const ctaUrl = url?.trim();
  return ctaLabel && ctaUrl ? { ctaLabel, ctaUrl } : { ctaLabel: undefined, ctaUrl: undefined };
}

async function buildOrganizerSpace(brand: OrganizerBrand) {
  const [record, events, members] = await Promise.all([
    organizerQueries.recordForOrganizer(brand),
    organizerQueries.eventsForOrganizer(brand),
    organizerQueries.membersForOrganizer(brand)
  ]);
  const tournamentIds = events.map((event) => event.tournament_id);
  const [livestreams, announcements, highlights] = await Promise.all([
    organizerQueries.livestreamsForTournaments(tournamentIds),
    organizerQueries.announcementsForTournaments(tournamentIds),
    organizerQueries.highlightsForTournaments(tournamentIds)
  ]);

  return {
    organizer: {
      ...brand,
      share_path: `/community/organizers/${encodeURIComponent(brand.slug)}`
    },
    record,
    events,
    members,
    livestreams,
    announcements,
    highlights
  };
}

function metadataString(metadata: JsonRecord | undefined, key: string) {
  const value = metadata?.[key];
  return typeof value === "string" && value.length ? value : null;
}

function toInt(value: unknown) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim()) return Number.parseInt(value, 10);
  return 0;
}

function parseYoutubeEmbedUrl(value: URL) {
  if (value.hostname === "youtu.be") {
    const videoId = value.pathname.replace(/^\/+/, "").split("/")[0];
    return videoId ? `https://www.youtube.com/embed/${videoId}` : null;
  }

  if (value.hostname.endsWith("youtube.com")) {
    if (value.pathname === "/watch") {
      const videoId = value.searchParams.get("v");
      return videoId ? `https://www.youtube.com/embed/${videoId}` : null;
    }

    const segments = value.pathname.split("/").filter(Boolean);
    if ((segments[0] === "embed" || segments[0] === "live" || segments[0] === "shorts") && segments[1]) {
      return `https://www.youtube.com/embed/${segments[1]}`;
    }
  }

  return null;
}

function firstPathSegment(value: URL) {
  return value.pathname.split("/").filter(Boolean)[0] ?? null;
}

function allowedEmbedParent() {
  const configured =
    process.env.SKILLSROOM_PUBLIC_ORIGIN ||
    process.env.WEB_APP_URL ||
    process.env.FRONTEND_URL ||
    process.env.APP_URL ||
    "https://skillsroom.xyz";

  try {
    return new URL(configured).hostname;
  } catch {
    return "skillsroom.xyz";
  }
}

function detectLivestreamProvider(value: URL): CommunityLivestreamProvider {
  const host = value.hostname.toLowerCase();
  if (host === "youtu.be" || host.endsWith("youtube.com")) return "youtube";
  if (host.endsWith("twitch.tv")) return "twitch";
  if (host.endsWith("tiktok.com")) return "tiktok";
  if (host === "fb.watch" || host.endsWith("facebook.com")) return "facebook";
  if (host.endsWith("kick.com")) return "kick";
  return "generic";
}

function parseTwitchEmbedUrl(value: URL) {
  const segments = value.pathname.split("/").filter(Boolean);
  const parent = allowedEmbedParent();

  if (segments[0] === "videos" && segments[1]) {
    return `https://player.twitch.tv/?video=${encodeURIComponent(segments[1])}&parent=${encodeURIComponent(parent)}`;
  }

  const channel = firstPathSegment(value);
  if (!channel || ["directory", "downloads", "jobs", "p", "settings", "team", "turbo", "videos"].includes(channel)) return null;
  return `https://player.twitch.tv/?channel=${encodeURIComponent(channel)}&parent=${encodeURIComponent(parent)}`;
}

function parseTiktokEmbedUrl(value: URL) {
  const segments = value.pathname.split("/").filter(Boolean);
  const videoIndex = segments.findIndex((segment) => segment === "video");
  const videoId = videoIndex >= 0 ? segments[videoIndex + 1] : null;
  return videoId && /^\d+$/.test(videoId) ? `https://www.tiktok.com/embed/v2/${videoId}` : null;
}

function parseKickEmbedUrl(value: URL) {
  if (!value.hostname.endsWith("kick.com")) return null;
  const segments = value.pathname.split("/").filter(Boolean);
  const username = value.hostname === "player.kick.com" ? segments[0] : firstPathSegment(value);
  if (!username || ["about", "browse", "categories", "community-guidelines", "privacy-policy", "terms-of-service"].includes(username)) return null;
  return `https://player.kick.com/${encodeURIComponent(username)}`;
}

function resolveLivestreamUrls(requestedProvider: CommunityLivestreamProvider | undefined, streamUrl: string) {
  const parsed = new URL(streamUrl);
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== "https:") {
    throw new AppError("Use a secure HTTPS livestream link.", 400, "COMMUNITY_LIVESTREAM_HTTPS_REQUIRED");
  }

  const providerHosts: Record<Exclude<CommunityLivestreamProvider, "generic">, string[]> = {
    youtube: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"],
    twitch: ["twitch.tv", "www.twitch.tv", "m.twitch.tv"],
    facebook: ["facebook.com", "www.facebook.com", "m.facebook.com", "fb.watch"],
    tiktok: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vt.tiktok.com"],
    kick: ["kick.com", "www.kick.com", "player.kick.com"]
  };

  const detectedProvider = detectLivestreamProvider(parsed);
  const provider = requestedProvider && requestedProvider !== "generic" ? requestedProvider : detectedProvider;

  if (provider === "generic" || !["youtube", "twitch", "tiktok", "kick"].includes(provider)) {
    throw new AppError("Paste a YouTube, Twitch, TikTok, or Kick livestream link.", 400, "COMMUNITY_LIVESTREAM_PROVIDER_UNSUPPORTED");
  }

  const allowedHosts = providerHosts[provider as Exclude<CommunityLivestreamProvider, "generic">];
  if (!allowedHosts.some((item) => host === item || host.endsWith(`.${item}`))) {
    throw new AppError("That livestream link does not match its provider.", 400, "COMMUNITY_LIVESTREAM_PROVIDER_MISMATCH");
  }

  const embedUrl =
    provider === "youtube"
      ? parseYoutubeEmbedUrl(parsed)
      : provider === "twitch"
        ? parseTwitchEmbedUrl(parsed)
        : provider === "tiktok"
          ? parseTiktokEmbedUrl(parsed)
          : provider === "kick"
            ? parseKickEmbedUrl(parsed)
            : null;

  return {
    provider,
    streamUrl: parsed.toString(),
    embedUrl
  };
}

async function assertLivestreamManagementAccess(
  input: {
    actor: AuthenticatedUser;
    targetType: CommunityLivestreamTargetType;
    tournamentId?: string | null;
    matchRoomId?: string | null;
  },
  db: Parameters<typeof tournamentQueries.findById>[1]
) {
  if (input.targetType === "tournament") {
    if (!input.tournamentId) {
      throw new AppError("Tournament livestreams require a tournament.", 400, "COMMUNITY_LIVESTREAM_TOURNAMENT_REQUIRED");
    }
    const { tournament } = await assertAnnouncementManagementAccess(
      { actor: input.actor, scope: "tournament", tournamentId: input.tournamentId },
      db
    );
    return { tournament, room: null };
  }

  if (!input.matchRoomId) {
    throw new AppError("Match livestreams require a match room.", 400, "COMMUNITY_LIVESTREAM_MATCH_ROOM_REQUIRED");
  }

  const room = await matchRoomQueries.findById(input.matchRoomId, db);
  if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
  if (isOperator(input.actor) || room.created_by_user_id === input.actor.id) return { tournament: null, room };

  const tournamentId = metadataString(room.metadata, "tournament_id");
  if (tournamentId) {
    await assertAnnouncementManagementAccess(
      { actor: input.actor, scope: "tournament", tournamentId },
      db
    );
    return { tournament: null, room };
  }

  throw new AppError("You do not have livestream management access for this match.", 403, "COMMUNITY_LIVESTREAM_FORBIDDEN");
}

async function livestreamVisibilityForActor(
  actor: AuthenticatedUser,
  input: { targetType: CommunityLivestreamTargetType; tournamentId?: string; matchRoomId?: string },
  db: Parameters<typeof tournamentQueries.findById>[1]
) {
  if (isOperator(actor)) return undefined;

  if (input.targetType === "tournament") {
    if (!input.tournamentId) return "public" as const;
    const tournament = await tournamentQueries.findDetailById(input.tournamentId, db);
    if (!tournament) return "public" as const;
    if (tournament.created_by_user_id === actor.id) return undefined;
    if (tournament.hosts.some((host) => host.user_id === actor.id && host.status === "active" && host.role !== "sponsor")) return undefined;
    if (
      tournament.entries.some((entry) => entry.captain_user_id === actor.id) ||
      tournament.entry_members.some((member) => member.user_id === actor.id && member.status === "active")
    ) {
      return undefined;
    }
    return "public" as const;
  }

  if (!input.matchRoomId) return "public" as const;
  const room = await matchRoomQueries.findById(input.matchRoomId, db);
  if (!room) return "public" as const;
  if (room.created_by_user_id === actor.id) return undefined;
  const participant = await matchRoomQueries.findParticipant(room.id, actor.id, db);
  if (participant?.participant_status === "joined") return undefined;
  return "public" as const;
}

async function fanoutTournamentAnnouncement(
  announcementId: string,
  actor: AuthenticatedUser,
  db: Parameters<typeof communityQueries.createNotification>[1]
) {
  const announcement = await communityAnnouncementQueries.findById(announcementId, db);
  const notifications: UserNotification[] = [];
  if (!announcement) return { announcement, notifications };

  if (announcement.tournament_id) {
    const detail = await tournamentQueries.findDetailById(announcement.tournament_id, db);
    if (detail) {
      const recipientIds = new Set(
        detail.entries
          .filter((entry) => ["registered", "checked_in", "seeded", "active", "eliminated"].includes(entry.status))
          .map((entry) => entry.captain_user_id)
          .filter((userId) => userId && userId !== actor.id)
      );

      for (const userId of recipientIds) {
        const notification = await communityQueries.createNotification(
          {
            userId,
            actorUserId: actor.id,
            title: announcement.title,
            body: announcement.summary,
            actionUrl: `/tournaments/${announcement.tournament_id}`,
            notificationType: "tournament_announcement",
            metadata: { announcement_id: announcement.id, tournament_id: announcement.tournament_id }
          },
          db
        );
        notifications.push(notification);
        await realtimeEventService.emitNotificationCreated(notification, actor.id, announcement.tournament_id, db);
      }
    }
  }

  await internalJobService.enqueueCommunityFeedItem(
    {
      actorUserId: actor.id,
      eventType: "community.announcement.published",
      visibility: "public",
      title: announcementFeedTitle(announcement),
      body: announcement.summary,
      metadata: { announcement_id: announcement.id, scope: announcement.scope, tournament_id: announcement.tournament_id }
    },
    db
  );

  return { announcement, notifications };
}

async function fanoutPlatformAnnouncement(
  announcementId: string,
  actor: AuthenticatedUser,
  db: Parameters<typeof communityQueries.createNotification>[1]
) {
  const announcement = await communityAnnouncementQueries.findById(announcementId, db);
  const notifications: UserNotification[] = [];
  const emailNotifications: Parameters<typeof scheduleNotificationEmailPayloads>[0] = [];
  if (!announcement || announcement.tournament_id) return { announcement, notifications, emailNotifications };

  const recipients = await appUserQueries.listAnnouncementNotificationRecipients(db);
  const actionUrl = `/community/announcements/${announcement.id}`;

  for (const recipient of recipients) {
    if (recipient.id === actor.id) continue;

    if (recipient.in_app_enabled) {
      const notification = await communityQueries.createNotification(
        {
          userId: recipient.id,
          actorUserId: actor.id,
          title: announcement.title,
          body: announcement.summary,
          actionUrl,
          notificationType: "platform_announcement",
          metadata: { announcement_id: announcement.id, category: announcement.category, priority: announcement.priority }
        },
        db
      );
      notifications.push(notification);
      await realtimeEventService.emitNotificationCreated(notification, actor.id, undefined, db);
    }

    if (recipient.email_enabled && recipient.email) {
      emailNotifications.push({
        user_id: recipient.id,
        title: announcement.title,
        body: announcement.summary,
        action_url: actionUrl,
        notification_type: "platform_announcement"
      });
    }
  }

  await internalJobService.enqueueCommunityFeedItem(
    {
      actorUserId: actor.id,
      eventType: "community.announcement.published",
      visibility: "public",
      title: announcementFeedTitle(announcement),
      body: announcement.summary,
      metadata: { announcement_id: announcement.id, scope: announcement.scope, tournament_id: announcement.tournament_id }
    },
    db
  );

  return { announcement, notifications, emailNotifications };
}

export const communityService = {
  socialProof: async () => {
    const metrics = await communityQueries.socialProofMetrics();
    return {
      metrics: {
        ...metrics,
        rooms_created: toInt(metrics.rooms_created),
        matches_completed: toInt(metrics.matches_completed),
        tournaments_hosted: toInt(metrics.tournaments_hosted),
        winners_crowned: toInt(metrics.winners_crowned),
        disputes_resolved: toInt(metrics.disputes_resolved),
        players_registered: toInt(metrics.players_registered),
        clans_created: toInt(metrics.clans_created),
        entries_checked_in: toInt(metrics.entries_checked_in),
        prize_reservations_count: toInt(metrics.prize_reservations_count),
        prize_reservations_minor: toInt(metrics.prize_reservations_minor),
        payout_queue_count: toInt(metrics.payout_queue_count),
        payout_queue_minor: toInt(metrics.payout_queue_minor),
        refund_queue_count: toInt(metrics.refund_queue_count),
        refund_queue_minor: toInt(metrics.refund_queue_minor),
        verified_payouts_completed_count: metrics.verified_payouts_completed_count === null ? null : toInt(metrics.verified_payouts_completed_count),
        verified_payouts_completed_minor: metrics.verified_payouts_completed_minor === null ? null : toInt(metrics.verified_payouts_completed_minor)
      }
    };
  },

  livestreams: async (filters: {
    targetType: CommunityLivestreamTargetType;
    tournamentId?: string;
    matchRoomId?: string;
  }) => ({
    livestreams: await communityLivestreamQueries.listForTarget({
      targetType: filters.targetType,
      tournamentId: filters.tournamentId,
      matchRoomId: filters.matchRoomId,
      status: "active",
      visibility: "public"
    })
  }),

  accessibleLivestreams: async (
    actor: AuthenticatedUser,
    filters: {
      targetType: CommunityLivestreamTargetType;
      tournamentId?: string;
      matchRoomId?: string;
    }
  ) => {
    const visibility = await livestreamVisibilityForActor(actor, filters, dbPool);
    return {
      livestreams: await communityLivestreamQueries.listForTarget({
        targetType: filters.targetType,
        tournamentId: filters.tournamentId,
        matchRoomId: filters.matchRoomId,
        status: "active",
        visibility
      })
    };
  },

  manageLivestreams: async (
    actor: AuthenticatedUser,
    filters: {
      targetType: CommunityLivestreamTargetType;
      tournamentId?: string;
      matchRoomId?: string;
    }
  ) => {
    await assertLivestreamManagementAccess(
      {
        actor,
        targetType: filters.targetType,
        tournamentId: filters.tournamentId ?? null,
        matchRoomId: filters.matchRoomId ?? null
      },
      dbPool
    );

    return {
      livestreams: await communityLivestreamQueries.listForTarget({
        targetType: filters.targetType,
        tournamentId: filters.tournamentId,
        matchRoomId: filters.matchRoomId
      })
    };
  },

  createLivestream: async (input: {
    actor: AuthenticatedUser;
    targetType: CommunityLivestreamTargetType;
    tournamentId?: string;
    matchRoomId?: string;
    provider?: CommunityLivestreamProvider;
    visibility: CommunityLivestreamVisibility;
    streamRole?: "official" | "player_a" | "player_b";
    playbackStatus?: "live" | "offline" | "replay" | "unavailable";
    title: string;
    streamUrl: string;
    displayOrder?: number;
    isFeatured?: boolean;
  }) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await assertLivestreamManagementAccess(
        {
          actor: input.actor,
          targetType: input.targetType,
          tournamentId: input.tournamentId ?? null,
          matchRoomId: input.matchRoomId ?? null
        },
        client
      );
      const urls = resolveLivestreamUrls(input.provider, input.streamUrl);
      const created = await communityLivestreamQueries.create(
        {
          targetType: input.targetType,
          tournamentId: input.tournamentId,
          matchRoomId: input.matchRoomId,
          provider: urls.provider,
          visibility: input.visibility,
          title: input.title,
          streamUrl: urls.streamUrl,
          embedUrl: urls.embedUrl,
          displayOrder: input.displayOrder,
          isFeatured: input.isFeatured,
          createdByUserId: input.actor.id,
          metadata: {
            created_by: input.actor.role,
            stream_role: input.streamRole ?? "official",
            playback_status: input.playbackStatus ?? "live"
          }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "community.livestream.created",
        actor: input.actor,
        message: "Community livestream link created.",
        metadata: {
          livestream_id: created.id,
          target_type: input.targetType,
          tournament_id: input.tournamentId ?? null,
          match_room_id: input.matchRoomId ?? null,
          provider: urls.provider
        }
      });
      return communityLivestreamQueries.findById(created.id);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  updateLivestream: async (
    actor: AuthenticatedUser,
    livestreamId: string,
    input: {
      provider?: CommunityLivestreamProvider;
      visibility: CommunityLivestreamVisibility;
      streamRole?: "official" | "player_a" | "player_b";
      playbackStatus?: "live" | "offline" | "replay" | "unavailable";
      title: string;
      streamUrl: string;
      displayOrder?: number;
      isFeatured?: boolean;
    }
  ) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const livestream = await communityLivestreamQueries.findByIdForUpdate(livestreamId, client);
      if (!livestream) throw new AppError("Livestream link was not found.", 404, "COMMUNITY_LIVESTREAM_NOT_FOUND");
      await assertLivestreamManagementAccess(
        {
          actor,
          targetType: livestream.target_type,
          tournamentId: livestream.tournament_id,
          matchRoomId: livestream.match_room_id
        },
        client
      );
      const urls = resolveLivestreamUrls(input.provider, input.streamUrl);
      await communityLivestreamQueries.update(
        livestreamId,
        {
          provider: urls.provider,
          visibility: input.visibility,
          title: input.title,
          streamUrl: urls.streamUrl,
          embedUrl: urls.embedUrl,
          displayOrder: input.displayOrder,
          isFeatured: input.isFeatured,
          metadata: {
            ...livestream.metadata,
            stream_role: input.streamRole ?? metadataString(livestream.metadata, "stream_role") ?? "official",
            playback_status: input.playbackStatus ?? metadataString(livestream.metadata, "playback_status") ?? "live",
            updated_by: actor.role
          }
        },
        client
      );
      await client.query("COMMIT");
      return communityLivestreamQueries.findById(livestreamId);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  archiveLivestream: async (actor: AuthenticatedUser, livestreamId: string) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const livestream = await communityLivestreamQueries.findByIdForUpdate(livestreamId, client);
      if (!livestream) throw new AppError("Livestream link was not found.", 404, "COMMUNITY_LIVESTREAM_NOT_FOUND");
      await assertLivestreamManagementAccess(
        {
          actor,
          targetType: livestream.target_type,
          tournamentId: livestream.tournament_id,
          matchRoomId: livestream.match_room_id
        },
        client
      );
      await communityLivestreamQueries.archive(livestreamId, actor.id, client);
      await client.query("COMMIT");
      return communityLivestreamQueries.findById(livestreamId);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  announcements: async (filters: {
    scope?: CommunityAnnouncementScope;
    tournamentId?: string;
    category?: CommunityAnnouncementCategory;
    priority?: CommunityAnnouncementPriority;
    limit?: number;
  }) => ({
    announcements: await communityAnnouncementQueries.list({ ...filters, status: "published" })
  }),

  manageAnnouncements: async (
    actor: AuthenticatedUser,
    filters: {
      scope?: CommunityAnnouncementScope;
      tournamentId?: string;
      category?: CommunityAnnouncementCategory;
      priority?: CommunityAnnouncementPriority;
      status?: CommunityAnnouncementStatus;
      limit?: number;
    }
  ) => {
    if (filters.scope === "platform" && !isOperator(actor)) {
      throw new AppError("Only operators can review platform announcements.", 403, "COMMUNITY_ANNOUNCEMENT_FORBIDDEN");
    }
    if (filters.scope === "tournament" || filters.tournamentId) {
      await assertAnnouncementManagementAccess(
        { actor, scope: "tournament", tournamentId: filters.tournamentId ?? null },
        dbPool
      );
    } else if (!isOperator(actor)) {
      throw new AppError("Choose a tournament to manage creator announcements.", 403, "COMMUNITY_ANNOUNCEMENT_FORBIDDEN");
    }

    return {
      announcements: await communityAnnouncementQueries.list(filters)
    };
  },

  announcementDetail: async (announcementId: string) => {
    const announcement = await communityAnnouncementQueries.findById(announcementId);
    if (!announcement || announcement.status !== "published") {
      throw new AppError("Community announcement was not found.", 404, "COMMUNITY_ANNOUNCEMENT_NOT_FOUND");
    }
    return { announcement };
  },

  createAnnouncement: async (input: {
    actor: AuthenticatedUser;
    scope: CommunityAnnouncementScope;
    tournamentId?: string;
    gameId?: string;
    category: CommunityAnnouncementCategory;
    priority: CommunityAnnouncementPriority;
    title: string;
    summary?: string;
    body: string;
    ctaLabel?: string;
    ctaUrl?: string;
    publishNow: boolean;
  }) => {
    const client = await dbPool.connect();
    let emailNotifications: Parameters<typeof scheduleNotificationEmailPayloads>[0] = [];
    try {
      await client.query("BEGIN");
      await assertAnnouncementManagementAccess(
        { actor: input.actor, scope: input.scope, tournamentId: input.tournamentId ?? null },
        client
      );
      const cta = announcementCta(input.ctaLabel, input.ctaUrl);
      const created = await communityAnnouncementQueries.create(
        {
          scope: input.scope,
          category: input.category,
          status: input.publishNow ? "published" : "draft",
          priority: input.priority,
          tournamentId: input.tournamentId,
          gameId: input.gameId,
          authorUserId: input.actor.id,
          title: input.title,
          summary: announcementSummary(input.summary, input.body),
          body: input.body,
          ctaLabel: cta.ctaLabel,
          ctaUrl: cta.ctaUrl,
          metadata: { created_by: input.actor.role }
        },
        client
      );
      if (input.publishNow) {
        await communityAnnouncementQueries.publish(created.id, input.actor.id, client);
        if (input.scope === "platform") {
          const fanout = await fanoutPlatformAnnouncement(created.id, input.actor, client);
          emailNotifications = fanout.emailNotifications;
        } else {
          const fanout = await fanoutTournamentAnnouncement(created.id, input.actor, client);
          emailNotifications = fanout?.notifications ?? [];
        }
      }
      await client.query("COMMIT");
      scheduleNotificationEmailPayloads(emailNotifications);
      await securityEventService.record({
        event: "community.announcement.created",
        actor: input.actor,
        message: "Community announcement created.",
        metadata: { announcement_id: created.id, scope: input.scope, tournament_id: input.tournamentId ?? null, published: input.publishNow }
      });
      return communityAnnouncementQueries.findById(created.id);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  updateAnnouncement: async (
    actor: AuthenticatedUser,
    announcementId: string,
    input: {
      gameId?: string;
      category: CommunityAnnouncementCategory;
      priority: CommunityAnnouncementPriority;
      title: string;
      summary?: string;
      body: string;
      ctaLabel?: string;
      ctaUrl?: string;
    }
  ) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const announcement = await communityAnnouncementQueries.findByIdForUpdate(announcementId, client);
      if (!announcement) throw new AppError("Community announcement was not found.", 404, "COMMUNITY_ANNOUNCEMENT_NOT_FOUND");
      await assertAnnouncementManagementAccess(
        { actor, scope: announcement.scope, tournamentId: announcement.tournament_id },
        client
      );
      const cta = announcementCta(input.ctaLabel, input.ctaUrl);
      await communityAnnouncementQueries.update(
        announcementId,
        {
          gameId: input.gameId,
          category: input.category,
          priority: input.priority,
          title: input.title,
          summary: announcementSummary(input.summary, input.body),
          body: input.body,
          ctaLabel: cta.ctaLabel,
          ctaUrl: cta.ctaUrl,
          metadata: { ...announcement.metadata, updated_by: actor.role }
        },
        client
      );
      await client.query("COMMIT");
      return communityAnnouncementQueries.findById(announcementId);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  publishAnnouncement: async (actor: AuthenticatedUser, announcementId: string) => {
    const client = await dbPool.connect();
    let emailNotifications: Parameters<typeof scheduleNotificationEmailPayloads>[0] = [];
    try {
      await client.query("BEGIN");
      const announcement = await communityAnnouncementQueries.findByIdForUpdate(announcementId, client);
      if (!announcement) throw new AppError("Community announcement was not found.", 404, "COMMUNITY_ANNOUNCEMENT_NOT_FOUND");
      await assertAnnouncementManagementAccess(
        { actor, scope: announcement.scope, tournamentId: announcement.tournament_id },
        client
      );
      await communityAnnouncementQueries.publish(announcementId, actor.id, client);
      const published = announcement.scope === "platform"
        ? await fanoutPlatformAnnouncement(announcementId, actor, client)
        : await fanoutTournamentAnnouncement(announcementId, actor, client);
      await client.query("COMMIT");
      emailNotifications = "emailNotifications" in published ? published.emailNotifications : published?.notifications ?? [];
      scheduleNotificationEmailPayloads(emailNotifications);
      return published?.announcement;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  archiveAnnouncement: async (actor: AuthenticatedUser, announcementId: string) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const announcement = await communityAnnouncementQueries.findByIdForUpdate(announcementId, client);
      if (!announcement) throw new AppError("Community announcement was not found.", 404, "COMMUNITY_ANNOUNCEMENT_NOT_FOUND");
      await assertAnnouncementManagementAccess(
        { actor, scope: announcement.scope, tournamentId: announcement.tournament_id },
        client
      );
      await communityAnnouncementQueries.archive(announcementId, actor.id, client);
      await client.query("COMMIT");
      return communityAnnouncementQueries.findById(announcementId);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  listNotifications: async (actor: AuthenticatedUser, status?: NotificationStatus) =>
    communityQueries.listNotifications(actor.id, status),

  markNotificationRead: async (actor: AuthenticatedUser, notificationId: string) => {
    const notification = await communityQueries.markNotificationRead(notificationId, actor.id);
    await realtimeEventService.emitNotificationRead(notification, actor.id);
    return notification;
  },

  markAllNotificationsRead: async (actor: AuthenticatedUser) => {
    const notifications = await communityQueries.listNotifications(actor.id, "unread");
    const updated_count = await communityQueries.markAllNotificationsRead(actor.id);
    await Promise.all(
      notifications.map((notification) =>
        realtimeEventService.emitNotificationRead(
          { ...notification, read_at: new Date().toISOString() },
          actor.id
        )
      )
    );
    return { updated_count };
  },

  getPreferences: async (actor: AuthenticatedUser) => communityQueries.getPreferences(actor.id),

  updatePreferences: async (
    actor: AuthenticatedUser,
    input: {
      inAppEnabled: boolean;
      inAppSoundEnabled: boolean;
      emailEnabled: boolean;
      smsEnabled: boolean;
      roomInvitesEnabled: boolean;
      matchUpdatesEnabled: boolean;
      marketingEnabled: boolean;
    }
  ) => communityQueries.updatePreferences(actor.id, input),

  createInvite: async (input: CreateInviteInput) => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const room = input.matchRoomId
        ? await matchRoomQueries.findByIdForUpdate(input.matchRoomId, client)
        : input.matchRoomCode
          ? await matchRoomQueries.findByCodeForUpdate(input.matchRoomCode, client)
          : null;
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      if (room.created_by_user_id !== input.actor.id && !["moderator", "admin", "owner"].includes(input.actor.role)) {
        throw new AppError("Only the room creator or an operator can invite players.", 403, "ROOM_INVITE_FORBIDDEN");
      }
      if (typeof room.metadata?.tournament_id === "string") {
        throw new AppError("Tournament rooms use assigned players instead of direct invites.", 409, "TOURNAMENT_ROOM_INVITES_DISABLED");
      }
      if (room.status !== "open") {
        throw new AppError("Open this room before inviting another player.", 409, "ROOM_INVITE_NOT_OPEN");
      }
      const joinedCount = await matchRoomQueries.countJoinedParticipants(room.id, client);
      if (joinedCount >= room.max_participants) {
        throw new AppError("This room already has all players.", 409, "MATCH_ROOM_FULL");
      }

      let inviteeUserId = input.inviteeUserId;
      let inviteeProfile: Awaited<ReturnType<typeof profileQueries.findProfileByUserId>> = null;
      if (!inviteeUserId && input.inviteeUsername) {
        inviteeProfile = await profileQueries.findProfileByUsernameNormalized(normalizeUsername(input.inviteeUsername), client);
        inviteeUserId = inviteeProfile?.user_id;
      }

      if (!inviteeUserId) {
        throw new AppError("Invitee player was not found.", 404, "INVITEE_NOT_FOUND");
      }

      const invitee = await appUserQueries.findById(inviteeUserId, client);
      if (!invitee) throw new AppError("Invitee user was not found.", 404, "INVITEE_NOT_FOUND");
      if (inviteeUserId === input.actor.id) {
        throw new AppError("You cannot invite yourself to your own room.", 409, "SELF_INVITE_NOT_ALLOWED");
      }
      const existingParticipant = await matchRoomQueries.findParticipant(room.id, inviteeUserId, client);
      if (existingParticipant?.participant_status === "joined") {
        throw new AppError("That player is already in this room.", 409, "INVITEE_ALREADY_JOINED");
      }
      inviteeProfile ??= await profileQueries.findProfileByUserId(inviteeUserId, client);
      const inviterProfile = await profileQueries.findProfileByUserId(input.actor.id, client);
      const inviterName = inviterProfile?.display_name || inviterProfile?.username || "A player";
      const inviteeName = inviteeProfile?.display_name || inviteeProfile?.username || "the invited player";
      const entryAmount = `${room.currency} ${new Intl.NumberFormat("en-NG", { maximumFractionDigits: 0 }).format(room.entry_amount_minor / 100)}`;

      const invite = await communityQueries.createInvite(
        {
          matchRoomId: room.id,
          inviterUserId: input.actor.id,
          inviteeUserId,
          message: input.message,
          expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24)
        },
        client
      );

      const notification = await communityQueries.createNotification(
        {
          userId: inviteeUserId,
          actorUserId: input.actor.id,
          title: "Room invite",
          body: input.message || `${inviterName} invited you to ${room.room_code}. Entry: ${entryAmount}.`,
          actionUrl: "/notifications#invites",
          notificationType: "room_invite",
          matchRoomId: room.id,
          metadata: {
            invite_id: invite.id,
            room_code: room.room_code,
            entry_amount_minor: room.entry_amount_minor,
            inviter_username: inviterProfile?.username ?? null,
            invitee_username: inviteeProfile?.username ?? null
          }
        },
        client
      );
      emailNotifications.push(notification);
      await realtimeEventService.emitNotificationCreated(notification, input.actor.id, undefined, client);
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "room.invite.created",
          entityType: "room_invite",
          entityId: invite.id,
          actorUserId: input.actor.id,
          payload: {
            invite_id: invite.id,
            invitee_user_id: inviteeUserId,
            room_code: room.room_code
          }
        },
        client
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.notifications.changed",
          entityType: "notification",
          entityId: notification.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
          payload: {
            notification_type: notification.notification_type,
            queue: "notifications"
          }
        },
        client
      );

      await internalJobService.enqueueCommunityFeedItem(
        {
          actorUserId: input.actor.id,
          subjectUserId: inviteeUserId,
          matchRoomId: room.id,
          eventType: "room_invite.created",
          visibility: "participants",
          title: "Room invite sent",
          body: `${inviteeName} was invited to room ${room.room_code}.`,
          metadata: { invite_id: invite.id }
        },
        client
      );

      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "room_invite.created",
        actor: input.actor,
        message: "Room invite created.",
        metadata: { match_room_id: room.id, invite_id: invite.id, invitee_user_id: inviteeUserId }
      });
      return invite;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  listInvites: async (actor: AuthenticatedUser, status?: RoomInviteStatus) =>
    communityQueries.listInvitesForUser(actor.id, status),

  respondInvite: async (input: RespondInviteInput) => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      const invite = await communityQueries.findInviteForUpdate(input.inviteId, input.actor.id, client);
      if (!invite) throw new AppError("Invite was not found.", 404, "INVITE_NOT_FOUND");
      if (invite.status !== "pending") {
        throw new AppError("Invite has already been handled.", 409, "INVITE_NOT_PENDING");
      }
      if (new Date(invite.expires_at).getTime() < Date.now()) {
        throw new AppError("Invite has expired.", 409, "INVITE_EXPIRED");
      }

      let joinedRoomId: string | null = null;
      let joinedRoomCode: string | null = null;
      if (input.response === "accepted") {
        await assertProfileReady(input.actor.id, client);
        const room = await matchRoomQueries.findByIdForUpdate(invite.match_room_id, client);
        if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
        if (room.status !== "open") {
          throw new AppError("This room is not open for joining.", 409, "MATCH_ROOM_NOT_JOINABLE");
        }
        if (room.created_by_user_id === input.actor.id) {
          throw new AppError("Room creator cannot join their own room as opponent.", 409, "CREATOR_CANNOT_JOIN");
        }

        const existing = await matchRoomQueries.findParticipant(room.id, input.actor.id, client);
        if (!existing || existing.participant_status !== "joined") {
          const joinedCount = await matchRoomQueries.countJoinedParticipants(room.id, client);
          if (joinedCount >= room.max_participants) {
            throw new AppError("Match room is already full.", 409, "MATCH_ROOM_FULL");
          }

          const participant = await matchRoomQueries.createParticipant(
            {
              matchRoomId: room.id,
              userId: input.actor.id,
              slot: "player_b",
              metadata: { joined_by_invite: true, invite_id: invite.id }
            },
            client
          );
          const updatedRoom = await matchRoomQueries.updateStatus(room.id, "awaiting_funding", client);
          await matchRoomQueries.createStateEvent(
            {
              matchRoomId: room.id,
              fromStatus: room.status,
              toStatus: updatedRoom.status,
              actorUserId: input.actor.id,
              reason: "invite_accepted",
              metadata: { invite_id: invite.id, participant_id: participant.id }
            },
            client
          );
        }

        joinedRoomId = room.id;
        joinedRoomCode = room.room_code;
      }

      const updated = await communityQueries.updateInviteStatus(invite.id, input.response, client);
      const notification = await communityQueries.createNotification(
        {
          userId: invite.inviter_user_id,
          actorUserId: input.actor.id,
          title: input.response === "accepted" ? "Invite accepted" : "Invite declined",
          body: input.response === "accepted"
            ? `Your invite was accepted${joinedRoomCode ? ` for room ${joinedRoomCode}` : ""}.`
            : "Your room invite was declined.",
          actionUrl: `/matches/${invite.match_room_id}`,
          notificationType: `room_invite_${input.response}`,
          matchRoomId: invite.match_room_id,
          metadata: { invite_id: invite.id, joined_room_id: joinedRoomId }
        },
        client
      );
      emailNotifications.push(notification);
      await realtimeEventService.emitNotificationCreated(notification, input.actor.id, undefined, client);
      await realtimeEventService.emitMatchRoomEvent(
        invite.match_room_id,
        {
          eventType: `room.invite.${input.response}`,
          entityType: "room_invite",
          entityId: invite.id,
          actorUserId: input.actor.id,
          payload: {
            invite_id: invite.id,
            response: input.response,
            joined_room_id: joinedRoomId
          }
        },
        client
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.notifications.changed",
          entityType: "notification",
          entityId: notification.id,
          matchRoomId: invite.match_room_id,
          actorUserId: input.actor.id,
          payload: {
            notification_type: notification.notification_type,
            queue: "notifications"
          }
        },
        client
      );

      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      return updated;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  feed: async () => communityQueries.listFeed(),
  myReferrals: async (actor: AuthenticatedUser) => communityReferralService.getMyReferralProgram(actor),
  leaderboard: async (filters: Parameters<typeof communityQueries.leaderboard>[0]) =>
    communityQueries.leaderboard(filters),
  leaderboardPlayer: async (userId: string, filters: Parameters<typeof communityQueries.leaderboardPlayer>[1]) =>
    communityQueries.leaderboardPlayer(userId, filters),
  highlights: async (limit?: number) => ({
    tournament_highlights: await communityQueries.listPublicTournamentHighlights(limit)
  }),

  clans: async (filters: Parameters<typeof communityClanQueries.listPublicClans>[0]) => ({
    clans: await communityClanQueries.listPublicClans(filters)
  }),

  myClan: async (actor: AuthenticatedUser) => {
    const clan = await communityClanQueries.findCaptainClan(actor.id);
    if (!clan) return { clan: null };
    const [members, history] = await Promise.all([
      communityClanQueries.listClanMembers(clan.id),
      communityClanQueries.listClanTournamentHistory(clan.id)
    ]);
    return { clan, members, tournament_history: history };
  },

  upsertClan: async (input: {
    actor: AuthenticatedUser;
    name: string;
    tag?: string;
    description?: string;
    region: string;
    city?: string;
    campus?: string;
    avatarUrl?: string;
    bannerUrl?: string;
    visibility: CommunityClanVisibility;
    gameFocus: string[];
  }) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const slugBase = slugifyClan(input.name) || "clan";
      const existing = await communityClanQueries.findCaptainClan(input.actor.id, client);
      const desiredSlug = existing?.slug && existing.name === input.name ? existing.slug : slugBase;
      const clan = await communityClanQueries.upsertClan(
        {
          captainUserId: input.actor.id,
          slug: desiredSlug,
          name: input.name,
          tag: input.tag,
          description: input.description,
          region: input.region,
          city: input.city,
          campus: input.campus,
          avatarUrl: input.avatarUrl,
          bannerUrl: input.bannerUrl,
          visibility: input.visibility,
          gameFocus: input.gameFocus,
          metadata: { updated_by: "captain_self_service" }
        },
        client
      );
      await communityClanQueries.upsertCaptainMembership(
        { clanId: clan.id, userId: input.actor.id, metadata: { source: "captain_self_service" } },
        client
      );
      await client.query("COMMIT");
      return clan;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  clanDetail: async (clanIdOrSlug: string) => {
    const clan = await communityClanQueries.findPublicClanBySlugOrId(clanIdOrSlug);
    if (!clan) throw new AppError("Public clan was not found.", 404, "PUBLIC_CLAN_NOT_FOUND");
    const [captainIdentity, members, history] = await Promise.all([
      loadPublicIdentity(clan.captain_user_id, dbPool),
      communityClanQueries.listClanMembers(clan.id),
      communityClanQueries.listClanTournamentHistory(clan.id)
    ]);

    return {
      clan: {
        id: clan.id,
        slug: clan.slug,
        name: clan.name,
        tag: clan.tag,
        description: clan.description,
        region: clan.region,
        city: clan.city,
        campus: clan.campus,
        avatar_url: clan.avatar_url,
        banner_url: clan.banner_url,
        reputation_score: clan.reputation_score,
        game_focus: Array.isArray(clan.game_focus) ? clan.game_focus : [],
        created_at: clan.created_at,
        member_count: clan.member_count,
        completed_tournaments: clan.completed_tournaments,
        tournament_wins: clan.tournament_wins,
        podium_finishes: clan.podium_finishes,
        match_record: {
          wins: clan.match_wins,
          losses: clan.match_losses,
          draws: clan.match_draws
        }
      },
      captain: captainIdentity
        ? {
            ...captainIdentity,
            label: publicName(captainIdentity, clan.captain_display_name || clan.captain_username || clan.name)
          }
        : null,
      members: members.map((member) => ({
        user_id: member.user_id,
        role: member.role,
        joined_at: member.joined_at,
        username: member.username,
        display_name: member.display_name,
        reputation_score: member.reputation_score,
        city: member.city,
        campus: member.campus,
        rank_path: member.username ? `/community/players/${encodeURIComponent(member.user_id)}` : null
      })),
      tournament_history: history,
      share_path: `/community/clans/${encodeURIComponent(clan.slug)}`
    };
  },

  organizerSpace: async (organizerIdOrSlug: string) => {
    const clan = await organizerQueries.findClanBrand(organizerIdOrSlug);
    if (clan) return buildOrganizerSpace(clan);

    const host = await organizerQueries.findHostBrand(organizerIdOrSlug);
    if (host) return buildOrganizerSpace(host);

    throw new AppError("Organizer space was not found.", 404, "ORGANIZER_SPACE_NOT_FOUND");
  },

  tournamentWinnerPage: async (tournamentId: string) => {
    const detail = await tournamentQueries.findDetailById(tournamentId);
    if (!detail) throw new AppError("Tournament highlight was not found.", 404, "TOURNAMENT_HIGHLIGHT_NOT_FOUND");
    if (!["settlement_pending", "completed"].includes(detail.status)) {
      throw new AppError("Tournament highlight is not public yet.", 404, "TOURNAMENT_HIGHLIGHT_NOT_PUBLIC");
    }

    const standings = publicTournamentStandings(detail);
    const championStanding = standings.find((item) => item.rank === 1);
    if (!championStanding) {
      throw new AppError("Tournament champion was not found.", 404, "TOURNAMENT_CHAMPION_NOT_FOUND");
    }

    const championEntry = detail.entries.find((item) => item.id === championStanding.entry_id);
    const placementStandings = standings.slice(0, 3);
    const placementEntries = placementStandings
      .map((standing) => detail.entries.find((item) => item.id === standing.entry_id) ?? null)
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
    const identities = await loadPublicIdentities(
      [
        championEntry?.captain_user_id,
        ...placementEntries.map((entry) => entry.captain_user_id)
      ].filter((userId): userId is string => Boolean(userId)),
      dbPool
    );
    const championIdentity = championEntry ? identities.get(championEntry.captain_user_id) ?? null : null;
    const placements = placementStandings.map((standing) => {
      const entry = detail.entries.find((item) => item.id === standing.entry_id) ?? null;
      const identity = entry ? identities.get(entry.captain_user_id) ?? null : null;
      return {
        rank: standing.rank,
        entry_id: standing.entry_id,
        entry_name: tournamentEntryLabel(detail, standing.entry_id),
        player: identity,
        points: Number(standing.points),
        record: `${standing.wins}-${standing.losses}-${standing.draws}`
      };
    });

    const notableMatches = detail.matches
      .filter((item) => ["completed", "active"].includes(item.status))
      .sort((left, right) => {
        const leftCompleted = left.completed_at ? new Date(left.completed_at).getTime() : 0;
        const rightCompleted = right.completed_at ? new Date(right.completed_at).getTime() : 0;
        return rightCompleted - leftCompleted || right.match_number - left.match_number;
      })
      .slice(0, 4)
      .map((match) => {
        const sides = matchSidesForWinnerPage(match, detail);
        const winner = sides.find((item) => item.is_winner || item.result === "won" || item.result === "bye") ?? sides[0] ?? null;
        return {
          match_id: match.id,
          round_id: match.round_id,
          round_name: detail.rounds.find((item) => item.id === match.round_id)?.name ?? "Match",
          result_summary: match.result_summary,
          winner_entry_name: winner ? tournamentEntryLabel(detail, winner.entry_id) : "Winner pending",
          sides: sides.map((side) => ({
            entry_name: tournamentEntryLabel(detail, side.entry_id),
            result: side.result,
            score: side.score
          })),
          winner_match_path: match.match_room_id ? `/community/winners/matches/${encodeURIComponent(match.match_room_id)}` : null
        };
      });

    const hostLabels = detail.hosts
      .filter((item) => item.status === "active")
      .map((item) => ({
        role: item.role,
        label: item.display_name || item.username || "Skillsroom host"
      }));

    const projectedPrizeMinor = Math.max(
      detail.approved_prize_contribution_minor ?? 0,
      detail.sponsored_prize_pool_minor + detail.guaranteed_prize_pool_minor
    );

    return {
      tournament: {
        id: detail.id,
        slug: detail.slug,
        title: detail.title,
        description: detail.description,
        status: detail.status,
        format: detail.format,
        entry_type: detail.entry_type,
        scoring_mode: detail.scoring_mode,
        currency: detail.currency,
        projected_prize_minor: projectedPrizeMinor,
        game_slug: detail.game_slug ?? null,
        game_name: detail.game_name ?? null,
        starts_at: detail.starts_at,
        ends_at: detail.ends_at,
        registered_entry_count: detail.registered_entry_count ?? detail.entries.length
      },
      winner: {
        entry_id: championStanding.entry_id,
        entry_name: tournamentEntryLabel(detail, championStanding.entry_id),
        player: championIdentity,
        player_label: publicName(championIdentity, tournamentEntryLabel(detail, championStanding.entry_id)),
        result_label: tournamentPrizeSignal(detail),
        rank_path: championIdentity?.rank_path ?? null
      },
      placements,
      notable_matches: notableMatches,
      host_labels: hostLabels,
      standings_count: standings.length,
      share_path: `/community/winners/tournaments/${encodeURIComponent(detail.id)}`
    };
  },

  matchWinnerPage: async (matchRoomId: string) => {
    const client = await dbPool.connect();
    try {
      const room = await matchRoomQueries.findById(matchRoomId, client);
      if (!room) throw new AppError("Match winner page was not found.", 404, "MATCH_WINNER_NOT_FOUND");
      if (!["settlement_pending", "completed"].includes(room.status)) {
        throw new AppError("Match winner page is not public yet.", 404, "MATCH_WINNER_NOT_PUBLIC");
      }

      const [participants, claims, reviews, settlement, game, ruleset] = await Promise.all([
        matchRoomQueries.listParticipants(matchRoomId, client),
        resultQueries.listClaimsForRoom(matchRoomId, client),
        resultQueries.listReviewsForRoom(matchRoomId, client),
        settlementQueries.findSettlementByRoom(matchRoomId, client),
        gameQueries.findById(room.game_id ?? "", client),
        room.ruleset_id ? gameQueries.findRulesetById(room.ruleset_id, client) : Promise.resolve(null)
      ]);

      const approvedClaim = claims.find((item) => item.status === "admin_approved");
      if (!approvedClaim) throw new AppError("Approved match result was not found.", 404, "MATCH_WINNER_NOT_FOUND");

      const approvingReview = reviews
        .filter((item) => item.result_claim_id === approvedClaim.id && ["approve_claim", "approve_disputed_claim", "award_opponent_after_dispute_review", "proof_request_timeout_awarded"].includes(item.decision))
        .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime())[0] ?? null;

      const winnerParticipant = participants.find((item) => item.id === approvedClaim.claimed_winner_participant_id);
      const opponentParticipant = participants.find((item) => item.id !== approvedClaim.claimed_winner_participant_id) ?? null;
      if (!winnerParticipant) throw new AppError("Approved winner participant was not found.", 404, "MATCH_WINNER_NOT_FOUND");

      const identities = await loadPublicIdentities(
        [winnerParticipant.user_id, opponentParticipant?.user_id].filter((userId): userId is string => Boolean(userId)),
        client
      );
      const winnerIdentity = identities.get(winnerParticipant.user_id) ?? null;
      const opponentIdentity = opponentParticipant ? identities.get(opponentParticipant.user_id) ?? null : null;

      return {
        room: {
          id: room.id,
          room_code: room.room_code,
          title: room.title,
          status: room.status,
          currency: room.currency,
          entry_amount_minor: room.entry_amount_minor,
          game_slug: game?.slug ?? null,
          game_name: game?.name ?? null,
          ruleset_slug: ruleset?.slug ?? null,
          ruleset_title: ruleset?.title ?? null,
          created_at: room.created_at
        },
        winner: {
          user_id: winnerParticipant.user_id,
          label: publicName(winnerIdentity, "Verified player"),
          identity: winnerIdentity,
          rank_path: winnerIdentity?.rank_path ?? null
        },
        opponent: opponentParticipant
          ? {
              user_id: opponentParticipant.user_id,
              label: publicName(opponentIdentity, "Verified opponent"),
              identity: opponentIdentity,
              rank_path: opponentIdentity?.rank_path ?? null
            }
          : null,
        result: {
          score_summary: approvedClaim.score_summary,
          approved_at: approvedClaim.resolved_at ?? approvingReview?.created_at ?? approvedClaim.updated_at,
          status_label: matchPrizeSignal(Boolean(settlement)),
          settlement_status: settlement?.status ?? null
        },
        share_path: `/community/winners/matches/${encodeURIComponent(room.id)}`
      };
    } finally {
      client.release();
    }
  },

  createFeedItem: async (
    actor: AuthenticatedUser,
    input: {
      title: string;
      body: string;
      eventType: string;
      matchRoomId?: string;
    }
  ) =>
    communityQueries.createFeedItem({
      actorUserId: actor.id,
      matchRoomId: input.matchRoomId,
      eventType: input.eventType,
      title: input.title,
      body: input.body,
      visibility: "public"
    })
};
