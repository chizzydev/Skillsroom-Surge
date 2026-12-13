import { dbPool } from "../../config/db.js";
import { AppError } from "../../utils/AppError.js";
import type {
  JsonRecord,
  PlayerPayoutProfile,
  PlayerProfile,
  UserGameAccount,
  UserRiskFlag
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type PlayerTrustSummary = {
  user_id: string;
  username: string | null;
  display_name: string | null;
  visibility: PlayerProfile["visibility"] | null;
  reputation_score: number;
  completed_matches: number;
  wins: number;
  losses: number;
  disputes_opened: number;
  disputes_lost: number;
  no_shows: number;
  profile_completed_at: string | null;
  moderation_status: "clear" | "watchlisted" | "restricted" | "suspended" | "banned";
  primary_game_handle: string | null;
  primary_game_external_uid: string | null;
  primary_game_status: UserGameAccount["status"] | null;
  open_risk_flags: number;
  funding_reliability: number | null;
  evidence_quality: number | null;
};

export type UpsertPlayerProfileInput = {
  userId: string;
  username: string;
  usernameNormalized: string;
  displayName?: string;
  region: string;
  city?: string;
  campus?: string;
  timezone: string;
  bio?: string;
  avatarUrl?: string;
  visibility: PlayerProfile["visibility"];
  ageConfirmedAt?: Date | null;
  profileCompletedAt?: Date | null;
  metadata?: JsonRecord;
};

export type UpsertGameAccountInput = {
  userId: string;
  gameId: string;
  handle: string;
  handleNormalized: string;
  externalUid?: string;
  platform: string;
  region: string;
  isPrimary: boolean;
  metadata?: JsonRecord;
};

export type UpsertPlayerPayoutProfileInput = {
  userId: string;
  recipientName: string;
  bankName: string;
  accountNumber: string;
  accountNumberMasked: string;
  bankCode?: string;
  payoutNote?: string;
  currency: string;
  metadata?: JsonRecord;
};

export const profileQueries = {
  upsertProfile: async (input: UpsertPlayerProfileInput, db: Queryable = dbPool): Promise<PlayerProfile> => {
    const result = await db.query<PlayerProfile>(
      `INSERT INTO player_profiles (
         user_id,
         username,
         username_normalized,
         display_name,
         region,
         city,
         campus,
         timezone,
         bio,
         avatar_url,
         visibility,
         age_confirmed_at,
         profile_completed_at,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
       ON CONFLICT (user_id) DO UPDATE
         SET username = EXCLUDED.username,
             username_normalized = EXCLUDED.username_normalized,
             display_name = EXCLUDED.display_name,
             region = EXCLUDED.region,
             city = EXCLUDED.city,
             campus = EXCLUDED.campus,
             timezone = EXCLUDED.timezone,
             bio = EXCLUDED.bio,
             avatar_url = EXCLUDED.avatar_url,
             visibility = EXCLUDED.visibility,
             age_confirmed_at = COALESCE(player_profiles.age_confirmed_at, EXCLUDED.age_confirmed_at),
             profile_completed_at = COALESCE(player_profiles.profile_completed_at, EXCLUDED.profile_completed_at),
             metadata = EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [
        input.userId,
        input.username,
        input.usernameNormalized,
        input.displayName ?? null,
        input.region,
        input.city ?? null,
        input.campus ?? null,
        input.timezone,
        input.bio ?? null,
        input.avatarUrl ?? null,
        input.visibility,
        input.ageConfirmedAt ?? null,
        input.profileCompletedAt ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Player profile upsert failed.");
    return row;
  },

  findProfileByUserId: async (userId: string, db: Queryable = dbPool): Promise<PlayerProfile | null> => {
    const result = await db.query<PlayerProfile>("SELECT * FROM player_profiles WHERE user_id = $1", [userId]);
    return result.rows[0] ?? null;
  },

  upsertPayoutProfile: async (
    input: UpsertPlayerPayoutProfileInput,
    db: Queryable = dbPool
  ): Promise<PlayerPayoutProfile> => {
    const result = await db.query<PlayerPayoutProfile>(
      `INSERT INTO player_payout_profiles (
         user_id,
         recipient_name,
         bank_name,
         account_number,
         account_number_masked,
         bank_code,
         payout_note,
         currency,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (user_id) DO UPDATE
         SET recipient_name = EXCLUDED.recipient_name,
             bank_name = EXCLUDED.bank_name,
             account_number = EXCLUDED.account_number,
             account_number_masked = EXCLUDED.account_number_masked,
             bank_code = EXCLUDED.bank_code,
             payout_note = EXCLUDED.payout_note,
             currency = EXCLUDED.currency,
             metadata = EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [
        input.userId,
        input.recipientName,
        input.bankName,
        input.accountNumber,
        input.accountNumberMasked,
        input.bankCode ?? null,
        input.payoutNote ?? null,
        input.currency,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Player payout profile upsert failed.");
    return row;
  },

  findPayoutProfileByUserId: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<PlayerPayoutProfile | null> => {
    const result = await db.query<PlayerPayoutProfile>(
      "SELECT * FROM player_payout_profiles WHERE user_id = $1",
      [userId]
    );
    return result.rows[0] ?? null;
  },

  findProfileByUsernameNormalized: async (
    usernameNormalized: string,
    db: Queryable = dbPool
  ): Promise<PlayerProfile | null> => {
    const result = await db.query<PlayerProfile>(
      "SELECT * FROM player_profiles WHERE username_normalized = $1 LIMIT 1",
      [usernameNormalized]
    );
    return result.rows[0] ?? null;
  },

  setProfileCompletedAt: async (userId: string, db: Queryable = dbPool): Promise<PlayerProfile> => {
    const result = await db.query<PlayerProfile>(
      `UPDATE player_profiles
       SET profile_completed_at = COALESCE(profile_completed_at, NOW()),
           updated_at = NOW()
       WHERE user_id = $1
       RETURNING *`,
      [userId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Profile completion update failed.");
    return row;
  },

  clearPrimaryGameAccount: async (userId: string, gameId: string, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE user_game_accounts
       SET is_primary = FALSE,
           updated_at = NOW()
       WHERE user_id = $1 AND game_id = $2`,
      [userId, gameId]
    );
  },

  upsertGameAccount: async (input: UpsertGameAccountInput, db: Queryable = dbPool): Promise<UserGameAccount> => {
    const result = await db.query<UserGameAccount>(
      `INSERT INTO user_game_accounts (
         user_id,
         game_id,
         handle,
         handle_normalized,
         external_uid,
         platform,
         region,
         is_primary,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       ON CONFLICT (user_id, game_id, handle_normalized) DO UPDATE
         SET handle = EXCLUDED.handle,
             external_uid = EXCLUDED.external_uid,
             platform = EXCLUDED.platform,
             region = EXCLUDED.region,
             is_primary = EXCLUDED.is_primary,
             status = CASE
               WHEN user_game_accounts.status = 'disabled' THEN user_game_accounts.status
               ELSE 'pending'::game_account_status
             END,
             metadata = EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [
        input.userId,
        input.gameId,
        input.handle,
        input.handleNormalized,
        input.externalUid ?? null,
        input.platform,
        input.region,
        input.isPrimary,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Game account upsert failed.");
    return row;
  },

  listGameAccounts: async (userId: string, db: Queryable = dbPool): Promise<UserGameAccount[]> => {
    const result = await db.query<UserGameAccount>(
      `SELECT ga.*,g.slug AS game_slug,g.name AS game_name FROM user_game_accounts ga
       JOIN games g ON g.id=ga.game_id
       WHERE ga.user_id = $1
       ORDER BY ga.is_primary DESC, ga.created_at DESC`,
      [userId]
    );

    return result.rows;
  },

  listGameAccountsForAdmin: async (
    status?: UserGameAccount["status"],
    db: Queryable = dbPool
  ): Promise<Array<UserGameAccount & { username: string | null; display_name: string | null; user_email: string | null }>> => {
    const result = await db.query<UserGameAccount & { username: string | null; display_name: string | null; user_email: string | null }>(
      `SELECT ga.*, p.username, p.display_name, u.email AS user_email
       FROM user_game_accounts ga
       JOIN app_users u ON u.id = ga.user_id
       LEFT JOIN player_profiles p ON p.user_id = ga.user_id
       WHERE ($1::game_account_status IS NULL OR ga.status = $1)
       ORDER BY
         CASE ga.status
           WHEN 'pending' THEN 0
           WHEN 'rejected' THEN 1
           WHEN 'verified' THEN 2
           ELSE 3
         END,
         ga.updated_at DESC
       LIMIT 50`,
      [status ?? null]
    );

    return result.rows;
  },

  updateGameAccountStatus: async (
    input: {
      accountId: string;
      status: UserGameAccount["status"];
      verificationNotes?: string;
      verifiedByUserId: string;
    },
    db: Queryable = dbPool
  ): Promise<UserGameAccount> => {
    const result = await db.query<UserGameAccount>(
      `UPDATE user_game_accounts
       SET status = $2::game_account_status,
           verification_notes = $3,
           verified_by_user_id = CASE WHEN $2::game_account_status = 'verified' THEN $4 ELSE NULL END,
           verified_at = CASE WHEN $2::game_account_status = 'verified' THEN NOW() ELSE NULL END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.accountId, input.status, input.verificationNotes ?? null, input.verifiedByUserId]
    );

    const row = result.rows[0];
    if (!row) throw new AppError("That game account is no longer available for review.", 404, "GAME_ACCOUNT_NOT_FOUND");
    return row;
  },

  countPrimaryGameAccounts: async (userId: string, db: Queryable = dbPool): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM user_game_accounts
       WHERE user_id = $1 AND is_primary = TRUE AND status <> 'disabled'`,
      [userId]
    );

    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  },

  listRiskFlags: async (userId: string, db: Queryable = dbPool): Promise<UserRiskFlag[]> => {
    const result = await db.query<UserRiskFlag>(
      `SELECT * FROM user_risk_flags
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [userId]
    );

    return result.rows;
  },

  findTrustSummaryByUserId: async (userId: string, db: Queryable = dbPool): Promise<PlayerTrustSummary | null> => {
    const result = await db.query<PlayerTrustSummary>(
      `SELECT
         u.id AS user_id,
         p.username,
         p.display_name,
         p.visibility,
         COALESCE(p.reputation_score, 1000) AS reputation_score,
         COALESCE(p.completed_matches, 0) AS completed_matches,
         COALESCE(p.wins, 0) AS wins,
         COALESCE(p.losses, 0) AS losses,
         COALESCE(p.disputes_opened, 0) AS disputes_opened,
         COALESCE(p.disputes_lost, 0) AS disputes_lost,
         COALESCE(p.no_shows, 0) AS no_shows,
         p.profile_completed_at,
         u.moderation_status,
         ga.handle AS primary_game_handle,
         ga.external_uid AS primary_game_external_uid,
         ga.status AS primary_game_status,
         COALESCE(risk.open_risk_flags, 0)::integer AS open_risk_flags,
         funding.reliability AS funding_reliability,
         evidence.quality AS evidence_quality
       FROM app_users u
       LEFT JOIN player_profiles p ON p.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT handle, external_uid, status
         FROM user_game_accounts
         WHERE user_id = u.id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS open_risk_flags
         FROM user_risk_flags
         WHERE user_id = u.id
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
         WHERE user_id = u.id
       ) funding ON TRUE
       LEFT JOIN LATERAL (
         SELECT
           CASE
             WHEN COUNT(*) > 0
               THEN ROUND((COUNT(*) FILTER (WHERE evidence_type IN ('screenshot', 'video', 'link') AND uri IS NOT NULL)::numeric / COUNT(*)::numeric) * 100)::int
             ELSE NULL
           END AS quality
         FROM match_evidence_items
         WHERE submitted_by_user_id = u.id
       ) evidence ON TRUE
       WHERE u.id = $1`,
      [userId]
    );

    return result.rows[0] ?? null;
  }
};
