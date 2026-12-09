import { dbPool } from "../../config/db.js";
import type { StreamingConnectedAccount, StreamingLiveStatus, TournamentOfficialStreamer } from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export const streamingAccountQueries = {
  listForUser: async (userId: string, db: Queryable = dbPool): Promise<StreamingConnectedAccount[]> => {
    const result = await db.query<StreamingConnectedAccount>(
      `SELECT *
       FROM streaming_connected_accounts
       WHERE user_id = $1
         AND status <> 'revoked'
       ORDER BY provider ASC, created_at DESC`,
      [userId]
    );
    return result.rows;
  },

  findById: async (accountId: string, db: Queryable = dbPool): Promise<StreamingConnectedAccount | null> => {
    const result = await db.query<StreamingConnectedAccount>(
      `SELECT *
       FROM streaming_connected_accounts
       WHERE id = $1`,
      [accountId]
    );
    return result.rows[0] ?? null;
  },

  findByProviderAccount: async (
    provider: StreamingConnectedAccount["provider"],
    providerAccountId: string,
    db: Queryable = dbPool
  ): Promise<StreamingConnectedAccount | null> => {
    const result = await db.query<StreamingConnectedAccount>(
      `SELECT *
       FROM streaming_connected_accounts
       WHERE provider = $1
         AND provider_account_id = $2
         AND status <> 'revoked'`,
      [provider, providerAccountId]
    );
    return result.rows[0] ?? null;
  },

  upsert: async (
    input: {
      userId: string;
      provider: StreamingConnectedAccount["provider"];
      providerAccountId: string;
      providerLogin?: string | null;
      displayName: string;
      channelUrl: string;
      avatarUrl?: string | null;
      status: StreamingConnectedAccount["status"];
      scopes?: string[];
      accessTokenEncrypted?: string | null;
      refreshTokenEncrypted?: string | null;
      tokenExpiresAt?: string | null;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<StreamingConnectedAccount> => {
    const result = await db.query<StreamingConnectedAccount>(
      `INSERT INTO streaming_connected_accounts (
         user_id,
         provider,
         provider_account_id,
         provider_login,
         display_name,
         channel_url,
         avatar_url,
         status,
         scopes,
         access_token_encrypted,
         refresh_token_encrypted,
         token_expires_at,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10, $11, $12, $13::jsonb)
       ON CONFLICT (provider, provider_account_id)
       DO UPDATE SET
         user_id = EXCLUDED.user_id,
         provider_login = EXCLUDED.provider_login,
         display_name = EXCLUDED.display_name,
         channel_url = EXCLUDED.channel_url,
         avatar_url = EXCLUDED.avatar_url,
         status = EXCLUDED.status,
         scopes = EXCLUDED.scopes,
         access_token_encrypted = EXCLUDED.access_token_encrypted,
         refresh_token_encrypted = COALESCE(EXCLUDED.refresh_token_encrypted, streaming_connected_accounts.refresh_token_encrypted),
         token_expires_at = EXCLUDED.token_expires_at,
         metadata = streaming_connected_accounts.metadata || EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [
        input.userId,
        input.provider,
        input.providerAccountId,
        input.providerLogin ?? null,
        input.displayName,
        input.channelUrl,
        input.avatarUrl ?? null,
        input.status,
        input.scopes ?? [],
        input.accessTokenEncrypted ?? null,
        input.refreshTokenEncrypted ?? null,
        input.tokenExpiresAt ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Streaming account upsert failed.");
    return row;
  },

  createOauthState: async (
    input: {
      state: string;
      userId: string;
      provider: StreamingConnectedAccount["provider"];
      redirectPath?: string | null;
      redirectUri?: string | null;
      codeVerifier?: string | null;
      expiresAt: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ) => {
    const result = await db.query(
      `INSERT INTO streaming_oauth_states (
         state,
         user_id,
         provider,
         redirect_path,
         code_verifier,
         expires_at,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING *`,
      [
        input.state,
        input.userId,
        input.provider,
        input.redirectPath ?? null,
        input.codeVerifier ?? null,
        input.expiresAt,
        JSON.stringify({ ...(input.metadata ?? {}), ...(input.redirectUri ? { redirect_uri: input.redirectUri } : {}) })
      ]
    );
    return result.rows[0];
  },

  consumeOauthState: async (state: string, db: Queryable): Promise<{
    state: string;
    user_id: string;
    provider: StreamingConnectedAccount["provider"];
    redirect_path: string | null;
    code_verifier: string | null;
    expires_at: string;
    consumed_at: string | null;
    metadata: Record<string, unknown>;
  } | null> => {
    const result = await db.query(
      `UPDATE streaming_oauth_states
       SET consumed_at = NOW()
       WHERE state = $1
         AND consumed_at IS NULL
         AND expires_at > NOW()
       RETURNING state, user_id, provider, redirect_path, code_verifier, expires_at, consumed_at, metadata`,
      [state]
    );
    return result.rows[0] ?? null;
  },

  updateLiveStatus: async (
    accountId: string,
    input: {
      liveStatus: StreamingLiveStatus;
      liveStreamUrl?: string | null;
      liveEmbedUrl?: string | null;
      liveTitle?: string | null;
      status?: StreamingConnectedAccount["status"];
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<StreamingConnectedAccount> => {
    const result = await db.query<StreamingConnectedAccount>(
      `UPDATE streaming_connected_accounts
       SET live_status = $2,
           live_stream_url = $3,
           live_embed_url = $4,
           live_title = $5,
           last_live_checked_at = NOW(),
           status = COALESCE($6::streaming_account_status, status),
           metadata = metadata || $7::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        accountId,
        input.liveStatus,
        input.liveStreamUrl ?? null,
        input.liveEmbedUrl ?? null,
        input.liveTitle ?? null,
        input.status ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Streaming live status update failed.");
    return row;
  },

  revoke: async (accountId: string, userId: string, db: Queryable = dbPool): Promise<StreamingConnectedAccount> => {
    const result = await db.query<StreamingConnectedAccount>(
      `UPDATE streaming_connected_accounts
       SET status = 'revoked',
           access_token_encrypted = NULL,
           refresh_token_encrypted = NULL,
           token_expires_at = NULL,
           updated_at = NOW()
       WHERE id = $1
         AND user_id = $2
       RETURNING *`,
      [accountId, userId]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Streaming account revoke failed.");
    return row;
  },

  assignOfficialStreamer: async (
    input: {
      tournamentId: string;
      streamingAccountId: string;
      assignedByUserId: string;
      label: string;
      isPrimary: boolean;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<TournamentOfficialStreamer> => {
    const result = await db.query<TournamentOfficialStreamer>(
      `INSERT INTO tournament_official_streamers (
         tournament_id,
         streaming_account_id,
         assigned_by_user_id,
         label,
         is_primary,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       ON CONFLICT (tournament_id, streaming_account_id)
       DO UPDATE SET
         status = 'active',
         assigned_by_user_id = EXCLUDED.assigned_by_user_id,
         label = EXCLUDED.label,
         is_primary = EXCLUDED.is_primary,
         metadata = tournament_official_streamers.metadata || EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [
        input.tournamentId,
        input.streamingAccountId,
        input.assignedByUserId,
        input.label,
        input.isPrimary,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Official streamer assignment failed.");
    return row;
  },

  listOfficialStreamers: async (tournamentId: string, db: Queryable = dbPool): Promise<Array<TournamentOfficialStreamer & StreamingConnectedAccount>> => {
    const result = await db.query<TournamentOfficialStreamer & StreamingConnectedAccount>(
      `SELECT tos.*, sca.*
       FROM tournament_official_streamers tos
       JOIN streaming_connected_accounts sca ON sca.id = tos.streaming_account_id
       WHERE tos.tournament_id = $1
         AND tos.status = 'active'
       ORDER BY tos.is_primary DESC, tos.created_at ASC`,
      [tournamentId]
    );
    return result.rows;
  }
};
