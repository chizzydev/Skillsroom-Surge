import { communityQueries, type CommunityTournamentHighlightCard } from "../db/queries/communityQueries.js";
import { engagementQueries, type LadderPeriod, type PlayerLadderRow } from "../db/queries/engagementQueries.js";
import { matchRoomQueries, type MatchRoomListRow } from "../db/queries/matchRoomQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import { tournamentQueries, type TournamentSummaryRow } from "../db/queries/tournamentQueries.js";
import { walletQueries } from "../db/queries/walletQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type { MatchRoomStatus } from "../types/domain.js";

const PUBLIC_CACHE_TTL_MS = 60_000;

type PlayerHomePublicSummary = {
  active_tournament_preview_count: number;
  community_highlights_preview: CommunityTournamentHighlightCard[];
};

type PlayerHomeReadiness = {
  status: "ready" | "needs_profile" | "needs_game" | "needs_review" | "blocked";
  label: string;
  detail: string;
  missing: string[];
};

export type PlayerMission = {
  key: string;
  title: string;
  detail: string;
  progress: number;
  target: number;
  completed: boolean;
  action_label: string;
  action_href: string;
};

export type PlayerEngagementSummary = {
  daily_ladders: PlayerLadderRow[];
  weekly_ladders: PlayerLadderRow[];
  missions: PlayerMission[];
};

type PlayerHomeSummary = PlayerHomePublicSummary & {
  room_status_counts: Partial<Record<MatchRoomStatus, number>>;
  active_room_previews: MatchRoomListRow[];
  open_room_previews: MatchRoomListRow[];
  recommended_room_previews: MatchRoomListRow[];
  active_review_previews: MatchRoomListRow[];
  open_tournament_previews: TournamentSummaryRow[];
  unread_notification_count: number;
  wallet_mini_balance: {
    currency: string;
    available_balance_minor: number;
    locked_balance_minor: number;
    winnings_balance_minor: number;
    status: "active" | "frozen" | "closed" | null;
  };
  wallet_readiness: PlayerHomeReadiness;
  profile_readiness: PlayerHomeReadiness;
  play_now_counts: {
    open_rooms: number;
    open_tournaments: number;
    recommended_matches: number;
    active_reviews: number;
  };
  daily_ladders: PlayerLadderRow[];
  weekly_ladders: PlayerLadderRow[];
  missions: PlayerMission[];
};

let publicCache: { expiresAt: number; value: PlayerHomePublicSummary } | null = null;

function newestRoomsFirst(rooms: MatchRoomListRow[]) {
  return [...rooms].sort((left, right) => {
    const leftTime = Date.parse(String(left.created_at ?? ""));
    const rightTime = Date.parse(String(right.created_at ?? ""));
    return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
  });
}

async function publicSummary(): Promise<PlayerHomePublicSummary> {
  const now = Date.now();
  if (publicCache && publicCache.expiresAt > now) return publicCache.value;

  const [activeTournamentPreviewCount, communityHighlightsPreview] = await Promise.all([
    tournamentQueries.countActivePublicPreviews(),
    communityQueries.listPublicTournamentHighlights(3)
  ]);
  const value = {
    active_tournament_preview_count: activeTournamentPreviewCount,
    community_highlights_preview: communityHighlightsPreview
  };
  publicCache = { expiresAt: now + PUBLIC_CACHE_TTL_MS, value };
  return value;
}

function walletReadiness(walletAccount: Awaited<ReturnType<typeof walletQueries.findAccount>>): PlayerHomeReadiness {
  if (!walletAccount) {
    return {
      status: "needs_profile",
      label: "Set up wallet",
      detail: "Add funds when you are ready to enter paid rooms or tournaments.",
      missing: ["wallet"]
    };
  }

  if (walletAccount.status !== "active") {
    return {
      status: "blocked",
      label: "Wallet needs review",
      detail: "Your wallet is not ready for paid play right now.",
      missing: ["wallet review"]
    };
  }

  const playableBalance = walletAccount.available_balance_minor + walletAccount.winnings_balance_minor;
  if (playableBalance <= 0) {
    return {
      status: "needs_profile",
      label: "Add funds",
      detail: "Your wallet is ready, but you need balance for paid rooms.",
      missing: ["balance"]
    };
  }

  return {
    status: "ready",
    label: "Wallet ready",
    detail: "You have balance available for paid play.",
    missing: []
  };
}

function profileReadiness(profile: Awaited<ReturnType<typeof profileQueries.findTrustSummaryByUserId>>): PlayerHomeReadiness {
  if (!profile?.profile_completed_at) {
    return {
      status: "needs_profile",
      label: "Finish profile",
      detail: "Complete your player profile before joining rooms and tournaments.",
      missing: ["profile"]
    };
  }

  if (!profile.primary_game_handle) {
    return {
      status: "needs_game",
      label: "Add game handle",
      detail: "Add your game handle so players and hosts know who is joining.",
      missing: ["game handle"]
    };
  }

  if (profile.moderation_status === "restricted" || profile.moderation_status === "suspended" || profile.moderation_status === "banned") {
    return {
      status: "blocked",
      label: "Account needs review",
      detail: "Your account needs team review before you can keep playing.",
      missing: ["account review"]
    };
  }

  if (profile.open_risk_flags > 0 || profile.moderation_status === "watchlisted") {
    return {
      status: "needs_review",
      label: "Play with care",
      detail: "Some account activity is under review, but your profile is still visible to you.",
      missing: []
    };
  }

  return {
    status: "ready",
    label: "Profile ready",
    detail: "Your player profile and game handle are ready.",
    missing: []
  };
}

export function buildPlayerMissions(input: {
  profileComplete: boolean;
  completedMatches: number;
  tournamentEntries: number;
  verifiedMatchWins: number;
  invitesSent: number;
}): PlayerMission[] {
  return [
    {
      key: "complete_profile",
      title: "Complete profile",
      detail: "Finish your player setup so people know who they are playing.",
      progress: input.profileComplete ? 1 : 0,
      target: 1,
      completed: input.profileComplete,
      action_label: "Open profile",
      action_href: "/profile"
    },
    {
      key: "finish_first_match",
      title: "Finish first match",
      detail: "Complete one match from entry to approved result.",
      progress: Math.min(input.completedMatches, 1),
      target: 1,
      completed: input.completedMatches >= 1,
      action_label: "Find challenge",
      action_href: "/challenges"
    },
    {
      key: "join_tournament",
      title: "Join a tournament",
      detail: "Enter one open tournament and start building event history.",
      progress: Math.min(input.tournamentEntries, 1),
      target: 1,
      completed: input.tournamentEntries >= 1,
      action_label: "Open events",
      action_href: "/tournaments?filter=registration_open"
    },
    {
      key: "win_3_verified_matches",
      title: "Win 3 verified matches",
      detail: "Win three matches that have approved results.",
      progress: Math.min(input.verifiedMatchWins, 3),
      target: 3,
      completed: input.verifiedMatchWins >= 3,
      action_label: "Find challenge",
      action_href: "/challenges"
    },
    {
      key: "invite_player",
      title: "Invite a player",
      detail: "Send a room invite and bring another player into a match.",
      progress: Math.min(input.invitesSent, 1),
      target: 1,
      completed: input.invitesSent >= 1,
      action_label: "Open rooms",
      action_href: "/matches"
    }
  ];
}

export const playerHomeService = {
  engagement: async (
    actor: AuthenticatedUser,
    filters: { gameSlug?: string; city?: string } = {}
  ): Promise<PlayerEngagementSummary> => {
    const [dailyLadders, weeklyLadders, progress] = await Promise.all([
      engagementQueries.listLadder({ period: "daily" as LadderPeriod, gameSlug: filters.gameSlug, city: filters.city, limit: 8 }),
      engagementQueries.listLadder({ period: "weekly" as LadderPeriod, gameSlug: filters.gameSlug, city: filters.city, limit: 8 }),
      engagementQueries.missionProgress(actor.id)
    ]);

    return {
      daily_ladders: dailyLadders,
      weekly_ladders: weeklyLadders,
      missions: buildPlayerMissions({
        profileComplete: progress.profile_complete,
        completedMatches: progress.completed_matches,
        tournamentEntries: progress.tournament_entries,
        verifiedMatchWins: progress.verified_match_wins,
        invitesSent: progress.invites_sent
      })
    };
  },

  summary: async (actor: AuthenticatedUser): Promise<PlayerHomeSummary> => {
    const [
      publicPart,
      roomStatusCounts,
      activeRoomPreviews,
      openRoomPreviews,
      activeReviewPreviews,
      openTournamentPreviews,
      unreadNotificationCount,
      walletAccount,
      profile,
      engagement
    ] = await Promise.all([
      publicSummary(),
      matchRoomQueries.homeStatusCounts(actor.id),
      matchRoomQueries.listUserActionPreviews(actor.id, 6),
      matchRoomQueries.listOpenPlayablePreviews(actor.id, 6),
      matchRoomQueries.listUserReviewPreviews(actor.id, 4),
      tournamentQueries.listSummary({ status: "registration_open", limit: 4 }),
      communityQueries.countNotifications(actor.id, "unread"),
      walletQueries.findAccount(actor.id, "NGN"),
      profileQueries.findTrustSummaryByUserId(actor.id),
      playerHomeService.engagement(actor)
    ]);
    const playableBalance = (walletAccount?.available_balance_minor ?? 0) + (walletAccount?.winnings_balance_minor ?? 0);
    const newestOpenRoomPreviews = newestRoomsFirst(openRoomPreviews);
    const newestActiveRoomPreviews = newestRoomsFirst(activeRoomPreviews);
    const newestActiveReviewPreviews = newestRoomsFirst(activeReviewPreviews);
    const recommendedRoomPreviews = newestOpenRoomPreviews
      .filter((room) => room.entry_amount_minor <= playableBalance || room.entry_amount_minor === 0)
      .slice(0, 4);

    return {
      ...publicPart,
      room_status_counts: roomStatusCounts,
      active_room_previews: newestActiveRoomPreviews,
      open_room_previews: newestOpenRoomPreviews.slice(0, 4),
      recommended_room_previews: recommendedRoomPreviews,
      active_review_previews: newestActiveReviewPreviews,
      open_tournament_previews: openTournamentPreviews,
      unread_notification_count: unreadNotificationCount,
      wallet_mini_balance: {
        currency: walletAccount?.currency ?? "NGN",
        available_balance_minor: walletAccount?.available_balance_minor ?? 0,
        locked_balance_minor: walletAccount?.locked_balance_minor ?? 0,
        winnings_balance_minor: walletAccount?.winnings_balance_minor ?? 0,
        status: walletAccount?.status ?? null
      },
      wallet_readiness: walletReadiness(walletAccount),
      profile_readiness: profileReadiness(profile),
      play_now_counts: {
        open_rooms: openRoomPreviews.length,
        open_tournaments: openTournamentPreviews.length,
        recommended_matches: recommendedRoomPreviews.length,
        active_reviews: activeReviewPreviews.length
      },
      daily_ladders: engagement.daily_ladders,
      weekly_ladders: engagement.weekly_ladders,
      missions: engagement.missions
    };
  }
};
