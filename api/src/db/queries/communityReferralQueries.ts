import { randomBytes } from "node:crypto";
import { dbPool } from "../../config/db.js";
import type { CommunityReferral, CommunityReferralCode, CommunityReferralEvent, CommunityReferralRewardType } from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

function generateCode() {
  return randomBytes(4).toString("hex").toUpperCase();
}

export type ReferralSummaryRow = CommunityReferral & {
  code: string;
  referred_username: string | null;
  referred_display_name: string | null;
};

export type ReferralProgressSnapshot = {
  profile_ready: boolean;
  has_primary_game_account: boolean;
  has_meaningful_activity: boolean;
  referred_moderation_status: string | null;
  referrer_moderation_status: string | null;
};

export const communityReferralQueries = {
  findCodeByUserId: async (userId: string, db: Queryable = dbPool): Promise<CommunityReferralCode | null> => {
    const result = await db.query<CommunityReferralCode>(
      `SELECT * FROM community_referral_codes WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    return result.rows[0] ?? null;
  },

  findCodeByCode: async (code: string, db: Queryable = dbPool): Promise<CommunityReferralCode | null> => {
    const result = await db.query<CommunityReferralCode>(
      `SELECT * FROM community_referral_codes WHERE UPPER(code) = UPPER($1) AND status = 'active' LIMIT 1`,
      [code]
    );
    return result.rows[0] ?? null;
  },

  ensureCodeForUser: async (userId: string, preferredSeed?: string, db: Queryable = dbPool): Promise<CommunityReferralCode> => {
    const existing = await communityReferralQueries.findCodeByUserId(userId, db);
    if (existing) return existing;

    const base = (preferredSeed || "SR").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6) || "SR";
    for (let attempt = 0; attempt < 15; attempt += 1) {
      const code = `${base}${generateCode()}`.slice(0, 12);
      try {
        const result = await db.query<CommunityReferralCode>(
          `INSERT INTO community_referral_codes (user_id, code)
           VALUES ($1, $2)
           RETURNING *`,
          [userId, code]
        );
        const row = result.rows[0];
        if (!row) throw new Error("Referral code creation failed.");
        return row;
      } catch (error) {
        const duplicate = typeof error === "object" && error !== null && "code" in error && (error as { code?: string }).code === "23505";
        if (!duplicate) throw error;
      }
    }

    throw new Error("Referral code generation failed.");
  },

  findReferralByReferredUserId: async (referredUserId: string, db: Queryable = dbPool): Promise<CommunityReferral | null> => {
    const result = await db.query<CommunityReferral>(
      `SELECT * FROM community_referrals WHERE referred_user_id = $1 LIMIT 1`,
      [referredUserId]
    );
    return result.rows[0] ?? null;
  },

  createReferral: async (
    input: {
      referrerUserId: string;
      referredUserId: string;
      referralCodeId: string;
      sourcePath?: string;
      channel?: string;
      signupIpHash?: string;
      signupUserAgent?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<CommunityReferral | null> => {
    const result = await db.query<CommunityReferral>(
      `INSERT INTO community_referrals (
         referrer_user_id,
         referred_user_id,
         referral_code_id,
         source_path,
         channel,
         signup_ip_hash,
         signup_user_agent,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (referred_user_id) DO NOTHING
       RETURNING *`,
      [
        input.referrerUserId,
        input.referredUserId,
        input.referralCodeId,
        input.sourcePath ?? null,
        input.channel ?? null,
        input.signupIpHash ?? null,
        input.signupUserAgent ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    return result.rows[0] ?? null;
  },

  recordEvent: async (
    input: { referralId: string; eventType: string; actorUserId?: string; metadata?: Record<string, unknown> },
    db: Queryable = dbPool
  ): Promise<CommunityReferralEvent> => {
    const result = await db.query<CommunityReferralEvent>(
      `INSERT INTO community_referral_events (referral_id, event_type, actor_user_id, metadata)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING *`,
      [input.referralId, input.eventType, input.actorUserId ?? null, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Referral event creation failed.");
    return row;
  },

  listReferralsForUser: async (userId: string, db: Queryable = dbPool): Promise<ReferralSummaryRow[]> => {
    const result = await db.query<ReferralSummaryRow>(
      `SELECT
         cr.*,
         crc.code,
         pp.username AS referred_username,
         pp.display_name AS referred_display_name
       FROM community_referrals cr
       INNER JOIN community_referral_codes crc ON crc.id = cr.referral_code_id
       LEFT JOIN player_profiles pp ON pp.user_id = cr.referred_user_id
       WHERE cr.referrer_user_id = $1
       ORDER BY cr.created_at DESC`,
      [userId]
    );
    return result.rows;
  },

  evaluateProgress: async (referredUserId: string, db: Queryable = dbPool): Promise<ReferralProgressSnapshot | null> => {
    const result = await db.query<ReferralProgressSnapshot>(
      `SELECT
         COALESCE(p.profile_completed_at IS NOT NULL, FALSE) AS profile_ready,
         COALESCE((
           SELECT COUNT(*) > 0
           FROM user_game_accounts uga
           WHERE uga.user_id = cr.referred_user_id
             AND uga.is_primary = TRUE
             AND uga.status <> 'disabled'
         ), FALSE) AS has_primary_game_account,
         COALESCE((
           EXISTS (
             SELECT 1
             FROM match_rooms mr
             WHERE mr.created_by_user_id = cr.referred_user_id
           ) OR EXISTS (
             SELECT 1
             FROM match_participants mp
             WHERE mp.user_id = cr.referred_user_id
               AND mp.participant_status = 'joined'
           ) OR EXISTS (
             SELECT 1
             FROM tournament_entries te
             WHERE te.captain_user_id = cr.referred_user_id
               AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated')
           )
         ), FALSE) AS has_meaningful_activity,
         referred_user.moderation_status AS referred_moderation_status,
         referrer_user.moderation_status AS referrer_moderation_status
       FROM community_referrals cr
       INNER JOIN app_users referred_user ON referred_user.id = cr.referred_user_id
       INNER JOIN app_users referrer_user ON referrer_user.id = cr.referrer_user_id
       LEFT JOIN player_profiles p ON p.user_id = cr.referred_user_id
       WHERE cr.referred_user_id = $1
       LIMIT 1`,
      [referredUserId]
    );
    return result.rows[0] ?? null;
  },

  updateReferralState: async (
    input: {
      referralId: string;
      status: CommunityReferral["status"];
      issuedRewards: CommunityReferralRewardType[];
      eligibilitySnapshot: Record<string, unknown>;
      holdReason?: string | null;
      rejectionReason?: string | null;
    },
    db: Queryable = dbPool
  ): Promise<CommunityReferral> => {
    const result = await db.query<CommunityReferral>(
      `UPDATE community_referrals
       SET status = $2,
           issued_rewards = $3::jsonb,
           eligibility_snapshot = $4::jsonb,
           hold_reason = $5,
           rejection_reason = $6,
           activated_at = CASE
             WHEN $2 IN ('reward_eligible', 'reward_issued', 'reward_held') THEN COALESCE(activated_at, NOW())
             ELSE activated_at
           END,
           eligible_at = CASE
             WHEN $2 IN ('reward_eligible', 'reward_issued') THEN COALESCE(eligible_at, NOW())
             ELSE eligible_at
           END,
           issued_at = CASE
             WHEN $2 = 'reward_issued' THEN COALESCE(issued_at, NOW())
             ELSE issued_at
           END,
           held_at = CASE
             WHEN $2 = 'reward_held' THEN COALESCE(held_at, NOW())
             ELSE held_at
           END,
           rejected_at = CASE
             WHEN $2 = 'rejected' THEN COALESCE(rejected_at, NOW())
             ELSE rejected_at
           END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.referralId,
        input.status,
        JSON.stringify(input.issuedRewards),
        JSON.stringify(input.eligibilitySnapshot),
        input.holdReason ?? null,
        input.rejectionReason ?? null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Referral state update failed.");
    return row;
  }
};
