import { dbPool } from "../../config/db.js";
import type {
  MatchPayout,
  MatchRefund,
  MatchSettlement,
  PayoutStatus,
  RefundStatus,
  SettlementStatus
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export const settlementQueries = {
  createSettlement: async (
    input: {
      matchRoomId: string;
      resultClaimId: string;
      winnerParticipantId: string;
      winnerUserId: string;
      currency: string;
      grossPoolMinor: number;
      commissionBps: number;
      commissionMinor: number;
      payoutMinor: number;
      reservedByUserId: string;
      notes?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable
  ): Promise<MatchSettlement> => {
    const result = await db.query<MatchSettlement>(
      `INSERT INTO match_settlements (
         match_room_id,
         result_claim_id,
         winner_participant_id,
         winner_user_id,
         currency,
         gross_pool_minor,
         commission_bps,
         commission_minor,
         payout_minor,
         reserved_by_user_id,
         notes,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
       RETURNING *`,
      [
        input.matchRoomId,
        input.resultClaimId,
        input.winnerParticipantId,
        input.winnerUserId,
        input.currency,
        input.grossPoolMinor,
        input.commissionBps,
        input.commissionMinor,
        input.payoutMinor,
        input.reservedByUserId,
        input.notes ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Settlement creation failed.");
    return row;
  },

  createPayout: async (
    input: {
      settlementId: string;
      matchRoomId: string;
      participantId: string;
      userId: string;
      currency: string;
      amountMinor: number;
      queuedByUserId: string;
      recipientName?: string | null;
      bankName?: string | null;
      accountNumber?: string | null;
      accountNumberMasked?: string | null;
      bankCode?: string | null;
      payoutNote?: string | null;
      instructionStatus: "ready" | "missing";
      metadata?: Record<string, unknown>;
    },
    db: Queryable
  ): Promise<MatchPayout> => {
    const result = await db.query<MatchPayout>(
      `INSERT INTO match_payouts (
         settlement_id,
         match_room_id,
         participant_id,
         user_id,
         currency,
         amount_minor,
         queued_by_user_id,
         recipient_name,
         bank_name,
         account_number,
         account_number_masked,
         bank_code,
         payout_note,
         instruction_status,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb)
       RETURNING *`,
      [
        input.settlementId,
        input.matchRoomId,
        input.participantId,
        input.userId,
        input.currency,
        input.amountMinor,
        input.queuedByUserId,
        input.recipientName ?? null,
        input.bankName ?? null,
        input.accountNumber ?? null,
        input.accountNumberMasked ?? null,
        input.bankCode ?? null,
        input.payoutNote ?? null,
        input.instructionStatus,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Payout creation failed.");
    return row;
  },

  findPayoutForUpdate: async (payoutId: string, db: Queryable): Promise<MatchPayout | null> => {
    const result = await db.query<MatchPayout>("SELECT * FROM match_payouts WHERE id = $1 FOR UPDATE", [payoutId]);
    return result.rows[0] ?? null;
  },

  findSettlementForUpdate: async (settlementId: string, db: Queryable): Promise<MatchSettlement | null> => {
    const result = await db.query<MatchSettlement>(
      "SELECT * FROM match_settlements WHERE id = $1 FOR UPDATE",
      [settlementId]
    );
    return result.rows[0] ?? null;
  },

  findSettlementByRoom: async (matchRoomId: string, db: Queryable = dbPool): Promise<MatchSettlement | null> => {
    const result = await db.query<MatchSettlement>(
      "SELECT * FROM match_settlements WHERE match_room_id = $1",
      [matchRoomId]
    );
    return result.rows[0] ?? null;
  },

  updatePayoutStatus: async (
    payoutId: string,
    status: PayoutStatus,
    actorUserId: string,
    payoutReference: string | undefined,
    completionProofUrl: string | undefined,
    db: Queryable
  ): Promise<MatchPayout> => {
    const result = await db.query<MatchPayout>(
      `UPDATE match_payouts
       SET status = $2::payout_status,
           completed_by_user_id = CASE WHEN $2::payout_status = 'completed'::payout_status THEN $3::text ELSE completed_by_user_id END,
           completed_at = CASE WHEN $2::payout_status = 'completed'::payout_status THEN NOW() ELSE completed_at END,
           payout_reference = COALESCE($4::text, payout_reference),
           completion_proof_url = COALESCE($5::text, completion_proof_url),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [payoutId, status, actorUserId, payoutReference ?? null, completionProofUrl ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Payout status update failed.");
    return row;
  },

  updatePayoutInstructions: async (
    input: {
      payoutId: string;
      recipientName: string;
      bankName: string;
      accountNumber: string;
      accountNumberMasked: string;
      bankCode?: string | null;
      payoutNote?: string | null;
    },
    db: Queryable
  ): Promise<MatchPayout> => {
    const result = await db.query<MatchPayout>(
      `UPDATE match_payouts
       SET recipient_name = $2,
           bank_name = $3,
           account_number = $4,
           account_number_masked = $5,
           bank_code = $6,
           payout_note = $7,
           instruction_status = 'ready',
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.payoutId,
        input.recipientName,
        input.bankName,
        input.accountNumber,
        input.accountNumberMasked,
        input.bankCode ?? null,
        input.payoutNote ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Payout instruction update failed.");
    return row;
  },

  updateSettlementStatus: async (
    settlementId: string,
    status: SettlementStatus,
    actorUserId: string,
    db: Queryable
  ): Promise<MatchSettlement> => {
    const result = await db.query<MatchSettlement>(
      `UPDATE match_settlements
       SET status = $2::settlement_status,
           completed_by_user_id = CASE WHEN $2::settlement_status = 'completed'::settlement_status THEN $3::text ELSE completed_by_user_id END,
           completed_at = CASE WHEN $2::settlement_status = 'completed'::settlement_status THEN NOW() ELSE completed_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [settlementId, status, actorUserId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Settlement status update failed.");
    return row;
  },

  createRefund: async (
    input: {
      matchRoomId: string;
      participantId: string;
      userId: string;
      currency: string;
      amountMinor: number;
      reason: string;
      queuedByUserId: string;
      recipientName?: string | null;
      bankName?: string | null;
      accountNumber?: string | null;
      accountNumberMasked?: string | null;
      bankCode?: string | null;
      payoutNote?: string | null;
      instructionStatus: "ready" | "missing";
      metadata?: Record<string, unknown>;
    },
    db: Queryable
  ): Promise<MatchRefund> => {
    const result = await db.query<MatchRefund>(
      `INSERT INTO match_refunds (
         match_room_id,
         participant_id,
         user_id,
         currency,
         amount_minor,
         reason,
         queued_by_user_id,
         recipient_name,
         bank_name,
         account_number,
         account_number_masked,
         bank_code,
         payout_note,
         instruction_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [
        input.matchRoomId,
        input.participantId,
        input.userId,
        input.currency,
        input.amountMinor,
        input.reason,
        input.queuedByUserId,
        input.recipientName ?? null,
        input.bankName ?? null,
        input.accountNumber ?? null,
        input.accountNumberMasked ?? null,
        input.bankCode ?? null,
        input.payoutNote ?? null,
        input.instructionStatus
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Refund creation failed.");
    return row;
  },

  findRefundForUpdate: async (refundId: string, db: Queryable): Promise<MatchRefund | null> => {
    const result = await db.query<MatchRefund>("SELECT * FROM match_refunds WHERE id = $1 FOR UPDATE", [refundId]);
    return result.rows[0] ?? null;
  },

  listRefundsForRoom: async (matchRoomId: string, db: Queryable = dbPool): Promise<MatchRefund[]> => {
    const result = await db.query<MatchRefund>(
      `SELECT *
       FROM match_refunds
       WHERE match_room_id = $1
       ORDER BY created_at ASC`,
      [matchRoomId]
    );
    return result.rows;
  },

  updateRefundStatus: async (
    refundId: string,
    status: RefundStatus,
    actorUserId: string,
    refundReference: string | undefined,
    completionProofUrl: string | undefined,
    db: Queryable
  ): Promise<MatchRefund> => {
    const result = await db.query<MatchRefund>(
      `UPDATE match_refunds
       SET status = $2::refund_status,
           completed_by_user_id = CASE WHEN $2::refund_status = 'completed'::refund_status THEN $3::text ELSE completed_by_user_id END,
           completed_at = CASE WHEN $2::refund_status = 'completed'::refund_status THEN NOW() ELSE completed_at END,
           refund_reference = COALESCE($4::text, refund_reference),
           completion_proof_url = COALESCE($5::text, completion_proof_url),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [refundId, status, actorUserId, refundReference ?? null, completionProofUrl ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Refund status update failed.");
    return row;
  },

  updateRefundInstructions: async (
    input: {
      refundId: string;
      recipientName: string;
      bankName: string;
      accountNumber: string;
      accountNumberMasked: string;
      bankCode?: string | null;
      payoutNote?: string | null;
    },
    db: Queryable
  ): Promise<MatchRefund> => {
    const result = await db.query<MatchRefund>(
      `UPDATE match_refunds
       SET recipient_name = $2,
           bank_name = $3,
           account_number = $4,
           account_number_masked = $5,
           bank_code = $6,
           payout_note = $7,
           instruction_status = 'ready',
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.refundId,
        input.recipientName,
        input.bankName,
        input.accountNumber,
        input.accountNumberMasked,
        input.bankCode ?? null,
        input.payoutNote ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Refund instruction update failed.");
    return row;
  },

  listPayouts: async (status?: PayoutStatus, limit = 25, db: Queryable = dbPool): Promise<MatchPayout[]> => {
    const result = await db.query<MatchPayout>(
      `SELECT
         p.*,
         s.status AS settlement_status,
         r.room_code,
         r.title AS room_title,
         prof.username,
         prof.display_name,
         ga.handle AS primary_game_handle,
         ga.external_uid AS primary_game_external_uid
       FROM match_payouts p
       JOIN match_rooms r ON r.id = p.match_room_id
       LEFT JOIN match_settlements s ON s.id = p.settlement_id
       LEFT JOIN player_profiles prof ON prof.user_id = p.user_id
       LEFT JOIN LATERAL (
         SELECT handle, external_uid
         FROM user_game_accounts
         WHERE user_id = p.user_id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       WHERE ($1::payout_status IS NULL OR p.status = $1)
       ORDER BY p.created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  listRefunds: async (status?: RefundStatus, limit = 25, db: Queryable = dbPool): Promise<MatchRefund[]> => {
    const result = await db.query<MatchRefund>(
      `SELECT
         rf.*,
         r.room_code,
         r.title AS room_title,
         prof.username,
         prof.display_name,
         ga.handle AS primary_game_handle,
         ga.external_uid AS primary_game_external_uid
       FROM match_refunds rf
       JOIN match_rooms r ON r.id = rf.match_room_id
       LEFT JOIN player_profiles prof ON prof.user_id = rf.user_id
       LEFT JOIN LATERAL (
         SELECT handle, external_uid
         FROM user_game_accounts
         WHERE user_id = rf.user_id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       WHERE ($1::refund_status IS NULL OR rf.status = $1)
       ORDER BY rf.created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  listSettlements: async (status?: SettlementStatus, limit = 25, db: Queryable = dbPool): Promise<MatchSettlement[]> => {
    const result = await db.query<MatchSettlement>(
      `SELECT
         s.*,
         r.room_code,
         r.title AS room_title,
         prof.username AS winner_username,
         prof.display_name AS winner_display_name,
         ga.handle AS winner_primary_game_handle,
         ga.external_uid AS winner_primary_game_external_uid
       FROM match_settlements s
       JOIN match_rooms r ON r.id = s.match_room_id
       LEFT JOIN player_profiles prof ON prof.user_id = s.winner_user_id
       LEFT JOIN LATERAL (
         SELECT handle, external_uid
         FROM user_game_accounts
         WHERE user_id = s.winner_user_id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       WHERE ($1::settlement_status IS NULL OR s.status = $1)
       ORDER BY s.created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  listUserPayoutHistory: async (userId: string, db: Queryable = dbPool): Promise<MatchPayout[]> => {
    const result = await db.query<MatchPayout>(
      `SELECT
         p.*,
         s.status AS settlement_status,
         r.room_code,
         r.title AS room_title
       FROM match_payouts p
       JOIN match_rooms r ON r.id = p.match_room_id
       LEFT JOIN match_settlements s ON s.id = p.settlement_id
       WHERE p.user_id = $1
       ORDER BY p.created_at DESC
       LIMIT 50`,
      [userId]
    );
    return result.rows;
  },

  listUserRefundHistory: async (userId: string, db: Queryable = dbPool): Promise<MatchRefund[]> => {
    const result = await db.query<MatchRefund>(
      `SELECT
         rf.*,
         r.room_code,
         r.title AS room_title
       FROM match_refunds rf
       JOIN match_rooms r ON r.id = rf.match_room_id
       WHERE rf.user_id = $1
       ORDER BY rf.created_at DESC
       LIMIT 50`,
      [userId]
    );
    return result.rows;
  },

  listAutoReserveCandidates: async (
    db: Queryable = dbPool
  ): Promise<Array<{ match_room_id: string; result_claim_id: string; resolved_by_user_id: string | null }>> => {
    const result = await db.query<{ match_room_id: string; result_claim_id: string; resolved_by_user_id: string | null }>(
      `SELECT
         r.id AS match_room_id,
         c.id AS result_claim_id,
         c.resolved_by_user_id
       FROM match_rooms r
       JOIN match_result_claims c
         ON c.match_room_id = r.id
        AND c.status = 'admin_approved'
       LEFT JOIN match_settlements s
         ON s.match_room_id = r.id
       WHERE r.status = 'settlement_pending'
         AND s.id IS NULL
       ORDER BY COALESCE(c.resolved_at, c.updated_at, c.created_at) ASC
       LIMIT 25`
    );
    return result.rows;
  }
};
