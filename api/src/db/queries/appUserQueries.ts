import type { UserRole } from "../../types/auth.js";
import type { Queryable } from "../dbTypes.js";
import { dbPool } from "../../config/db.js";

type AccountStatus = "active" | "locked" | "disabled";
type ModerationStatus = "clear" | "watchlisted" | "restricted" | "suspended" | "banned";

export type AppUserRow = {
  id: string;
  email: string | null;
  email_verified: boolean;
  email_verified_at: string | null;
  display_name: string | null;
  role: UserRole;
  status: AccountStatus;
  moderation_status: ModerationStatus;
  created_at: string;
  updated_at: string;
};

export type AnnouncementNotificationRecipient = {
  id: string;
  email: string | null;
  in_app_enabled: boolean;
  email_enabled: boolean;
};

export type RealtimeNotificationRecipient = {
  id: string;
};

type UpsertAppUserInput = {
  id: string;
  email?: string;
  emailVerified?: boolean;
  emailVerifiedAt?: Date | null;
  displayName?: string;
  role?: UserRole;
  status?: AccountStatus;
};

export const appUserQueries = {
  upsert: async (input: UpsertAppUserInput, db: Queryable = dbPool): Promise<AppUserRow> => {
    const emailVerified = input.emailVerified ?? true;
    const emailVerifiedAt = emailVerified ? input.emailVerifiedAt ?? new Date() : null;
    const result = await db.query<AppUserRow>(
      `INSERT INTO app_users (id, email, email_verified, email_verified_at, display_name, role, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE
         SET email = COALESCE(EXCLUDED.email, app_users.email),
             email_verified = app_users.email_verified OR EXCLUDED.email_verified,
             email_verified_at = CASE
               WHEN app_users.email_verified_at IS NOT NULL THEN app_users.email_verified_at
               WHEN EXCLUDED.email_verified = TRUE THEN COALESCE(EXCLUDED.email_verified_at, NOW())
               ELSE NULL
             END,
             display_name = COALESCE(EXCLUDED.display_name, app_users.display_name),
             role = CASE WHEN $8::boolean THEN EXCLUDED.role ELSE app_users.role END,
             status = CASE WHEN $9::boolean THEN EXCLUDED.status ELSE app_users.status END,
             updated_at = NOW()
       RETURNING *`,
      [
        input.id,
        input.email ?? null,
        emailVerified,
        emailVerifiedAt,
        input.displayName ?? null,
        input.role ?? "player",
        input.status ?? "active",
        input.role !== undefined,
        input.status !== undefined
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("App user upsert failed.");
    return row;
  },

  findById: async (id: string, db: Queryable = dbPool): Promise<AppUserRow | null> => {
    const result = await db.query<AppUserRow>("SELECT * FROM app_users WHERE id = $1", [id]);
    return result.rows[0] ?? null;
  },

  findByEmail: async (email: string, db: Queryable = dbPool): Promise<AppUserRow | null> => {
    const result = await db.query<AppUserRow>(
      "SELECT * FROM app_users WHERE LOWER(email) = LOWER($1) LIMIT 1",
      [email]
    );
    return result.rows[0] ?? null;
  },

  findByEmailOrUsername: async (identifier: string, db: Queryable = dbPool): Promise<AppUserRow | null> => {
    const normalized = identifier.trim().toLowerCase();
    const result = await db.query<AppUserRow>(
      `SELECT u.*
       FROM app_users u
       LEFT JOIN player_profiles p ON p.user_id = u.id
       WHERE LOWER(u.email) = $1
          OR p.username_normalized = $1
       LIMIT 1`,
      [normalized]
    );
    return result.rows[0] ?? null;
  },

  markEmailVerified: async (userId: string, db: Queryable = dbPool): Promise<AppUserRow | null> => {
    const result = await db.query<AppUserRow>(
      `UPDATE app_users
       SET email_verified = TRUE,
           email_verified_at = COALESCE(email_verified_at, NOW()),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [userId]
    );
    return result.rows[0] ?? null;
  },

  listAnnouncementNotificationRecipients: async (db: Queryable = dbPool): Promise<AnnouncementNotificationRecipient[]> => {
    const result = await db.query<AnnouncementNotificationRecipient>(
      `SELECT
         u.id,
         u.email,
         COALESCE(np.in_app_enabled, TRUE) AS in_app_enabled,
         COALESCE(np.email_enabled, FALSE) AS email_enabled
       FROM app_users u
       LEFT JOIN notification_preferences np ON np.user_id = u.id
       WHERE u.status = 'active'
         AND COALESCE(u.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       ORDER BY u.created_at ASC`
    );
    return result.rows;
  },

  listRealtimeNotificationRecipients: async (excludeUserId?: string | null, db: Queryable = dbPool): Promise<RealtimeNotificationRecipient[]> => {
    const result = await db.query<RealtimeNotificationRecipient>(
      `SELECT u.id
       FROM app_users u
       LEFT JOIN notification_preferences np ON np.user_id = u.id
       WHERE u.status = 'active'
         AND COALESCE(u.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
         AND COALESCE(np.in_app_enabled, TRUE) = TRUE
         AND ($1::text IS NULL OR u.id <> $1::text)
       ORDER BY u.created_at ASC`,
      [excludeUserId ?? null]
    );
    return result.rows;
  },

  hasPlatformOwner: async (db: Queryable = dbPool): Promise<boolean> => {
    const result = await db.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM team_members
         WHERE is_platform_owner = TRUE
           AND status = 'active'
       )`
    );
    return Boolean(result.rows[0]?.exists);
  }
};
