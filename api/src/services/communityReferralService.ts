import { createHash } from "node:crypto";
import { dbPool } from "../config/db.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { communityReferralQueries } from "../db/queries/communityReferralQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import type { AuthAttemptContext, AuthenticatedUser } from "../types/auth.js";
import type { CommunityReferralRewardType } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { normalizeUsername } from "../utils/identity.js";

function issuedRewards(snapshot: {
  profile_ready: boolean;
  has_primary_game_account: boolean;
  has_meaningful_activity: boolean;
}): CommunityReferralRewardType[] {
  if (!(snapshot.profile_ready && snapshot.has_primary_game_account && snapshot.has_meaningful_activity)) {
    return [];
  }

  return [
    "profile_badge",
    "waitlist_priority",
    "tournament_invite_eligibility",
    "community_recognition"
  ];
}

function holdReason(snapshot: {
  referred_moderation_status: string | null;
  referrer_moderation_status: string | null;
}) {
  if (snapshot.referred_moderation_status && snapshot.referred_moderation_status !== "clear") {
    return "Referred account requires moderation review.";
  }
  if (snapshot.referrer_moderation_status && snapshot.referrer_moderation_status !== "clear") {
    return "Referrer account requires moderation review.";
  }
  return null;
}

function hashIp(ipAddress?: string) {
  return ipAddress ? createHash("sha256").update(ipAddress).digest("hex") : undefined;
}

async function evaluateForReferredUser(referredUserId: string, db: Queryable) {
  const referral = await communityReferralQueries.findReferralByReferredUserId(referredUserId, db);
  if (!referral) return null;

  const snapshot = await communityReferralQueries.evaluateProgress(referredUserId, db);
  if (!snapshot) return null;

  const rewards = issuedRewards(snapshot);
  const hold = holdReason(snapshot);
  const nextStatus = hold
    ? "reward_held"
    : rewards.length
      ? "reward_issued"
      : "pending_activation";

  const updated = await communityReferralQueries.updateReferralState(
    {
      referralId: referral.id,
      status: nextStatus,
      issuedRewards: rewards,
      eligibilitySnapshot: snapshot,
      holdReason: hold
    },
    db
  );

  await communityReferralQueries.recordEvent(
    {
      referralId: referral.id,
      eventType:
        nextStatus === "reward_held"
          ? "referral.reward_held"
          : nextStatus === "reward_issued"
            ? "referral.reward_issued"
            : "referral.progress_checked",
      actorUserId: referredUserId,
      metadata: { snapshot, issued_rewards: rewards }
    },
    db
  );

  return updated;
}

export const communityReferralService = {
  ensureCodeForUser: async (userId: string, db: Queryable = dbPool) => {
    const profile = await profileQueries.findProfileByUserId(userId, db);
    const seed = profile?.username ? normalizeUsername(profile.username) : undefined;
    return communityReferralQueries.ensureCodeForUser(userId, seed, db);
  },

  attributeReferralOnRegistration: async (
    input: {
      referredUserId: string;
      referralCode?: string;
      context: AuthAttemptContext;
      sourcePath?: string;
      channel?: string;
    },
    db: Queryable
  ) => {
    if (!input.referralCode?.trim()) return null;
    const code = await communityReferralQueries.findCodeByCode(input.referralCode.trim(), db);
    if (!code) throw new AppError("Referral code is not valid.", 400, "REFERRAL_CODE_INVALID");
    if (code.user_id === input.referredUserId) {
      throw new AppError("You cannot use your own referral code.", 409, "SELF_REFERRAL_NOT_ALLOWED");
    }

    const created = await communityReferralQueries.createReferral(
      {
        referrerUserId: code.user_id,
        referredUserId: input.referredUserId,
        referralCodeId: code.id,
        sourcePath: input.sourcePath,
        channel: input.channel,
        signupIpHash: hashIp(input.context.ipAddress),
        signupUserAgent: input.context.userAgent,
        metadata: { attribution: "signup" }
      },
      db
    );

    const referral = created ?? await communityReferralQueries.findReferralByReferredUserId(input.referredUserId, db);
    if (!referral) return null;

    await communityReferralQueries.recordEvent(
      {
        referralId: referral.id,
        eventType: "referral.signup_attributed",
        actorUserId: input.referredUserId,
        metadata: { referral_code: input.referralCode.trim().toUpperCase(), channel: input.channel ?? null }
      },
      db
    );

    return referral;
  },

  refreshRewardStatusForUser: async (referredUserId: string, db: Queryable = dbPool) => evaluateForReferredUser(referredUserId, db),

  getMyReferralProgram: async (actor: AuthenticatedUser) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: actor.id, email: actor.email, role: actor.role, status: actor.status },
        client
      );
      const code = await communityReferralService.ensureCodeForUser(actor.id, client);
      const referrals = await communityReferralQueries.listReferralsForUser(actor.id, client);
      for (const referral of referrals) {
        await evaluateForReferredUser(referral.referred_user_id, client);
      }
      const refreshed = await communityReferralQueries.listReferralsForUser(actor.id, client);
      await client.query("COMMIT");
      return {
        referral_code: code.code,
        referral_path: `/register?ref=${encodeURIComponent(code.code)}`,
        referrals: refreshed,
        summary: {
          total: refreshed.length,
          pending_activation: refreshed.filter((item) => item.status === "pending_activation").length,
          reward_issued: refreshed.filter((item) => item.status === "reward_issued").length,
          reward_held: refreshed.filter((item) => item.status === "reward_held").length
        }
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
};
