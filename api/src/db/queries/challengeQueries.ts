import { dbPool } from "../../config/db.js";
import type { MatchChallenge, MatchChallengeSkillLevel, MatchChallengeStatus, MatchChallengeVisibility } from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type ChallengeListFilters = {
  actorUserId: string;
  scope?: "mine";
  visibility?: MatchChallengeVisibility;
  status?: MatchChallengeStatus;
  gameSlug?: string;
  platform?: string;
  region?: string;
  skillLevel?: MatchChallengeSkillLevel;
  limit?: number;
};

export type MatchChallengeListRow = MatchChallenge & {
  room_code: string;
  room_status: string;
  currency: string;
  entry_amount_minor: number;
  commission_bps: number;
  title: string | null;
  game_slug: string;
  game_name: string;
  ruleset_slug: string | null;
  ruleset_title: string | null;
  creator_username: string | null;
  creator_display_name: string | null;
  creator_profile_verified: boolean;
  creator_game_handle_verified: boolean;
  creator_completed_matches: number;
  creator_wins: number;
  creator_losses: number;
  creator_dispute_rate: number;
  creator_no_show_rate: number;
  creator_funding_reliability: number | null;
  creator_evidence_quality: number | null;
  creator_trust_warning: boolean;
  participant_count: number;
};

export type CreateMatchChallengeInput = {
  matchRoomId: string;
  creatorUserId: string;
  visibility: MatchChallengeVisibility;
  platform: string;
  region: string;
  skillLevel: MatchChallengeSkillLevel;
  creatorTrustScore: number;
  expiresAt?: Date | null;
};

function normalizeSearch(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.toLowerCase() : null;
}

export const challengeQueries = {
  create: async (input: CreateMatchChallengeInput, db: Queryable = dbPool): Promise<MatchChallenge> => {
    const result = await db.query<MatchChallenge>(
      `INSERT INTO match_challenges (
         match_room_id,
         creator_user_id,
         visibility,
         platform,
         region,
         skill_level,
         creator_trust_score,
         expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        input.matchRoomId,
        input.creatorUserId,
        input.visibility,
        input.platform,
        input.region,
        input.skillLevel,
        input.creatorTrustScore,
        input.expiresAt ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Challenge creation failed.");
    return row;
  },

  listMarketplace: async (filters: ChallengeListFilters, db: Queryable = dbPool): Promise<MatchChallengeListRow[]> => {
    const limit = Math.min(Math.max(filters.limit ?? 24, 1), 50);
    const result = await db.query<MatchChallengeListRow>(
      `SELECT
         mc.*,
         mr.room_code,
         mr.status AS room_status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.title,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         pp.username AS creator_username,
         pp.display_name AS creator_display_name,
         COALESCE(pp.profile_completed_at IS NOT NULL, FALSE) AS creator_profile_verified,
         COALESCE(ga.status = 'verified', FALSE) AS creator_game_handle_verified,
         COALESCE(pp.completed_matches, 0)::int AS creator_completed_matches,
         COALESCE(pp.wins, 0)::int AS creator_wins,
         COALESCE(pp.losses, 0)::int AS creator_losses,
         CASE
           WHEN COALESCE(pp.completed_matches, 0) > 0 THEN ROUND((COALESCE(pp.disputes_lost, 0)::numeric / pp.completed_matches::numeric) * 100)::int
           ELSE 0
         END AS creator_dispute_rate,
         CASE
           WHEN COALESCE(pp.completed_matches, 0) > 0 THEN ROUND((COALESCE(pp.no_shows, 0)::numeric / pp.completed_matches::numeric) * 100)::int
           ELSE 0
         END AS creator_no_show_rate,
         funding.reliability AS creator_funding_reliability,
         evidence.quality AS creator_evidence_quality,
         (COALESCE(u.moderation_status, 'clear') <> 'clear' OR COALESCE(risk.open_risk_flags, 0) > 0) AS creator_trust_warning,
         pc.participant_count
       FROM match_challenges mc
       INNER JOIN match_rooms mr ON mr.id = mc.match_room_id
       INNER JOIN app_users u ON u.id = mc.creator_user_id
       INNER JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN player_profiles pp ON pp.user_id = mc.creator_user_id
       LEFT JOIN LATERAL (
         SELECT status
         FROM user_game_accounts
         WHERE user_id = mc.creator_user_id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS open_risk_flags
         FROM user_risk_flags
         WHERE user_id = mc.creator_user_id
           AND status IN ('open', 'reviewing')
       ) risk ON TRUE
       LEFT JOIN LATERAL (
         SELECT
           CASE
             WHEN COUNT(*) FILTER (WHERE status IN ('approved', 'rejected')) > 0
               THEN ROUND((COUNT(*) FILTER (WHERE status = 'approved')::numeric / COUNT(*) FILTER (WHERE status IN ('approved', 'rejected'))::numeric) * 100)::int
             ELSE NULL
           END AS reliability
         FROM manual_funding_submissions
         WHERE user_id = mc.creator_user_id
       ) funding ON TRUE
       LEFT JOIN LATERAL (
         SELECT
           CASE
             WHEN COUNT(*) > 0
               THEN ROUND((COUNT(*) FILTER (WHERE evidence_type IN ('screenshot', 'video', 'link') AND uri IS NOT NULL)::numeric / COUNT(*)::numeric) * 100)::int
             ELSE NULL
           END AS quality
         FROM match_evidence_items
         WHERE submitted_by_user_id = mc.creator_user_id
       ) evidence ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS participant_count
         FROM match_participants
         WHERE match_room_id = mr.id
           AND participant_status = 'joined'
       ) pc ON TRUE
       WHERE ($1::text IS NULL OR mc.visibility = $1)
         AND ($2::text IS NULL OR mc.status = $2)
         AND ($3::text IS NULL OR g.slug = $3)
         AND ($4::text IS NULL OR lower(mc.platform) = $4)
         AND ($5::text IS NULL OR lower(mc.region) = $5)
         AND ($6::text IS NULL OR mc.skill_level = $6)
         AND ($9::text IS NULL OR ($9 = 'mine' AND mc.creator_user_id = $7))
         AND (
           mc.visibility = 'public'
           OR mc.creator_user_id = $7
           OR mc.accepted_by_user_id = $7
         )
         AND (
           mc.status <> 'open'
           OR mc.expires_at IS NULL
           OR mc.expires_at > NOW()
         )
       ORDER BY
         CASE WHEN mc.creator_user_id = $7 THEN 1 ELSE 0 END ASC,
         mc.created_at DESC
       LIMIT $8`,
      [
        filters.visibility ?? null,
        filters.status ?? "open",
        filters.gameSlug ?? null,
        normalizeSearch(filters.platform),
        normalizeSearch(filters.region),
        filters.skillLevel ?? null,
        filters.actorUserId,
        limit,
        filters.scope ?? null
      ]
    );

    return result.rows;
  },

  findByIdForUpdate: async (challengeId: string, db: Queryable): Promise<MatchChallenge | null> => {
    const result = await db.query<MatchChallenge>("SELECT * FROM match_challenges WHERE id = $1 FOR UPDATE", [challengeId]);
    return result.rows[0] ?? null;
  },

  findListRowById: async (challengeId: string, actorUserId: string, db: Queryable = dbPool): Promise<MatchChallengeListRow | null> => {
    const result = await db.query<MatchChallengeListRow>(
      `SELECT
         mc.*,
         mr.room_code,
         mr.status AS room_status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.title,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         pp.username AS creator_username,
         pp.display_name AS creator_display_name,
         COALESCE(pp.profile_completed_at IS NOT NULL, FALSE) AS creator_profile_verified,
         COALESCE(ga.status = 'verified', FALSE) AS creator_game_handle_verified,
         COALESCE(pp.completed_matches, 0)::int AS creator_completed_matches,
         COALESCE(pp.wins, 0)::int AS creator_wins,
         COALESCE(pp.losses, 0)::int AS creator_losses,
         CASE
           WHEN COALESCE(pp.completed_matches, 0) > 0 THEN ROUND((COALESCE(pp.disputes_lost, 0)::numeric / pp.completed_matches::numeric) * 100)::int
           ELSE 0
         END AS creator_dispute_rate,
         CASE
           WHEN COALESCE(pp.completed_matches, 0) > 0 THEN ROUND((COALESCE(pp.no_shows, 0)::numeric / pp.completed_matches::numeric) * 100)::int
           ELSE 0
         END AS creator_no_show_rate,
         funding.reliability AS creator_funding_reliability,
         evidence.quality AS creator_evidence_quality,
         (COALESCE(u.moderation_status, 'clear') <> 'clear' OR COALESCE(risk.open_risk_flags, 0) > 0) AS creator_trust_warning,
         pc.participant_count
       FROM match_challenges mc
       INNER JOIN match_rooms mr ON mr.id = mc.match_room_id
       INNER JOIN app_users u ON u.id = mc.creator_user_id
       INNER JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN player_profiles pp ON pp.user_id = mc.creator_user_id
       LEFT JOIN LATERAL (
         SELECT status
         FROM user_game_accounts
         WHERE user_id = mc.creator_user_id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS open_risk_flags
         FROM user_risk_flags
         WHERE user_id = mc.creator_user_id
           AND status IN ('open', 'reviewing')
       ) risk ON TRUE
       LEFT JOIN LATERAL (
         SELECT
           CASE
             WHEN COUNT(*) FILTER (WHERE status IN ('approved', 'rejected')) > 0
               THEN ROUND((COUNT(*) FILTER (WHERE status = 'approved')::numeric / COUNT(*) FILTER (WHERE status IN ('approved', 'rejected'))::numeric) * 100)::int
             ELSE NULL
           END AS reliability
         FROM manual_funding_submissions
         WHERE user_id = mc.creator_user_id
       ) funding ON TRUE
       LEFT JOIN LATERAL (
         SELECT
           CASE
             WHEN COUNT(*) > 0
               THEN ROUND((COUNT(*) FILTER (WHERE evidence_type IN ('screenshot', 'video', 'link') AND uri IS NOT NULL)::numeric / COUNT(*)::numeric) * 100)::int
             ELSE NULL
           END AS quality
         FROM match_evidence_items
         WHERE submitted_by_user_id = mc.creator_user_id
       ) evidence ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS participant_count
         FROM match_participants
         WHERE match_room_id = mr.id
           AND participant_status = 'joined'
       ) pc ON TRUE
       WHERE mc.id = $1
         AND (
           mc.visibility = 'public'
           OR mc.creator_user_id = $2
           OR mc.accepted_by_user_id = $2
         )
      `,
      [challengeId, actorUserId]
    );

    return result.rows[0] ?? null;
  },

  markAccepted: async (challengeId: string, acceptedByUserId: string, db: Queryable): Promise<MatchChallenge> => {
    const result = await db.query<MatchChallenge>(
      `UPDATE match_challenges
       SET status = 'accepted',
           accepted_by_user_id = $2,
           accepted_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [challengeId, acceptedByUserId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Challenge accept update failed.");
    return row;
  },

  markExpiredOpenChallenges: async (db: Queryable = dbPool): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `WITH expired AS (
         UPDATE match_challenges
         SET status = 'expired',
             updated_at = NOW()
         WHERE status = 'open'
           AND expires_at IS NOT NULL
           AND expires_at <= NOW()
         RETURNING id
       )
       SELECT COUNT(*) AS count FROM expired`
    );

    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  }
};
