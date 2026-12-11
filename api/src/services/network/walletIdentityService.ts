import {
  createHash,
  randomBytes,
  randomUUID,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { dbPool } from "../../config/db.js";
import { env } from "../../config/env.js";
import type { Queryable } from "../../db/dbTypes.js";
import { appUserQueries } from "../../db/queries/appUserQueries.js";
import { buildSessionResponse } from "../ownedAuthService.js";
import type {
  AuthenticatedUser,
  AuthAttemptContext,
} from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
import {
  walletMessage,
  verifyWalletProof,
  type WalletPurpose,
} from "./walletProtocol.js";

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const error = (message: string, code: string, status = 409) =>
  new AppError(message, status, code);
const deliveryKey = () =>
  createHash("sha256")
    .update("skillsroom-wallet-delivery-v1\0")
    .update(env.SKILL_ROOMS_ACCESS_TOKEN_SECRET)
    .digest();
function encrypt(value: unknown, challenge: string) {
  if (
    env.NODE_ENV === "production" &&
    (env.SKILL_ROOMS_ACCESS_TOKEN_SECRET.length < 32 ||
      env.SKILL_ROOMS_ACCESS_TOKEN_SECRET.includes("change-before-production"))
  )
    throw error(
      "Configure a strong owned-auth secret before enabling wallet login.",
      "WALLET_DELIVERY_NOT_CONFIGURED",
      503,
    );
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", deliveryKey(), iv);
  cipher.setAAD(Buffer.from(challenge));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
    "base64",
  );
}
function decrypt(value: string, challenge: string) {
  const bytes = Buffer.from(value, "base64"),
    cipher = createDecipheriv(
      "aes-256-gcm",
      deliveryKey(),
      bytes.subarray(0, 12),
    );
  cipher.setAAD(Buffer.from(challenge));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString(
      "utf8",
    ),
  );
}
export async function lockWalletUser(userId: string, db: Queryable) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('network-wallet-user:' || $1::text,0))",
    [userId],
  );
}
async function requireSession(actor: AuthenticatedUser, db: Queryable) {
  if (!actor.sessionId)
    throw error(
      "A current Skillsroom session is required.",
      "WALLET_SESSION_REQUIRED",
      401,
    );
  const row = (
    await db.query(
      `SELECT s.* FROM auth_sessions s JOIN app_users u ON u.id=s.user_id
    WHERE s.id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
    AND u.status='active' AND u.moderation_status NOT IN ('restricted','suspended','banned')`,
      [actor.sessionId, actor.id],
    )
  ).rows[0];
  if (!row)
    throw error(
      "The Skillsroom session is no longer eligible.",
      "WALLET_SESSION_REVOKED",
      401,
    );
  return row;
}
async function audit(
  db: Queryable,
  event: string,
  id: string,
  userId: string | null,
  sessionId: string | null,
  details: object = {},
) {
  await db.query(
    `INSERT INTO network_lifecycle_audit(actor_user_id,session_id,event,entity_type,entity_id,idempotency_reference,details)
    VALUES($1,$2,$3,'wallet',$4,$5,$6)`,
    [userId, sessionId, event, id, `${event}:${id}`, JSON.stringify(details)],
  );
}
async function transaction<T>(action: (db: Queryable) => Promise<T>) {
  const db = await dbPool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout='5s'");
    const result = await action(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

export const walletIdentityService = {
  async selected(actor: AuthenticatedUser) {
    await requireSession(actor, dbPool);
    const rows = await dbPool.query(
      `SELECT a.id authorization_id,i.id identity_id,i.wallet_address,a.chain,a.expires_at FROM network_wallet_authorizations a JOIN network_wallet_identities i ON i.id=a.identity_id
      WHERE a.user_id=$1 AND i.user_id=$1 AND a.session_id=$2 AND a.revoked_at IS NULL AND i.revoked_at IS NULL AND a.expires_at>clock_timestamp()`,
      [actor.id, actor.sessionId],
    );
    return { authorizations: rows.rows };
  },
  async disconnect(actor: AuthenticatedUser) {
    return transaction(async (db) => {
      await lockWalletUser(actor.id, db);
      await requireSession(actor, db);
      const rows = await db.query(
        "UPDATE network_wallet_authorizations SET revoked_at=clock_timestamp() WHERE user_id=$1 AND session_id=$2 AND revoked_at IS NULL RETURNING id",
        [actor.id, actor.sessionId],
      );
      for (const row of rows.rows)
        await audit(
          db,
          "wallet.session_disconnected",
          row.id,
          actor.id,
          actor.sessionId!,
        );
      return { revoked_count: rows.rowCount };
    });
  },
  async challenge(
    input: { address: string; chain: string; purpose: WalletPurpose },
    actor?: AuthenticatedUser,
  ) {
    if (
      env.NODE_ENV === "production" &&
      (!env.WEB_APP_ORIGIN.startsWith("https://") ||
        env.SKILL_ROOMS_ACCESS_TOKEN_SECRET.length < 32 ||
        env.SKILL_ROOMS_ACCESS_TOKEN_SECRET.includes(
          "change-before-production",
        ))
    )
      throw error(
        "Production wallet challenges require HTTPS and a configured owned-auth secret.",
        "WALLET_CONTEXT_NOT_CONFIGURED",
        503,
      );
    return transaction(async (db) => {
      if (input.purpose !== "login") {
        if (!actor)
          throw error("Sign in before linking a wallet.", "AUTH_REQUIRED", 401);
        await lockWalletUser(actor.id, db);
        await requireSession(actor, db);
      }
      const id = randomUUID(),
        nonce = randomBytes(32).toString("base64url"),
        recoveryToken = randomBytes(32).toString("base64url");
      const issuedAt = new Date(),
        expiresAt = new Date(issuedAt.getTime() + 300_000);
      const userId = input.purpose === "login" ? null : actor!.id,
        sessionId = input.purpose === "login" ? null : actor!.sessionId!;
      let message: string;
      try {
        message = walletMessage({
          id,
          domain: env.WEB_APP_ORIGIN,
          address: input.address,
          chain: input.chain,
          purpose: input.purpose,
          nonce,
          issuedAt,
          expiresAt,
          userId,
          sessionId,
        });
      } catch {
        throw error(
          "Invalid wallet challenge context.",
          "WALLET_CONTEXT_INVALID",
          400,
        );
      }
      await db.query(
        `INSERT INTO network_wallet_challenges(id,user_id,session_id,wallet_address,chain,purpose,domain,nonce,message,issued_at,expires_at,recovery_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          id,
          userId,
          sessionId,
          input.address,
          input.chain,
          input.purpose,
          new URL(env.WEB_APP_ORIGIN).origin,
          nonce,
          message,
          issuedAt,
          expiresAt,
          digest(recoveryToken),
        ],
      );
      await audit(db, "wallet.challenge_issued", id, userId, sessionId, {
        purpose: input.purpose,
        chain: input.chain,
      });
      return {
        id,
        message,
        expires_at: expiresAt.toISOString(),
        recovery_token: recoveryToken,
      };
    });
  },

  async verify(
    input: { challengeId: string; signature: string; recoveryToken: string },
    actor?: AuthenticatedUser,
    context: AuthAttemptContext = {},
  ) {
    return transaction(async (db) => {
      // Challenge lock is always first. Other operations never acquire a challenge lock after a user lock.
      const c = (
        await db.query(
          "SELECT *,expires_at>clock_timestamp() AS fresh FROM network_wallet_challenges WHERE id=$1 FOR UPDATE",
          [input.challengeId],
        )
      ).rows[0];
      if (!c || !c.fresh)
        throw error(
          "Wallet challenge has expired or is unknown.",
          "WALLET_CHALLENGE_EXPIRED",
        );
      if (digest(input.recoveryToken) !== c.recovery_sha256)
        throw error(
          "Wallet challenge recovery capability is invalid.",
          "WALLET_REPLAY_REJECTED",
          403,
        );
      const proof = verifyWalletProof(
        c.wallet_address,
        c.message,
        input.signature,
      );
      if (
        c.purpose !== "login" &&
        (!actor || actor.id !== c.user_id || actor.sessionId !== c.session_id)
      )
        throw error(
          "Wallet challenge belongs to another session.",
          "WALLET_SESSION_MISMATCH",
          403,
        );
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('network-wallet-address:' || $1::text,0))",
        [c.wallet_address],
      );
      let identity = (
        await db.query(
          "SELECT * FROM network_wallet_identities WHERE wallet_address=$1 AND revoked_at IS NULL",
          [c.wallet_address],
        )
      ).rows[0];
      const userId = c.purpose === "login" ? identity?.user_id : c.user_id;
      if (!userId)
        throw error(
          "Link this wallet to a Skillsroom account before wallet login.",
          "WALLET_NOT_LINKED",
          401,
        );
      await lockWalletUser(userId, db);
      if (c.purpose !== "login") await requireSession(actor!, db);
      const user = await appUserQueries.findById(userId, db);
      if (
        !user ||
        user.status !== "active" ||
        ["restricted", "suspended", "banned"].includes(user.moderation_status)
      )
        throw error(
          "Account is not eligible for wallet authorization.",
          "WALLET_ACCOUNT_INELIGIBLE",
          403,
        );
      if (identity && identity.user_id !== userId)
        throw error(
          "Wallet is already linked to another account.",
          "WALLET_ALREADY_LINKED",
        );
      if (c.consumed_at) {
        if (c.proof_sha256 !== proof || !c.delivery_ciphertext)
          throw error(
            "Wallet challenge was already consumed.",
            "WALLET_REPLAY_REJECTED",
          );
        const delivery = decrypt(c.delivery_ciphertext, c.id);
        if (delivery.session) {
          const active = (
            await db.query(
              "SELECT refresh_token_hash FROM auth_sessions WHERE id=$1",
              [delivery.session.user.sessionId],
            )
          ).rows[0];
          if (
            active?.refresh_token_hash !==
            digest(delivery.session.refresh_token)
          )
            throw error(
              "Recovered login credentials were already rotated. Request a fresh challenge.",
              "WALLET_DELIVERY_ROTATED",
            );
        }
        const grant = (
          await db.query(
            `SELECT a.id FROM network_wallet_authorizations a JOIN network_wallet_identities i ON i.id=a.identity_id
          JOIN auth_sessions s ON s.id=a.session_id WHERE a.id=$1 AND a.revoked_at IS NULL AND a.expires_at>clock_timestamp()
          AND i.revoked_at IS NULL AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()`,
            [delivery.authorization_id],
          )
        ).rows[0];
        if (!grant)
          throw error(
            "Recovered wallet authorization is no longer valid.",
            "WALLET_AUTHORIZATION_REVOKED",
          );
        return { ...delivery, recovered: true };
      }
      if (!identity) {
        if (c.purpose !== "link")
          throw error("Wallet linking is required first.", "WALLET_NOT_LINKED");
        identity = (
          await db.query(
            "INSERT INTO network_wallet_identities(user_id,wallet_address,linked_by_challenge_id) VALUES($1,$2,$3) RETURNING *",
            [userId, c.wallet_address, c.id],
          )
        ).rows[0];
      }
      const session =
        c.purpose === "login"
          ? await buildSessionResponse(user, context, db)
          : undefined;
      const sessionId = session?.user.sessionId ?? c.session_id;
      await db.query(
        "UPDATE network_wallet_authorizations SET revoked_at=clock_timestamp() WHERE session_id=$1 AND chain=$2 AND revoked_at IS NULL",
        [sessionId, c.chain],
      );
      const grant = (
        await db.query(
          `INSERT INTO network_wallet_authorizations(identity_id,user_id,session_id,challenge_id,chain,expires_at,login_session)
        SELECT $1,$2,id,$4,$5,LEAST(expires_at,clock_timestamp()+INTERVAL '12 hours'),$6 FROM auth_sessions WHERE id=$3 RETURNING *`,
          [
            identity.id,
            userId,
            sessionId,
            c.id,
            c.chain,
            c.purpose === "login",
          ],
        )
      ).rows[0];
      const delivery = {
        identity_id: identity.id,
        authorization_id: grant.id,
        wallet_address: identity.wallet_address,
        chain: c.chain,
        expires_at: new Date(grant.expires_at).toISOString(),
        ...(session ? { session } : {}),
      };
      await db.query(
        "UPDATE network_wallet_challenges SET consumed_at=clock_timestamp(),proof_sha256=$2,delivery_ciphertext=$3 WHERE id=$1",
        [c.id, proof, encrypt(delivery, c.id)],
      );
      await audit(db, "wallet.authorized", c.id, userId, sessionId, {
        identity_id: identity.id,
        authorization_id: grant.id,
        purpose: c.purpose,
        chain: c.chain,
      });
      return { ...delivery, recovered: false };
    });
  },

  async destination(
    actor: AuthenticatedUser,
    chain: string,
    db: Queryable = dbPool,
  ): Promise<string> {
    await requireSession(actor, db);
    const row = (
      await db.query(
        `SELECT i.wallet_address FROM network_wallet_authorizations a JOIN network_wallet_identities i ON i.id=a.identity_id
      WHERE a.user_id=$1 AND i.user_id=$1 AND a.session_id=$2 AND a.chain=$3 AND a.revoked_at IS NULL
      AND a.expires_at>clock_timestamp() AND i.revoked_at IS NULL`,
        [actor.id, actor.sessionId, chain],
      )
    ).rows[0];
    if (!row)
      throw error(
        "Reconnect and verify a wallet for this Skillsroom session.",
        "WALLET_AUTHORIZATION_REQUIRED",
        403,
      );
    return row.wallet_address;
  },

  async revoke(identityId: string, actor: AuthenticatedUser) {
    return transaction(async (db) => {
      // Address lock precedes user lock, matching proof consumption.
      const identity = (
        await db.query(
          "SELECT * FROM network_wallet_identities WHERE id=$1 AND user_id=$2",
          [identityId, actor.id],
        )
      ).rows[0];
      if (!identity)
        throw error("Wallet identity was not found.", "WALLET_NOT_FOUND", 404);
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('network-wallet-address:' || $1::text,0))",
        [identity.wallet_address],
      );
      await lockWalletUser(actor.id, db);
      await requireSession(actor, db);
      const result = await db.query(
        "UPDATE network_wallet_identities SET revoked_at=clock_timestamp(),revocation_reason='account_owner' WHERE id=$1 AND revoked_at IS NULL",
        [identityId],
      );
      await db.query(
        `UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE id IN
        (SELECT session_id FROM network_wallet_authorizations WHERE identity_id=$1 AND login_session) AND revoked_at IS NULL`,
        [identityId],
      );
      await db.query(
        "UPDATE network_wallet_authorizations SET revoked_at=clock_timestamp() WHERE identity_id=$1 AND revoked_at IS NULL",
        [identityId],
      );
      if (result.rowCount)
        await audit(
          db,
          "wallet.revoked",
          identityId,
          actor.id,
          actor.sessionId!,
        );
      return { revoked: true };
    });
  },
};
