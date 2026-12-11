import { dbPool } from "../../config/db.js";
import type { Queryable } from "../dbTypes.js";

export type SurgeRewardEntitlementStatus = "pending_quote" | "quoted" | "payout_pending" | "paid" | "cancelled";

export type SurgeRewardEntitlement = {
  id: string;
  qualification_id: string;
  surge_offer_id: string;
  surge_demand_id: string;
  match_room_id: string;
  recipient_user_id: string;
  reference_reward_usd: string;
  coin_id: string;
  status: SurgeRewardEntitlementStatus;
  authorization_status: "eligible" | "pending" | "blocked" | "revoked";
  quote_price_usd: string | null;
  quote_timestamp: string | null;
  reward_lamports: string | null;
  wallet_address: string | null;
  transaction_signature: string | null;
  paid_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type SurgeRewardEntitlementCard = SurgeRewardEntitlement & {
  room_code: string;
  title: string | null;
  game_slug: string | null;
  game_name: string | null;
  incentive_tier: "match_boost" | "surge" | "final_call";
  qualification_source: string;
};

export const surgeRewardEntitlementQueries = {
  ensureForQualification: async (
    qualificationId: string,
    db: Queryable,
  ): Promise<{
    entitlement: SurgeRewardEntitlement | null;
    created: boolean;
  }> => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('surge-economic:' || $1::text,0))", [
      qualificationId,
    ]);
    const existing = (
      await db.query<SurgeRewardEntitlement>("SELECT * FROM surge_reward_entitlements WHERE qualification_id=$1", [
        qualificationId,
      ])
    ).rows[0];
    if (existing) return { entitlement: existing, created: false };
    const result = await db.query<SurgeRewardEntitlement & { created: boolean }>(
      `WITH eligible AS (
         SELECT spq.id AS qualification_id,
                spq.surge_offer_id,
                spq.surge_demand_id,
                spq.match_room_id,
                spq.recipient_user_id,
                spq.qualification_source,
                so.incentive_tier,
                so.incentive_reference_usd
         FROM surge_participation_qualifications spq
         INNER JOIN surge_offers so ON so.id = spq.surge_offer_id
         INNER JOIN match_result_claims rc ON rc.id=spq.result_claim_id AND rc.match_room_id=spq.match_room_id
         WHERE spq.id = $1::uuid
           AND spq.status = 'qualified'
           AND so.status='accepted'
           AND so.recipient_user_id=spq.recipient_user_id
           AND rc.status IN ('opponent_agreed','admin_approved')
           AND EXISTS(SELECT 1 FROM match_evidence_items proof WHERE proof.result_claim_id=rc.id AND proof.evidence_type='screenshot' AND proof.uri IS NOT NULL)
           AND so.incentive_tier IN ('match_boost','surge','final_call')
           AND so.incentive_reference_usd IS NOT NULL
           AND so.incentive_reference_usd > 0
       ), inserted AS (
         INSERT INTO surge_reward_entitlements (
           qualification_id,
           surge_offer_id,
           surge_demand_id,
           match_room_id,
           recipient_user_id,
           reference_reward_usd,
           coin_id,
           status,
           metadata
         )
         SELECT qualification_id,
                surge_offer_id,
                surge_demand_id,
                match_room_id,
                recipient_user_id,
                incentive_reference_usd,
                'solana',
                'pending_quote',
                jsonb_build_object(
                  'created_from', 'qualified_participation',
                  'qualification_source', qualification_source,
                  'incentive_tier', incentive_tier
                )
         FROM eligible
         ON CONFLICT (qualification_id) DO NOTHING
         RETURNING *
       )
       SELECT inserted.*, TRUE AS created
       FROM inserted
       UNION ALL
       SELECT existing.*, FALSE AS created
       FROM surge_reward_entitlements existing
       WHERE existing.qualification_id = $1::uuid
         AND NOT EXISTS (SELECT 1 FROM inserted)
       LIMIT 1`,
      [qualificationId],
    );
    const row = result.rows[0];
    if (!row) return { entitlement: null, created: false };
    const { created, ...entitlement } = row;
    return { entitlement, created };
  },

  findByIdForRecipient: async (
    entitlementId: string,
    userId: string,
    db: Queryable = dbPool,
  ): Promise<SurgeRewardEntitlement | null> => {
    const result = await db.query<SurgeRewardEntitlement>(
      `SELECT * FROM surge_reward_entitlements WHERE id = $1::uuid AND recipient_user_id = $2::text LIMIT 1`,
      [entitlementId, userId],
    );
    return result.rows[0] ?? null;
  },

  findByIdForRecipientForUpdate: async (
    entitlementId: string,
    userId: string,
    db: Queryable,
  ): Promise<SurgeRewardEntitlement | null> => {
    const result = await db.query<SurgeRewardEntitlement>(
      `SELECT * FROM surge_reward_entitlements WHERE id = $1::uuid AND recipient_user_id = $2::text FOR UPDATE`,
      [entitlementId, userId],
    );
    return result.rows[0] ?? null;
  },

  lockQuoteIfPending: async (
    input: {
      entitlementId: string;
      priceUsd: string | number;
      quoteTimestamp: string;
      rewardLamports: number;
      metadata: Record<string, unknown>;
    },
    db: Queryable,
  ): Promise<SurgeRewardEntitlement | null> => {
    const result = await db.query<SurgeRewardEntitlement>(
      `UPDATE surge_reward_entitlements
       SET status = 'quoted',
           quote_price_usd = $2::numeric,
           quote_timestamp = $3::timestamptz,
           reward_lamports = $4::bigint,
           metadata = metadata || $5::jsonb,
           updated_at = NOW()
       WHERE id = $1::uuid
         AND status = 'pending_quote'
         AND quote_price_usd IS NULL
         AND reward_lamports IS NULL
       RETURNING *`,
      [input.entitlementId, input.priceUsd, input.quoteTimestamp, input.rewardLamports, JSON.stringify(input.metadata)],
    );
    return result.rows[0] ?? null;
  },

  reservePayoutIfQuoted: async (
    input: {
      entitlementId: string;
      walletAddress: string;
      transactionSignature: string;
      metadata: Record<string, unknown>;
    },
    db: Queryable,
  ): Promise<SurgeRewardEntitlement | null> => {
    const result = await db.query<SurgeRewardEntitlement>(
      `UPDATE surge_reward_entitlements
       SET status = 'payout_pending',
           wallet_address = $2::text,
           transaction_signature = $3::text,
           metadata = metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $1::uuid
         AND status = 'quoted'
         AND reward_lamports IS NOT NULL
         AND quote_price_usd IS NOT NULL
         AND quote_timestamp IS NOT NULL
         AND transaction_signature IS NULL
       RETURNING *`,
      [input.entitlementId, input.walletAddress, input.transactionSignature, JSON.stringify(input.metadata)],
    );
    return result.rows[0] ?? null;
  },

  markPaidIfPending: async (
    input: {
      entitlementId: string;
      transactionSignature: string;
      metadata: Record<string, unknown>;
    },
    db: Queryable,
  ): Promise<SurgeRewardEntitlement | null> => {
    const result = await db.query<SurgeRewardEntitlement>(
      `UPDATE surge_reward_entitlements
       SET status = 'paid',
           paid_at = COALESCE(paid_at, NOW()),
           metadata = metadata || $3::jsonb,
           updated_at = NOW()
       WHERE id = $1::uuid
         AND status = 'payout_pending'
         AND transaction_signature = $2::text
       RETURNING *`,
      [input.entitlementId, input.transactionSignature, JSON.stringify(input.metadata)],
    );
    return result.rows[0] ?? null;
  },

  listForUser: async (userId: string, db: Queryable = dbPool): Promise<SurgeRewardEntitlementCard[]> => {
    const result = await db.query<SurgeRewardEntitlementCard>(
      `SELECT sre.*,
              mr.room_code,
              mr.title,
              g.slug AS game_slug,
              g.name AS game_name,
              so.incentive_tier,
              spq.qualification_source
       FROM surge_reward_entitlements sre
       INNER JOIN surge_participation_qualifications spq ON spq.id = sre.qualification_id
       INNER JOIN surge_offers so ON so.id = sre.surge_offer_id
       INNER JOIN surge_demands sd ON sd.id = sre.surge_demand_id
       INNER JOIN match_rooms mr ON mr.id = sre.match_room_id
       LEFT JOIN games g ON g.id = sd.game_id
       WHERE sre.recipient_user_id = $1
       ORDER BY sre.updated_at DESC
       LIMIT 20`,
      [userId],
    );
    return result.rows;
  },
};
