import type { Queryable } from "../dbTypes.js";
import { dbPool } from "../../config/db.js";

export type AuthPasswordCredentialRow = {
  user_id: string;
  password_hash: string;
  password_updated_at: string;
  created_at: string;
  updated_at: string;
};

export type AuthSessionRow = {
  id: string;
  user_id: string;
  refresh_token_hash: string;
  user_agent: string | null;
  ip_hash: string | null;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
};

export type AuthGoogleIdentityRow = {
  user_id: string;
  google_sub: string;
  email: string;
  email_verified: boolean;
  display_name: string | null;
  avatar_url: string | null;
  linked_at: string;
  last_login_at: string | null;
  metadata: Record<string, unknown>;
};

export type AuthEmailVerificationTokenRow = {
  user_id: string;
  email: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
};

export const authQueries = {
  createCredential: async (
    userId: string,
    passwordHash: string,
    db: Queryable = dbPool
  ): Promise<AuthPasswordCredentialRow> => {
    const result = await db.query<AuthPasswordCredentialRow>(
      `INSERT INTO auth_password_credentials (user_id, password_hash)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE
         SET password_hash = EXCLUDED.password_hash,
             password_updated_at = NOW(),
             updated_at = NOW()
       RETURNING *`,
      [userId, passwordHash]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Credential write failed.");
    return row;
  },

  findCredential: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<AuthPasswordCredentialRow | null> => {
    const result = await db.query<AuthPasswordCredentialRow>(
      "SELECT * FROM auth_password_credentials WHERE user_id = $1",
      [userId]
    );
    return result.rows[0] ?? null;
  },

  findGoogleIdentityBySub: async (
    googleSub: string,
    db: Queryable = dbPool
  ): Promise<AuthGoogleIdentityRow | null> => {
    const result = await db.query<AuthGoogleIdentityRow>(
      "SELECT * FROM auth_google_identities WHERE google_sub = $1 LIMIT 1",
      [googleSub]
    );
    return result.rows[0] ?? null;
  },

  findGoogleIdentityByUserId: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<AuthGoogleIdentityRow | null> => {
    const result = await db.query<AuthGoogleIdentityRow>(
      "SELECT * FROM auth_google_identities WHERE user_id = $1 LIMIT 1",
      [userId]
    );
    return result.rows[0] ?? null;
  },

  upsertGoogleIdentity: async (
    input: {
      userId: string;
      googleSub: string;
      email: string;
      emailVerified: boolean;
      displayName?: string;
      avatarUrl?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<AuthGoogleIdentityRow> => {
    const result = await db.query<AuthGoogleIdentityRow>(
      `INSERT INTO auth_google_identities (
         user_id,
         google_sub,
         email,
         email_verified,
         display_name,
         avatar_url,
         last_login_at,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7::jsonb)
       ON CONFLICT (google_sub) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             email = EXCLUDED.email,
             email_verified = EXCLUDED.email_verified,
             display_name = EXCLUDED.display_name,
             avatar_url = EXCLUDED.avatar_url,
             last_login_at = NOW(),
             metadata = EXCLUDED.metadata
       RETURNING *`,
      [
        input.userId,
        input.googleSub,
        input.email,
        input.emailVerified,
        input.displayName ?? null,
        input.avatarUrl ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Google identity write failed.");
    return row;
  },

  createSession: async (
    input: {
      userId: string;
      refreshTokenHash: string;
      expiresAt: Date;
      userAgent?: string;
      ipHash?: string;
    },
    db: Queryable = dbPool
  ): Promise<AuthSessionRow> => {
    const result = await db.query<AuthSessionRow>(
      `INSERT INTO auth_sessions (user_id, refresh_token_hash, expires_at, user_agent, ip_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        input.userId,
        input.refreshTokenHash,
        input.expiresAt,
        input.userAgent ?? null,
        input.ipHash ?? null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Session write failed.");
    return row;
  },

  findActiveSessionByRefreshHash: async (
    refreshTokenHash: string,
    db: Queryable = dbPool
  ): Promise<AuthSessionRow | null> => {
    const result = await db.query<AuthSessionRow>(
      `SELECT *
       FROM auth_sessions
       WHERE refresh_token_hash = $1
         AND revoked_at IS NULL
         AND expires_at > NOW()
       LIMIT 1`,
      [refreshTokenHash]
    );
    return result.rows[0] ?? null;
  },

  findActiveSessionById: async (
    sessionId: string,
    db: Queryable = dbPool
  ): Promise<AuthSessionRow | null> => {
    const result = await db.query<AuthSessionRow>(
      `SELECT *
       FROM auth_sessions
       WHERE id = $1
         AND revoked_at IS NULL
         AND expires_at > NOW()
       LIMIT 1`,
      [sessionId]
    );
    return result.rows[0] ?? null;
  },

  rotateSession: async (
    input: { sessionId: string; refreshTokenHash: string; expiresAt: Date },
    db: Queryable = dbPool
  ): Promise<AuthSessionRow | null> => {
    const result = await db.query<AuthSessionRow>(
      `UPDATE auth_sessions
       SET refresh_token_hash = $2,
           expires_at = $3,
           last_used_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
         AND revoked_at IS NULL
         AND expires_at > NOW()
       RETURNING *`,
      [input.sessionId, input.refreshTokenHash, input.expiresAt]
    );
    return result.rows[0] ?? null;
  },

  touchSession: async (sessionId: string, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE auth_sessions
       SET last_used_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
         AND revoked_at IS NULL
         AND (
           last_used_at IS NULL
           OR last_used_at < NOW() - INTERVAL '5 minutes'
         )`,
      [sessionId]
    );
  },

  listActiveSessions: async (userId: string, db: Queryable = dbPool): Promise<AuthSessionRow[]> => {
    const result = await db.query<AuthSessionRow>(
      `SELECT *
       FROM auth_sessions
       WHERE user_id = $1
         AND revoked_at IS NULL
         AND expires_at > NOW()
       ORDER BY created_at DESC`,
      [userId]
    );
    return result.rows;
  },

  revokeSession: async (
    sessionId: string,
    userId: string,
    db: Queryable = dbPool
  ): Promise<boolean> => {
    const result = await db.query(
      `UPDATE auth_sessions
       SET revoked_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
         AND user_id = $2
         AND revoked_at IS NULL`,
      [sessionId, userId]
    );
    return (result.rowCount ?? 0) > 0;
  },

  revokeByRefreshHash: async (refreshTokenHash: string, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE auth_sessions
       SET revoked_at = NOW(),
           updated_at = NOW()
       WHERE refresh_token_hash = $1
         AND revoked_at IS NULL`,
      [refreshTokenHash]
    );
  },

  revokeOtherSessions: async (
    userId: string,
    currentSessionId?: string,
    db: Queryable = dbPool
  ): Promise<number> => {
    const params = [userId];
    const except = currentSessionId
      ? (() => {
          params.push(currentSessionId);
          return "AND id <> $2";
        })()
      : "";

    const result = await db.query(
      `UPDATE auth_sessions
       SET revoked_at = NOW(),
           updated_at = NOW()
       WHERE user_id = $1
         AND revoked_at IS NULL
         ${except}`,
      params
    );
    return result.rowCount ?? 0;
  },

  recordLoginAttempt: async (
    input: {
      email?: string;
      userId?: string;
      success: boolean;
      reason?: string;
      ipHash?: string;
      userAgent?: string;
    },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `INSERT INTO auth_login_attempts (email, user_id, success, reason, ip_hash, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        input.email ?? null,
        input.userId ?? null,
        input.success,
        input.reason ?? null,
        input.ipHash ?? null,
        input.userAgent ?? null
      ]
    );
  },

  recordAuditEvent: async (
    input: {
      eventName: string;
      userId?: string;
      sessionId?: string;
      email?: string;
      ipHash?: string;
      userAgent?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `INSERT INTO auth_audit_events (event_name, user_id, session_id, email, ip_hash, user_agent, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        input.eventName,
        input.userId ?? null,
        input.sessionId ?? null,
        input.email ?? null,
        input.ipHash ?? null,
        input.userAgent ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
  },

  createPasswordResetToken: async (
    input: { userId: string; tokenHash: string; expiresAt: Date },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `INSERT INTO auth_password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [input.userId, input.tokenHash, input.expiresAt]
    );
  },

  createEmailVerificationToken: async (
    input: { userId: string; email: string; tokenHash: string; expiresAt: Date },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `INSERT INTO auth_email_verification_tokens (user_id, email, token_hash, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [input.userId, input.email, input.tokenHash, input.expiresAt]
    );
  },

  consumeEmailVerificationToken: async (
    tokenHash: string,
    db: Queryable = dbPool
  ): Promise<AuthEmailVerificationTokenRow | null> => {
    const result = await db.query<AuthEmailVerificationTokenRow>(
      `UPDATE auth_email_verification_tokens
       SET used_at = NOW()
       WHERE token_hash = $1
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING user_id, email, token_hash, expires_at, used_at`,
      [tokenHash]
    );
    return result.rows[0] ?? null;
  },

  consumePasswordResetToken: async (
    tokenHash: string,
    db: Queryable = dbPool
  ): Promise<{ user_id: string } | null> => {
    const result = await db.query<{ user_id: string }>(
      `UPDATE auth_password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1
         AND used_at IS NULL
         AND expires_at > NOW()
       RETURNING user_id`,
      [tokenHash]
    );
    return result.rows[0] ?? null;
  }
};
