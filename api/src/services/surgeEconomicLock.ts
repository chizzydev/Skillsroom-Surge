import type { PoolClient } from "pg";
import type { Queryable } from "../db/dbTypes.js";
import { dbPool } from "../config/db.js";
import { AppError } from "../utils/AppError.js";
import { surgeRewardEntitlementQueries } from "../db/queries/surgeRewardEntitlementQueries.js";

export async function lockQualificationForDecision(resultClaimId: string, db: Queryable) {
  await db.query("SET LOCAL lock_timeout='5s'");
  const row = (
    await db.query<{ id: string }>("SELECT id FROM surge_participation_qualifications WHERE result_claim_id=$1", [
      resultClaimId,
    ])
  ).rows[0];
  if (row) await db.query("SELECT pg_advisory_xact_lock(hashtextextended('surge-economic:' || $1::text,0))", [row.id]);
}

// Session ownership spans reservation COMMIT and broadcast, while decisions use the same xact lock.
// Always release (or destroy the connection) so a pool can never inherit a session lock.
export async function withSurgeEconomicLock<T>(
  id: string,
  recipient: string,
  action: (client: PoolClient) => Promise<T>,
  releaseRuntimeLocks?: (client: PoolClient) => Promise<void>,
) {
  const client = await dbPool.connect();
  let key: string | undefined;
  let held = false;
  let walletHeld = false;
  let destroy = false;
  try {
    const before = await surgeRewardEntitlementQueries.findByIdForRecipient(id, recipient, client);
    if (!before) throw new AppError("Reward entitlement was not found.", 404, "SURGE_REWARD_ENTITLEMENT_NOT_FOUND");
    key = before.qualification_id;
    await client.query("SET lock_timeout='5s'");
    await client.query("SELECT pg_advisory_lock(hashtextextended('network-wallet-user:' || $1::text,0))", [recipient]);
    walletHeld = true;
    await client.query("SELECT pg_advisory_lock(hashtextextended('surge-economic:' || $1::text,0))", [key]);
    held = true;
    return await action(client);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {
      destroy = true;
    });
    if ((error as { code?: string }).code === "55P03")
      throw new AppError("This reward is being updated. Retry the same request.", 409, "SURGE_ECONOMIC_BUSY");
    throw error;
  } finally {
    if (releaseRuntimeLocks)
      await releaseRuntimeLocks(client).catch(() => { destroy = true; });
    if (held)
      await client
        .query("SELECT pg_advisory_unlock(hashtextextended('surge-economic:' || $1::text,0))", [key])
        .catch(() => {
          destroy = true;
        });
    if (walletHeld)
      await client.query("SELECT pg_advisory_unlock(hashtextextended('network-wallet-user:' || $1::text,0))", [recipient]).catch(() => { destroy = true; });
    await client.query("RESET lock_timeout").catch(() => {
      destroy = true;
    });
    client.release(destroy);
  }
}

export async function assertSurgePayable(id: string, recipient: string, db: Queryable) {
  const result = await db.query<{ payable: boolean }>(
    `SELECT
    q.status='qualified' AND so.status='accepted' AND so.recipient_user_id=e.recipient_user_id
    AND so.demand_id=e.surge_demand_id AND q.surge_offer_id=e.surge_offer_id
    AND q.match_room_id=e.match_room_id AND q.recipient_user_id=e.recipient_user_id
    AND so.incentive_tier IN ('match_boost','surge','final_call')
    AND so.incentive_reference_usd=e.reference_reward_usd
    AND e.status<>'cancelled' AND e.authorization_status='eligible'
    AND rc.match_room_id=q.match_room_id AND rc.status IN ('opponent_agreed','admin_approved')
    AND (q.qualification_source='opponent_agreement' OR (q.qualification_source='adjudication' AND rc.status='admin_approved'))
    AND EXISTS(SELECT 1 FROM match_evidence_items proof WHERE proof.result_claim_id=rc.id AND proof.evidence_type='screenshot' AND proof.uri IS NOT NULL)
    AND EXISTS(SELECT 1 FROM match_participants mp WHERE mp.match_room_id=e.match_room_id AND mp.user_id=e.recipient_user_id AND mp.participant_status='joined')
    AND mr.entry_amount_minor=0 AND mr.status NOT IN ('voided','cancelled','refunded')
    AND EXISTS(SELECT 1 FROM app_users u WHERE u.id=e.recipient_user_id AND u.status='active' AND u.moderation_status NOT IN ('restricted','suspended','banned'))
    AND NOT EXISTS(SELECT 1 FROM room_moderation_holds h WHERE h.match_room_id=e.match_room_id AND h.status='active') AS payable
    FROM surge_reward_entitlements e JOIN surge_participation_qualifications q ON q.id=e.qualification_id
    JOIN surge_offers so ON so.id=e.surge_offer_id JOIN match_result_claims rc ON rc.id=q.result_claim_id
    JOIN match_rooms mr ON mr.id=e.match_room_id WHERE e.id=$1 AND e.recipient_user_id=$2`,
    [id, recipient],
  );
  if (!result.rows[0]?.payable)
    throw new AppError(
      "This reward is not backed by currently qualified participation.",
      409,
      "SURGE_QUALIFICATION_NOT_PAYABLE",
    );
}
