import { dbPool } from "../../config/db.js";
import type { Queryable } from "../dbTypes.js";

export type SurgeParticipationQualificationStatus = "pending" | "qualified" | "blocked" | "revoked";
export type SurgeParticipationQualificationSource =
  | "result_claim_pending"
  | "opponent_agreement"
  | "opponent_dispute"
  | "adjudication"
  | "result_rejected"
  | "match_voided";

export type SurgeParticipationQualification = {
  id: string;
  surge_offer_id: string;
  surge_demand_id: string;
  match_room_id: string;
  recipient_user_id: string;
  result_claim_id: string | null;
  status: SurgeParticipationQualificationStatus;
  qualification_source: SurgeParticipationQualificationSource;
  qualified_at: string | null;
  blocked_at: string | null;
  revoked_at: string | null;
  resolved_by_user_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type SurgeParticipationQualificationCard = SurgeParticipationQualification & {
  room_code: string;
  title: string | null;
  game_slug: string | null;
  game_name: string | null;
  incentive_tier: string;
  incentive_reference_usd: string | null;
};

export const surgeQualificationQueries = {
  ensurePendingForClaim: async (
    input: { matchRoomId: string; resultClaimId: string },
    db: Queryable
  ): Promise<SurgeParticipationQualification | null> => {
    const result = await db.query<SurgeParticipationQualification>(
      `INSERT INTO surge_participation_qualifications (
         surge_offer_id,
         surge_demand_id,
         match_room_id,
         recipient_user_id,
         result_claim_id,
         status,
         qualification_source,
         metadata
       )
       SELECT
         so.id,
         so.demand_id,
         sd.match_room_id,
         so.recipient_user_id,
         $2::uuid,
         'pending',
         'result_claim_pending',
         jsonb_build_object(
           'surge_offer_id', so.id,
           'surge_demand_id', so.demand_id,
           'result_claim_id', $2::uuid,
           'qualification_law', 'resolved_competitive_activity_required'
         )
       FROM surge_offers so
       INNER JOIN surge_demands sd ON sd.id = so.demand_id
       WHERE sd.match_room_id = $1
         AND so.status = 'accepted'
       ORDER BY so.accepted_at DESC NULLS LAST, so.updated_at DESC
       LIMIT 1
       ON CONFLICT (surge_offer_id) DO UPDATE SET
         result_claim_id = EXCLUDED.result_claim_id,
         status = CASE
           WHEN surge_participation_qualifications.status = 'qualified'
             THEN surge_participation_qualifications.status
           ELSE 'pending'
         END,
         qualification_source = CASE
           WHEN surge_participation_qualifications.status = 'qualified'
             THEN surge_participation_qualifications.qualification_source
           ELSE 'result_claim_pending'
         END,
         qualified_at = CASE
           WHEN surge_participation_qualifications.status = 'qualified'
             THEN surge_participation_qualifications.qualified_at
           ELSE NULL
         END,
         blocked_at = CASE
           WHEN surge_participation_qualifications.status = 'qualified'
             THEN surge_participation_qualifications.blocked_at
           ELSE NULL
         END,
         revoked_at = CASE
           WHEN surge_participation_qualifications.status = 'qualified'
             THEN surge_participation_qualifications.revoked_at
           ELSE NULL
         END,
         resolved_by_user_id = CASE
           WHEN surge_participation_qualifications.status = 'qualified'
             THEN surge_participation_qualifications.resolved_by_user_id
           ELSE NULL
         END,
         metadata = surge_participation_qualifications.metadata || EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [input.matchRoomId, input.resultClaimId]
    );
    return result.rows[0] ?? null;
  },

  markQualified: async (
    input: { resultClaimId: string; source: "opponent_agreement" | "adjudication"; actorUserId: string },
    db: Queryable
  ): Promise<SurgeParticipationQualification | null> => {
    const result = await db.query<SurgeParticipationQualification>(
      `UPDATE surge_participation_qualifications
       SET status = 'qualified',
           qualification_source = $2,
           qualified_at = NOW(),
           blocked_at = NULL,
           revoked_at = NULL,
           resolved_by_user_id = $3,
           metadata = metadata || jsonb_build_object('qualified_from_result_claim_id', $1),
           updated_at = NOW()
       WHERE result_claim_id = $1
         AND status <> 'qualified'
       RETURNING *`,
      [input.resultClaimId, input.source, input.actorUserId]
    );
    return result.rows[0] ?? null;
  },

  markBlocked: async (
    input: { resultClaimId: string; actorUserId: string },
    db: Queryable
  ): Promise<SurgeParticipationQualification | null> => {
    const result = await db.query<SurgeParticipationQualification>(
      `UPDATE surge_participation_qualifications
       SET status = 'blocked',
           qualification_source = 'opponent_dispute',
           blocked_at = NOW(),
           revoked_at = NULL,
           resolved_by_user_id = $2,
           metadata = metadata || jsonb_build_object('blocked_from_result_claim_id', $1),
           updated_at = NOW()
       WHERE result_claim_id = $1
         AND status <> 'blocked'
       RETURNING *`,
      [input.resultClaimId, input.actorUserId]
    );
    return result.rows[0] ?? null;
  },

  markRevoked: async (
    input: {
      resultClaimId: string;
      source: "result_rejected" | "match_voided";
      actorUserId: string;
    },
    db: Queryable
  ): Promise<SurgeParticipationQualification | null> => {
    const result = await db.query<SurgeParticipationQualification>(
      `UPDATE surge_participation_qualifications
       SET status = 'revoked',
           qualification_source = $2,
           revoked_at = NOW(),
           resolved_by_user_id = $3,
           metadata = metadata || jsonb_build_object('revoked_from_result_claim_id', $1),
           updated_at = NOW()
       WHERE result_claim_id = $1
         AND status <> 'revoked'
       RETURNING *`,
      [input.resultClaimId, input.source, input.actorUserId]
    );
    return result.rows[0] ?? null;
  },

  listForUser: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<SurgeParticipationQualificationCard[]> => {
    const result = await db.query<SurgeParticipationQualificationCard>(
      `SELECT spq.*,
              mr.room_code,
              mr.title,
              g.slug AS game_slug,
              g.name AS game_name,
              so.incentive_tier,
              so.incentive_reference_usd
       FROM surge_participation_qualifications spq
       INNER JOIN surge_offers so ON so.id = spq.surge_offer_id
       INNER JOIN surge_demands sd ON sd.id = spq.surge_demand_id
       INNER JOIN match_rooms mr ON mr.id = spq.match_room_id
       LEFT JOIN games g ON g.id = sd.game_id
       WHERE spq.recipient_user_id = $1
       ORDER BY spq.updated_at DESC
       LIMIT 20`,
      [userId]
    );
    return result.rows;
  }
};
