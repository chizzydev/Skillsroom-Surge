import { dbPool } from "../../config/db.js";
import type { Queryable } from "../../db/dbTypes.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
export async function requireNetworkOperator(actor: AuthenticatedUser) {
  const u = (
    await dbPool.query("SELECT role,status FROM app_users WHERE id=$1", [
      actor.id,
    ])
  ).rows[0];
  if (!u || u.status !== "active" || !["admin", "owner"].includes(u.role))
    throw new AppError(
      "Operator authority is required.",
      403,
      "NETWORK_OPERATOR_REQUIRED",
    );
}
export async function networkTransaction<T>(
  fn: (db: Queryable) => Promise<T>,
  existingDb?: Queryable,
) {
  const owned = existingDb ? null : await dbPool.connect();
  const db = existingDb ?? owned!;
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout='5s'");
    const value = await fn(db);
    await db.query("COMMIT");
    return value;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    owned?.release();
  }
}
export async function networkAudit(
  db: Queryable,
  input: {
    event: string;
    type: string;
    id: string;
    actor?: AuthenticatedUser;
    from?: string;
    to?: string;
    request?: string;
    idempotency?: string;
    details?: object;
  },
) {
  await db.query(
    `INSERT INTO network_lifecycle_audit(actor_user_id,session_id,event,entity_type,entity_id,previous_state,next_state,request_reference,details,idempotency_reference)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(idempotency_reference) DO NOTHING`,
    [
      input.actor?.id ?? null,
      input.actor?.sessionId ?? null,
      input.event,
      input.type,
      input.id,
      input.from ?? null,
      input.to ?? null,
      input.request ?? null,
      JSON.stringify(input.details ?? {}),
      input.idempotency ?? null,
    ],
  );
}
export async function requireCampaignAuthority(
  campaignId: string,
  actor: AuthenticatedUser,
  db: Queryable,
  lock = false,
) {
  const c = (
    await db.query(
      `SELECT * FROM network_campaigns WHERE id=$1${lock ? " FOR UPDATE" : ""}`,
      [campaignId],
    )
  ).rows[0];
  if (!c)
    throw new AppError(
      "Campaign was not found.",
      404,
      "NETWORK_CAMPAIGN_NOT_FOUND",
    );
  const account = (
    await db.query("SELECT role,status FROM app_users WHERE id=$1", [actor.id])
  ).rows[0];
  if (
    !account ||
    account.status !== "active" ||
    (c.owner_user_id !== actor.id && !["admin", "owner"].includes(account.role))
  )
    throw new AppError(
      "Campaign authority is required.",
      403,
      "NETWORK_CAMPAIGN_FORBIDDEN",
    );
  return c;
}
