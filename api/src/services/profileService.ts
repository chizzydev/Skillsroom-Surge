import { dbPool } from "../config/db.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { gameQueries } from "../db/queries/gameQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import { settlementQueries } from "../db/queries/settlementQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type { JsonRecord, PlayerPayoutProfile } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { isProfileComplete, normalizeGameHandle, normalizeUsername } from "../utils/identity.js";
import { communityReferralService } from "./communityReferralService.js";
import { securityEventService } from "./securityEventService.js";

type UpsertProfileInput = {
  actor: AuthenticatedUser;
  username: string;
  displayName?: string;
  region: string;
  city?: string;
  campus?: string;
  timezone: string;
  bio?: string;
  avatarUrl?: string;
  visibility: "private" | "room_participants" | "public";
  ageConfirmed: boolean;
  metadata?: JsonRecord;
};

type UpsertGameAccountInput = {
  actor: AuthenticatedUser;
  gameSlug: string;
  handle: string;
  externalUid?: string;
  region: string;
  isPrimary: boolean;
  metadata?: JsonRecord;
};

type UpsertPayoutProfileInput = {
  actor: AuthenticatedUser;
  recipientName: string;
  bankName: string;
  accountNumber: string;
  bankCode?: string;
  payoutNote?: string;
  currency: string;
  metadata?: JsonRecord;
};

function maskAccountNumber(accountNumber: string) {
  const digits = accountNumber.replace(/\s+/g, "");
  if (digits.length <= 4) return digits;
  return `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

async function ensureAppUser(actor: AuthenticatedUser) {
  return appUserQueries.upsert({
    id: actor.id,
    email: actor.email,
    role: actor.role,
    status: actor.status
  });
}

type TrustBadgeTone = "strong" | "good" | "watch" | "new";

type TrustBadge = {
  key: string;
  label: string;
  value: string;
  tone: TrustBadgeTone;
  public_note: string;
};

function percentage(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? `${value}%` : "New";
}

function reliabilityTone(value: number | null | undefined): TrustBadgeTone {
  if (typeof value !== "number" || !Number.isFinite(value)) return "new";
  if (value >= 95) return "strong";
  if (value >= 80) return "good";
  return "watch";
}

function lowRateTone(value: number): TrustBadgeTone {
  if (value <= 2) return "strong";
  if (value <= 10) return "good";
  return "watch";
}

function gameHandleBadge(status: string | null) {
  if (status === "verified") {
    return {
      value: "Verified",
      tone: "strong" as const,
      public_note: "This player has a checked primary game handle."
    };
  }

  if (status === "pending") {
    return {
      value: "Saved",
      tone: "good" as const,
      public_note: "This player has a saved primary game handle. Skillsroom can check it during room review."
    };
  }

  if (status === "rejected") {
    return {
      value: "Needs update",
      tone: "watch" as const,
      public_note: "This player needs to update their primary game handle."
    };
  }

  return {
    value: "Missing",
    tone: "watch" as const,
    public_note: "This player has not added a primary game handle yet."
  };
}

export function buildTrustBadges(input: {
  profileComplete: boolean;
  primaryGameStatus: string | null;
  completedMatches: number;
  disputeRate: number;
  noShowRate: number;
  fundingReliability: number | null;
  evidenceQuality: number | null;
  hasPrivateCaution: boolean;
}): TrustBadge[] {
  const primaryGameHandle = gameHandleBadge(input.primaryGameStatus);
  const badges: TrustBadge[] = [
    {
      key: "verified_profile",
      label: "Verified profile",
      value: input.profileComplete ? "Ready" : "Needs setup",
      tone: input.profileComplete ? "strong" : "watch",
      public_note: input.profileComplete ? "This player has finished the required player setup." : "This player still has profile steps to finish."
    },
    {
      key: "verified_game_handle",
      label: "Game handle check",
      value: primaryGameHandle.value,
      tone: primaryGameHandle.tone,
      public_note: primaryGameHandle.public_note
    },
    {
      key: "completed_matches",
      label: "Completed matches",
      value: input.completedMatches.toString(),
      tone: input.completedMatches >= 20 ? "strong" : input.completedMatches >= 5 ? "good" : "new",
      public_note: input.completedMatches > 0 ? "This is the player's settled match history." : "This player is still building match history."
    },
    {
      key: "dispute_rate",
      label: "Dispute rate",
      value: `${input.disputeRate}%`,
      tone: lowRateTone(input.disputeRate),
      public_note: "Lower is better. This reflects disputes lost against completed matches."
    },
    {
      key: "no_show_rate",
      label: "No-show rate",
      value: `${input.noShowRate}%`,
      tone: lowRateTone(input.noShowRate),
      public_note: "Lower is better. This reflects missed matches against completed matches."
    },
    {
      key: "funding_reliability",
      label: "Payment reliability",
      value: percentage(input.fundingReliability),
      tone: reliabilityTone(input.fundingReliability),
      public_note: typeof input.fundingReliability === "number" ? "This reflects checked payment proof history." : "This player does not have enough checked payment history yet."
    },
    {
      key: "evidence_quality",
      label: "Proof quality",
      value: percentage(input.evidenceQuality),
      tone: reliabilityTone(input.evidenceQuality),
      public_note: typeof input.evidenceQuality === "number" ? "This reflects useful proof attached to past result submissions." : "This player does not have enough proof history yet."
    }
  ];

  if (input.hasPrivateCaution) {
    badges.push({
      key: "extra_review",
      label: "Extra review",
      value: "Active",
      tone: "watch",
      public_note: "Skillsroom may review this player's activity more closely. Private admin details stay hidden."
    });
  }

  return badges;
}

export const profileService = {
  getMe: async (actor: AuthenticatedUser) => {
    await ensureAppUser(actor);
    const [profile, gameAccounts, riskFlags, payoutProfile, payoutHistory, refundHistory] = await Promise.all([
      profileQueries.findProfileByUserId(actor.id),
      profileQueries.listGameAccounts(actor.id),
      profileQueries.listRiskFlags(actor.id),
      profileQueries.findPayoutProfileByUserId(actor.id),
      settlementQueries.listUserPayoutHistory(actor.id),
      settlementQueries.listUserRefundHistory(actor.id)
    ]);

    return {
      user: actor,
      profile,
      payout_profile: payoutProfile,
      game_accounts: gameAccounts,
      risk_flags: riskFlags,
      payout_history: payoutHistory,
      refund_history: refundHistory,
      completion: {
        complete: isProfileComplete({
          username: profile?.username,
          ageConfirmedAt: profile?.age_confirmed_at,
          primaryGameAccountCount: gameAccounts.filter((account) => account.is_primary && account.status !== "disabled").length
        }),
        missing: [
          !profile?.username ? "username" : null,
          !profile?.age_confirmed_at ? "age_confirmation" : null,
          !gameAccounts.some((account) => account.is_primary && account.status !== "disabled") ? "primary_game_account" : null
        ].filter(Boolean)
      }
    };
  },

  getMeSummary: async (actor: AuthenticatedUser) => {
    await ensureAppUser(actor);
    const [profile, gameAccounts, payoutProfile] = await Promise.all([
      profileQueries.findProfileByUserId(actor.id),
      profileQueries.listGameAccounts(actor.id),
      profileQueries.findPayoutProfileByUserId(actor.id)
    ]);
    const primaryGameAccount = gameAccounts.find((account) => account.is_primary && account.status !== "disabled") ?? null;

    return {
      user: actor,
      profile: profile
        ? {
            user_id: profile.user_id,
            username: profile.username,
            display_name: profile.display_name,
            avatar_url: profile.avatar_url,
            region: profile.region,
            city: profile.city,
            campus: profile.campus,
            timezone: profile.timezone,
            reputation_score: profile.reputation_score,
            completed_matches: profile.completed_matches,
            wins: profile.wins,
            losses: profile.losses,
            profile_completed_at: profile.profile_completed_at,
            updated_at: profile.updated_at
          }
        : null,
      payout_profile: payoutProfile
        ? {
            user_id: payoutProfile.user_id,
            recipient_name: payoutProfile.recipient_name,
            bank_name: payoutProfile.bank_name,
            account_number_masked: payoutProfile.account_number_masked,
            currency: payoutProfile.currency,
            updated_at: payoutProfile.updated_at
          }
        : null,
      primary_game_account: primaryGameAccount
        ? {
            id: primaryGameAccount.id,
            game_id: primaryGameAccount.game_id,
            handle: primaryGameAccount.handle,
            platform: primaryGameAccount.platform,
            region: primaryGameAccount.region,
            status: primaryGameAccount.status,
            updated_at: primaryGameAccount.updated_at
          }
        : null,
      game_account_count: gameAccounts.length,
      completion: {
        complete: isProfileComplete({
          username: profile?.username,
          ageConfirmedAt: profile?.age_confirmed_at,
          primaryGameAccountCount: primaryGameAccount ? 1 : 0
        }),
        missing: [
          !profile?.username ? "username" : null,
          !profile?.age_confirmed_at ? "age_confirmation" : null,
          !primaryGameAccount ? "primary_game_account" : null
        ].filter(Boolean)
      }
    };
  },

  getMeGameAccounts: async (actor: AuthenticatedUser) => {
    await ensureAppUser(actor);
    return { game_accounts: await profileQueries.listGameAccounts(actor.id) };
  },

  getMePayoutProfile: async (actor: AuthenticatedUser) => {
    await ensureAppUser(actor);
    return { payout_profile: await profileQueries.findPayoutProfileByUserId(actor.id) };
  },

  getMeSettlementHistory: async (actor: AuthenticatedUser, input: { limit?: number }) => {
    await ensureAppUser(actor);
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
    const [payoutHistory, refundHistory] = await Promise.all([
      settlementQueries.listUserPayoutHistory(actor.id),
      settlementQueries.listUserRefundHistory(actor.id)
    ]);
    return {
      payout_history: payoutHistory.slice(0, limit),
      refund_history: refundHistory.slice(0, limit)
    };
  },

  upsertPayoutProfile: async (input: UpsertPayoutProfileInput): Promise<PlayerPayoutProfile> => {
    const accountNumber = input.accountNumber.replace(/\s+/g, "");
    if (!/^\d{6,20}$/.test(accountNumber)) {
      throw new AppError("Enter a valid bank account number.", 400, "INVALID_ACCOUNT_NUMBER");
    }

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

      const payoutProfile = await profileQueries.upsertPayoutProfile(
        {
          userId: input.actor.id,
          recipientName: input.recipientName,
          bankName: input.bankName,
          accountNumber,
          accountNumberMasked: maskAccountNumber(accountNumber),
          bankCode: input.bankCode,
          payoutNote: input.payoutNote,
          currency: input.currency,
          metadata: input.metadata
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "profile.payout_profile_upserted",
        actor: input.actor,
        message: "Player payout profile upserted.",
        metadata: { currency: payoutProfile.currency }
      });

      return payoutProfile;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  upsertProfile: async (input: UpsertProfileInput) => {
    const usernameNormalized = normalizeUsername(input.username);
    if (usernameNormalized.length < 3) {
      throw new AppError("Username is not valid.", 400, "INVALID_USERNAME");
    }

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          displayName: input.displayName,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const primaryCount = await profileQueries.countPrimaryGameAccounts(input.actor.id, client);
      const ageConfirmedAt = input.ageConfirmed ? new Date() : null;
      const complete = isProfileComplete({
        username: input.username,
        ageConfirmedAt: ageConfirmedAt?.toISOString(),
        primaryGameAccountCount: primaryCount
      });

      const profile = await profileQueries.upsertProfile(
        {
          userId: input.actor.id,
          username: input.username,
          usernameNormalized,
          displayName: input.displayName,
          region: input.region,
          city: input.city,
          campus: input.campus,
          timezone: input.timezone,
          bio: input.bio,
          avatarUrl: input.avatarUrl,
          visibility: input.visibility,
          ageConfirmedAt,
          profileCompletedAt: complete ? new Date() : null,
          metadata: input.metadata
        },
        client
      );
      await communityReferralService.refreshRewardStatusForUser(input.actor.id, client);

      await client.query("COMMIT");
      await securityEventService.record({
        event: "profile.upserted",
        actor: input.actor,
        message: "Player profile upserted.",
        metadata: { profile_complete: Boolean(profile.profile_completed_at) }
      });

      return profile;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  upsertGameAccount: async (input: UpsertGameAccountInput) => {
    const handleNormalized = normalizeGameHandle(input.handle);
    if (handleNormalized.length < 2) {
      throw new AppError("Game handle is not valid.", 400, "INVALID_GAME_HANDLE");
    }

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

      const game = await gameQueries.findBySlug(input.gameSlug, client);
      if (!game || game.status !== "active") {
        throw new AppError("Game is not available.", 404, "GAME_NOT_AVAILABLE");
      }

      if (input.isPrimary) {
        await profileQueries.clearPrimaryGameAccount(input.actor.id, game.id, client);
      }

      const account = await profileQueries.upsertGameAccount(
        {
          userId: input.actor.id,
          gameId: game.id,
          handle: input.handle,
          handleNormalized,
          externalUid: input.externalUid,
          platform: game.platform,
          region: input.region,
          isPrimary: input.isPrimary,
          metadata: input.metadata
        },
        client
      );

      const profile = await profileQueries.findProfileByUserId(input.actor.id, client);
      if (
        profile &&
        isProfileComplete({
          username: profile.username,
          ageConfirmedAt: profile.age_confirmed_at,
          primaryGameAccountCount: await profileQueries.countPrimaryGameAccounts(input.actor.id, client)
        })
      ) {
        await profileQueries.setProfileCompletedAt(input.actor.id, client);
      }
      await communityReferralService.refreshRewardStatusForUser(input.actor.id, client);

      await client.query("COMMIT");
      await securityEventService.record({
        event: "profile.game_account_upserted",
        actor: input.actor,
        message: "Player game account upserted.",
        metadata: { game_slug: input.gameSlug, handle_normalized: handleNormalized }
      });

      return account;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  getAdminProfile: async (userId: string) => {
    const [user, profile, gameAccounts, riskFlags] = await Promise.all([
      appUserQueries.findById(userId),
      profileQueries.findProfileByUserId(userId),
      profileQueries.listGameAccounts(userId),
      profileQueries.listRiskFlags(userId)
    ]);

    if (!user) {
      throw new AppError("User was not found.", 404, "USER_NOT_FOUND");
    }

    return { user, profile, game_accounts: gameAccounts, risk_flags: riskFlags };
  },

  listAdminGameAccounts: async (actor: AuthenticatedUser, status?: "pending" | "verified" | "rejected" | "disabled") => {
    await ensureAppUser(actor);
    return profileQueries.listGameAccountsForAdmin(status);
  },

  reviewGameAccount: async (
    actor: AuthenticatedUser,
    input: {
      accountId: string;
      status: "pending" | "verified" | "rejected" | "disabled";
      verificationNotes?: string;
    }
  ) => {
    await ensureAppUser(actor);
    const account = await profileQueries.updateGameAccountStatus({
      accountId: input.accountId,
      status: input.status,
      verificationNotes: input.verificationNotes,
      verifiedByUserId: actor.id
    });

    await securityEventService.record({
      event: "profile.game_account_reviewed",
      actor,
      message: "Player game account reviewed.",
      metadata: { game_account_id: account.id, target_user_id: account.user_id, status: account.status }
    });

    return account;
  },

  getTrustSummary: async (actor: AuthenticatedUser, userId: string) => {
    await ensureAppUser(actor);
    const summary = await profileQueries.findTrustSummaryByUserId(userId);
    if (!summary) {
      throw new AppError("Player trust summary was not found.", 404, "TRUST_SUMMARY_NOT_FOUND");
    }

    const isSelf = actor.id === userId;
    const isOperator = ["support", "moderator", "admin", "owner"].includes(actor.role);
    const canSeePrivateIdentity = isSelf || isOperator || summary.visibility !== "private";
    const disputeRate = summary.completed_matches > 0 ? Math.round((summary.disputes_lost / summary.completed_matches) * 100) : 0;
    const noShowRate = summary.completed_matches > 0 ? Math.round((summary.no_shows / summary.completed_matches) * 100) : 0;
    const hasPrivateCaution = summary.open_risk_flags > 0 || summary.moderation_status !== "clear";

    return {
      user_id: summary.user_id,
      username: canSeePrivateIdentity ? summary.username : null,
      display_name: canSeePrivateIdentity ? summary.display_name : null,
      reputation_score: summary.reputation_score,
      completed_matches: summary.completed_matches,
      wins: summary.wins,
      losses: summary.losses,
      disputes_opened: summary.disputes_opened,
      disputes_lost: summary.disputes_lost,
      no_shows: summary.no_shows,
      dispute_rate: disputeRate,
      no_show_rate: noShowRate,
      funding_reliability: summary.funding_reliability,
      evidence_quality: summary.evidence_quality,
      profile_complete: Boolean(summary.profile_completed_at),
      primary_game_handle: canSeePrivateIdentity ? summary.primary_game_handle : null,
      primary_game_external_uid: canSeePrivateIdentity ? summary.primary_game_external_uid : null,
      primary_game_status: canSeePrivateIdentity ? summary.primary_game_status : null,
      moderation_status: isOperator || isSelf ? summary.moderation_status : summary.moderation_status === "clear" ? "clear" : "under_review",
      public_trust_note: hasPrivateCaution ? "Extra review may apply. Private admin details stay hidden." : "No extra review signal.",
      open_risk_flags: isOperator ? summary.open_risk_flags : undefined,
      trust_badges: buildTrustBadges({
        profileComplete: Boolean(summary.profile_completed_at),
        primaryGameStatus: canSeePrivateIdentity ? summary.primary_game_status : null,
        completedMatches: summary.completed_matches,
        disputeRate,
        noShowRate,
        fundingReliability: summary.funding_reliability,
        evidenceQuality: summary.evidence_quality,
        hasPrivateCaution
      }),
      trust_level:
        summary.moderation_status === "banned" || summary.moderation_status === "suspended"
          ? "blocked"
          : hasPrivateCaution
            ? "review"
            : summary.profile_completed_at && summary.primary_game_handle
              ? "ready"
              : "incomplete"
    };
  }
};
