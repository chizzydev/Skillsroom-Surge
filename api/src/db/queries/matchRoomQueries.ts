import { dbPool } from "../../config/db.js";
import type {
  JsonRecord,
  MatchStartConfirmation,
  MatchParticipant,
  MatchParticipantSlot,
  MatchRoom,
  MatchRoomStatus,
  MatchStateEvent,
  TournamentMatchCheckIn
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type CreateMatchRoomInput = {
  roomCode: string;
  gameId: string;
  rulesetId: string;
  createdByUserId: string;
  currency?: string;
  entryAmountMinor: number;
  commissionBps: number;
  title?: string;
  metadata?: JsonRecord;
  expiresAt?: Date;
};

export type CreateParticipantInput = {
  matchRoomId: string;
  userId: string;
  slot: MatchParticipantSlot;
  fundingStatus?: MatchParticipant["funding_status"];
  metadata?: JsonRecord;
};

export type MatchRoomListRow = Pick<
  MatchRoom,
  | "id"
  | "game_id"
  | "ruleset_id"
  | "room_code"
  | "status"
  | "currency"
  | "entry_amount_minor"
  | "commission_bps"
  | "max_participants"
  | "title"
  | "created_by_user_id"
  | "created_at"
  | "updated_at"
  | "expires_at"
> & {
  participant_count: number;
  game_slug: string | null;
  game_name: string | null;
  ruleset_slug: string | null;
  ruleset_title: string | null;
};

export type MatchRoomListPage = {
  rooms: MatchRoomListRow[];
  next_cursor: string | null;
};

export type MatchRoomShell = {
  room: MatchRoom & { participant_count: number; game_slug: string | null; game_name: string | null; ruleset_slug: string | null; ruleset_title: string | null; ruleset_rules: Record<string, unknown> | null };
  participants: MatchParticipant[];
  tournament_match_check_ins: TournamentMatchCheckIn[];
  start_confirmations: MatchStartConfirmation[];
};

const defaultVisibleRoomStatuses: MatchRoomStatus[] = [
  "open",
  "awaiting_funding",
  "funding_review",
  "funded",
  "active",
  "awaiting_results",
  "under_review",
  "disputed",
  "settlement_pending",
  "completed"
];

type MatchRoomCursor = {
  created_at: string;
  id: string;
};

function encodeCursor(row: Pick<MatchRoomListRow, "created_at" | "id">) {
  return Buffer.from(JSON.stringify({ created_at: row.created_at, id: row.id } satisfies MatchRoomCursor), "utf8").toString("base64url");
}

function decodeCursor(cursor?: string): MatchRoomCursor | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<MatchRoomCursor>;
    if (typeof parsed.created_at !== "string" || typeof parsed.id !== "string") return null;
    return { created_at: parsed.created_at, id: parsed.id };
  } catch {
    return null;
  }
}

export const matchRoomQueries = {
  homeStatusCounts: async (
    actorUserId: string,
    db: Queryable = dbPool
  ): Promise<Partial<Record<MatchRoomStatus, number>>> => {
    const visibleStatuses: MatchRoomStatus[] = [
      "open",
      "awaiting_funding",
      "funding_review",
      "funded",
      "active",
      "awaiting_results",
      "under_review",
      "disputed",
      "settlement_pending",
      "completed"
    ];
    const result = await db.query<{ status: MatchRoomStatus; count: string }>(
      `SELECT mr.status, COUNT(*) AS count
       FROM match_rooms mr
       WHERE (
          mr.status = ANY($1::match_room_status[])
          OR (mr.created_by_user_id = $2 AND mr.status = 'draft')
       )
       AND (
         mr.status <> 'open'
         OR mr.expires_at IS NULL
         OR mr.expires_at > NOW()
       )
       GROUP BY mr.status`,
      [visibleStatuses, actorUserId]
    );

    return Object.fromEntries(result.rows.map((row) => [row.status, Number.parseInt(row.count, 10)]));
  },

  listHomePreviews: async (
    actorUserId: string,
    limit = 5,
    db: Queryable = dbPool
  ): Promise<MatchRoomListRow[]> => {
    const result = await db.query<MatchRoomListRow>(
      `SELECT
         mr.id,
         mr.game_id,
         mr.ruleset_id,
         mr.room_code,
         mr.status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.max_participants,
         mr.title,
         mr.created_by_user_id,
         mr.created_at,
         mr.updated_at,
         mr.expires_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         COUNT(mp.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants mp
         ON mp.match_room_id = mr.id
        AND mp.participant_status = 'joined'
       WHERE (
          mr.status = ANY($1::match_room_status[])
          OR (mr.created_by_user_id = $2 AND mr.status = 'draft')
       )
       AND (
         mr.status <> 'open'
         OR mr.expires_at IS NULL
         OR mr.expires_at > NOW()
       )
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title
       ORDER BY
         CASE mr.status
           WHEN 'open' THEN 1
           WHEN 'awaiting_funding' THEN 2
           WHEN 'funding_review' THEN 3
           WHEN 'funded' THEN 4
           WHEN 'active' THEN 5
           WHEN 'awaiting_results' THEN 6
           WHEN 'under_review' THEN 7
           WHEN 'disputed' THEN 8
           WHEN 'settlement_pending' THEN 9
           WHEN 'draft' THEN 10
           WHEN 'completed' THEN 11
           ELSE 12
         END ASC,
         mr.created_at DESC
       LIMIT $3`,
      [
        ["open", "awaiting_funding", "funding_review", "funded", "active", "awaiting_results", "under_review", "disputed", "settlement_pending", "completed"],
        actorUserId,
        Math.min(Math.max(limit, 1), 10)
      ]
    );

    return result.rows;
  },

  listOpenPlayablePreviews: async (
    actorUserId: string,
    limit = 4,
    db: Queryable = dbPool
  ): Promise<MatchRoomListRow[]> => {
    const result = await db.query<MatchRoomListRow>(
      `SELECT
         mr.id,
         mr.game_id,
         mr.ruleset_id,
         mr.room_code,
         mr.status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.max_participants,
         mr.title,
         mr.created_by_user_id,
         mr.created_at,
         mr.updated_at,
         mr.expires_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         COUNT(joined_participants.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants joined_participants
         ON joined_participants.match_room_id = mr.id
        AND joined_participants.participant_status = 'joined'
       WHERE mr.status = 'open'
         AND mr.created_by_user_id <> $1
         AND (mr.expires_at IS NULL OR mr.expires_at > NOW())
         AND NOT EXISTS (
           SELECT 1
           FROM match_participants own_participant
           WHERE own_participant.match_room_id = mr.id
             AND own_participant.user_id = $1
             AND own_participant.participant_status = 'joined'
         )
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title
       HAVING COUNT(joined_participants.id) < mr.max_participants
       ORDER BY mr.created_at DESC
       LIMIT $2`,
      [actorUserId, Math.min(Math.max(limit, 1), 12)]
    );

    return result.rows;
  },

  listUserActionPreviews: async (
    actorUserId: string,
    limit = 6,
    db: Queryable = dbPool
  ): Promise<MatchRoomListRow[]> => {
    const result = await db.query<MatchRoomListRow>(
      `SELECT
         mr.id,
         mr.game_id,
         mr.ruleset_id,
         mr.room_code,
         mr.status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.max_participants,
         mr.title,
         mr.created_by_user_id,
         mr.created_at,
         mr.updated_at,
         mr.expires_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         COUNT(joined_participants.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants joined_participants
         ON joined_participants.match_room_id = mr.id
        AND joined_participants.participant_status = 'joined'
       WHERE (
         mr.created_by_user_id = $1
         OR EXISTS (
           SELECT 1
           FROM match_participants own_participant
           WHERE own_participant.match_room_id = mr.id
             AND own_participant.user_id = $1
             AND own_participant.participant_status = 'joined'
         )
       )
       AND mr.status = ANY($2::match_room_status[])
       AND (
         mr.status <> 'open'
         OR mr.expires_at IS NULL
         OR mr.expires_at > NOW()
       )
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title
       ORDER BY
         CASE mr.status
           WHEN 'awaiting_funding' THEN 1
           WHEN 'funding_review' THEN 2
           WHEN 'funded' THEN 3
           WHEN 'active' THEN 4
           WHEN 'awaiting_results' THEN 5
           WHEN 'under_review' THEN 6
           WHEN 'disputed' THEN 7
           WHEN 'settlement_pending' THEN 8
           WHEN 'open' THEN 9
           ELSE 10
         END ASC,
         mr.updated_at DESC
       LIMIT $3`,
      [
        actorUserId,
        ["open", "awaiting_funding", "funding_review", "funded", "active", "awaiting_results", "under_review", "disputed", "settlement_pending"],
        Math.min(Math.max(limit, 1), 12)
      ]
    );

    return result.rows;
  },

  listUserReviewPreviews: async (
    actorUserId: string,
    limit = 4,
    db: Queryable = dbPool
  ): Promise<MatchRoomListRow[]> => {
    const result = await db.query<MatchRoomListRow>(
      `SELECT
         mr.id,
         mr.game_id,
         mr.ruleset_id,
         mr.room_code,
         mr.status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.max_participants,
         mr.title,
         mr.created_by_user_id,
         mr.created_at,
         mr.updated_at,
         mr.expires_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         COUNT(joined_participants.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants joined_participants
         ON joined_participants.match_room_id = mr.id
        AND joined_participants.participant_status = 'joined'
       WHERE mr.status IN ('under_review', 'disputed')
         AND (
           mr.created_by_user_id = $1
           OR EXISTS (
             SELECT 1
             FROM match_participants own_participant
             WHERE own_participant.match_room_id = mr.id
               AND own_participant.user_id = $1
               AND own_participant.participant_status = 'joined'
           )
         )
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title
       ORDER BY mr.updated_at DESC
       LIMIT $2`,
      [actorUserId, Math.min(Math.max(limit, 1), 12)]
    );

    return result.rows;
  },

  listLobby: async (
    status?: MatchRoomStatus,
    actorUserId?: string,
    db: Queryable = dbPool
  ): Promise<Array<MatchRoom & { participant_count: number }>> => {
    const visibleStatuses = status
      ? [status]
      : ["open", "awaiting_funding", "funding_review", "funded", "active", "awaiting_results", "under_review", "disputed", "settlement_pending", "completed"];
    const result = await db.query<MatchRoom & { participant_count: number }>(
      `SELECT
         mr.*,
         COUNT(mp.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN match_participants mp
         ON mp.match_room_id = mr.id
        AND mp.participant_status = 'joined'
       WHERE (
          mr.status = ANY($1::match_room_status[])
          OR ($2::text IS NOT NULL AND $3::boolean AND mr.created_by_user_id = $2 AND mr.status = 'draft')
       )
       AND (
         mr.status <> 'open'
         OR mr.expires_at IS NULL
         OR mr.expires_at > NOW()
         OR (
           $3::boolean
           AND mr.expires_at <= NOW()
           AND mr.metadata->>'product_surface' = 'challenge_marketplace'
           AND (
             mr.created_by_user_id = $2
             OR EXISTS (
               SELECT 1
               FROM match_participants own_expired_participant
               WHERE own_expired_participant.match_room_id = mr.id
                 AND own_expired_participant.user_id = $2
                 AND own_expired_participant.participant_status = 'joined'
             )
           )
         )
       )
       GROUP BY mr.id
       ORDER BY mr.created_at DESC
       LIMIT 50`,
      [visibleStatuses, actorUserId ?? null, !status]
    );

    return result.rows;
  },

  listLobbySummary: async (
    status?: MatchRoomStatus,
    actorUserId?: string,
    db: Queryable = dbPool
  ): Promise<MatchRoomListRow[]> => {
    const visibleStatuses = status
      ? [status]
      : ["open", "awaiting_funding", "funding_review", "funded", "active", "awaiting_results", "under_review", "disputed", "settlement_pending", "completed"];
    const result = await db.query<MatchRoomListRow>(
      `SELECT
         mr.id,
         mr.game_id,
         mr.ruleset_id,
         mr.room_code,
         mr.status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.max_participants,
         mr.title,
         mr.created_by_user_id,
         mr.created_at,
         mr.updated_at,
         mr.expires_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         COUNT(mp.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants mp
         ON mp.match_room_id = mr.id
        AND mp.participant_status = 'joined'
       WHERE (
          mr.status = ANY($1::match_room_status[])
          OR ($2::text IS NOT NULL AND $3::boolean AND mr.created_by_user_id = $2 AND mr.status = 'draft')
       )
       AND (
         mr.status <> 'open'
         OR mr.expires_at IS NULL
         OR mr.expires_at > NOW()
         OR (
           $3::boolean
           AND mr.expires_at <= NOW()
           AND mr.metadata->>'product_surface' = 'challenge_marketplace'
           AND (
             mr.created_by_user_id = $2
             OR EXISTS (
               SELECT 1
               FROM match_participants own_expired_participant
               WHERE own_expired_participant.match_room_id = mr.id
                 AND own_expired_participant.user_id = $2
                 AND own_expired_participant.participant_status = 'joined'
             )
           )
         )
       )
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title
       ORDER BY mr.created_at DESC
       LIMIT 50`,
      [visibleStatuses, actorUserId ?? null, !status]
    );

    return result.rows;
  },

  listLobbySummaryPage: async (
    input: { status?: MatchRoomStatus; actorUserId?: string; cursor?: string; limit?: number },
    db: Queryable = dbPool
  ): Promise<MatchRoomListPage> => {
    const visibleStatuses = input.status ? [input.status] : defaultVisibleRoomStatuses;
    const includeOwnDrafts = !input.status || input.status === "draft";
    const includeExpiredHistory = !input.status;
    const decodedCursor = decodeCursor(input.cursor);
    const limit = Math.min(Math.max(input.limit ?? 24, 1), 50);
    const result = await db.query<MatchRoomListRow>(
      `SELECT
         mr.id,
         mr.game_id,
         mr.ruleset_id,
         mr.room_code,
         mr.status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.max_participants,
         mr.title,
         mr.created_by_user_id,
         mr.created_at,
         mr.updated_at,
         mr.expires_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         COUNT(mp.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants mp
         ON mp.match_room_id = mr.id
        AND mp.participant_status = 'joined'
       WHERE (
          mr.status = ANY($1::match_room_status[])
          OR ($2::text IS NOT NULL AND $3::boolean AND mr.created_by_user_id = $2 AND mr.status = 'draft')
       )
       AND (
          mr.status <> 'open'
          OR mr.expires_at IS NULL
          OR mr.expires_at > NOW()
          OR (
            $7::boolean
            AND mr.expires_at <= NOW()
            AND mr.metadata->>'product_surface' = 'challenge_marketplace'
            AND (
              mr.created_by_user_id = $2
              OR EXISTS (
                SELECT 1
                FROM match_participants own_expired_participant
                WHERE own_expired_participant.match_room_id = mr.id
                  AND own_expired_participant.user_id = $2
                  AND own_expired_participant.participant_status = 'joined'
              )
            )
          )
       )
       AND (
          $4::timestamptz IS NULL
          OR (mr.created_at, mr.id) < ($4::timestamptz, $5::uuid)
       )
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title
       ORDER BY mr.created_at DESC, mr.id DESC
       LIMIT $6`,
      [
        visibleStatuses,
        input.actorUserId ?? null,
        includeOwnDrafts,
        decodedCursor?.created_at ?? null,
        decodedCursor?.id ?? null,
        limit + 1,
        includeExpiredHistory
      ]
    );

    const rows = result.rows.slice(0, limit);
    const nextRow = result.rows.length > limit ? rows.at(-1) : null;
    return { rooms: rows, next_cursor: nextRow ? encodeCursor(nextRow) : null };
  },

  lobbyStatusCounts: async (
    actorUserId?: string,
    db: Queryable = dbPool
  ): Promise<Partial<Record<MatchRoomStatus, number>>> => {
    const result = await db.query<{ status: MatchRoomStatus; count: string }>(
      `SELECT mr.status, COUNT(*) AS count
       FROM match_rooms mr
       WHERE (
          mr.status = ANY($1::match_room_status[])
          OR ($2::text IS NOT NULL AND mr.created_by_user_id = $2 AND mr.status = 'draft')
       )
       AND (
         mr.status <> 'open'
         OR mr.expires_at IS NULL
         OR mr.expires_at > NOW()
       )
       GROUP BY mr.status`,
      [defaultVisibleRoomStatuses, actorUserId ?? null]
    );

    return Object.fromEntries(result.rows.map((row) => [row.status, Number.parseInt(row.count, 10)]));
  },

  create: async (input: CreateMatchRoomInput, db: Queryable = dbPool): Promise<MatchRoom> => {
    const result = await db.query<MatchRoom>(
      `INSERT INTO match_rooms (
         room_code,
         game_id,
         ruleset_id,
         created_by_user_id,
         currency,
         entry_amount_minor,
         commission_bps,
         title,
         metadata,
         expires_at
       )
       VALUES ($1, $2, $3, $4, COALESCE($5, 'NGN'), $6, $7, $8, $9::jsonb, $10)
       RETURNING *`,
      [
        input.roomCode,
        input.gameId,
        input.rulesetId,
        input.createdByUserId,
        input.currency ?? null,
        input.entryAmountMinor,
        input.commissionBps,
        input.title ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.expiresAt ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Match room creation failed.");
    return row;
  },

  findByIdForUpdate: async (id: string, db: Queryable): Promise<MatchRoom | null> => {
    const result = await db.query<MatchRoom>("SELECT * FROM match_rooms WHERE id = $1 FOR UPDATE", [id]);
    return result.rows[0] ?? null;
  },

  findByCodeForUpdate: async (roomCode: string, db: Queryable): Promise<MatchRoom | null> => {
    const result = await db.query<MatchRoom>(
      "SELECT * FROM match_rooms WHERE room_code = $1 FOR UPDATE",
      [roomCode.toUpperCase()]
    );
    return result.rows[0] ?? null;
  },

  findById: async (id: string, db: Queryable = dbPool): Promise<MatchRoom | null> => {
    const result = await db.query<MatchRoom>("SELECT * FROM match_rooms WHERE id = $1", [id]);
    return result.rows[0] ?? null;
  },

  findSummaryById: async (id: string, db: Queryable = dbPool): Promise<MatchRoomListRow | null> => {
    const result = await db.query<MatchRoomListRow>(
      `SELECT
         mr.id,
         mr.game_id,
         mr.ruleset_id,
         mr.room_code,
         mr.status,
         mr.currency,
         mr.entry_amount_minor,
         mr.commission_bps,
         mr.max_participants,
         mr.title,
         mr.created_by_user_id,
         mr.created_at,
         mr.updated_at,
         mr.expires_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         COUNT(mp.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants mp
         ON mp.match_room_id = mr.id
        AND mp.participant_status = 'joined'
       WHERE mr.id = $1
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title`,
      [id]
    );
    return result.rows[0] ?? null;
  },

  findShellById: async (id: string, db: Queryable = dbPool): Promise<MatchRoomShell | null> => {
    const roomResult = await db.query<MatchRoomShell["room"]>(
      `SELECT
         mr.*,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         r.title AS ruleset_title,
         r.rules AS ruleset_rules,
         COUNT(mp.id)::int AS participant_count
       FROM match_rooms mr
       LEFT JOIN games g ON g.id = mr.game_id
       LEFT JOIN match_rulesets r ON r.id = mr.ruleset_id
       LEFT JOIN match_participants mp
         ON mp.match_room_id = mr.id
        AND mp.participant_status = 'joined'
       WHERE mr.id = $1
       GROUP BY mr.id, g.slug, g.name, r.slug, r.title, r.rules`,
      [id]
    );
    const room = roomResult.rows[0];
    if (!room) return null;
    const [participants, tournamentMatchCheckIns, startConfirmations] = await Promise.all([
      matchRoomQueries.listParticipants(id, db),
      matchRoomQueries.listTournamentMatchCheckIns(id, db),
      matchRoomQueries.listStartConfirmations(id, db)
    ]);
    return { room, participants, tournament_match_check_ins: tournamentMatchCheckIns, start_confirmations: startConfirmations };
  },

  updateStatus: async (
    id: string,
    toStatus: MatchRoomStatus,
    db: Queryable
  ): Promise<MatchRoom> => {
    const result = await db.query<MatchRoom>(
      `UPDATE match_rooms
       SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, toStatus]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Match room status update failed.");
    return row;
  },

  createParticipant: async (
    input: CreateParticipantInput,
    db: Queryable = dbPool
  ): Promise<MatchParticipant> => {
    const result = await db.query<MatchParticipant>(
      `INSERT INTO match_participants (match_room_id, user_id, slot, funding_status, metadata)
       VALUES ($1, $2, $3, COALESCE($4, 'pending'::funding_status), $5::jsonb)
       RETURNING *`,
      [
        input.matchRoomId,
        input.userId,
        input.slot,
        input.fundingStatus ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Match participant creation failed.");
    return row;
  },

  findParticipant: async (
    matchRoomId: string,
    userId: string,
    db: Queryable = dbPool
  ): Promise<MatchParticipant | null> => {
    const result = await db.query<MatchParticipant>(
      `SELECT * FROM match_participants
       WHERE match_room_id = $1 AND user_id = $2
       LIMIT 1`,
      [matchRoomId, userId]
    );

    return result.rows[0] ?? null;
  },

  findParticipantById: async (
    participantId: string,
    db: Queryable = dbPool
  ): Promise<MatchParticipant | null> => {
    const result = await db.query<MatchParticipant>(
      `SELECT * FROM match_participants
       WHERE id = $1
       LIMIT 1`,
      [participantId]
    );

    return result.rows[0] ?? null;
  },

  listParticipants: async (matchRoomId: string, db: Queryable = dbPool): Promise<MatchParticipant[]> => {
    const result = await db.query<MatchParticipant>(
      `SELECT * FROM match_participants
       WHERE match_room_id = $1
       ORDER BY slot ASC`,
      [matchRoomId]
    );
    return result.rows;
  },

  countJoinedParticipants: async (matchRoomId: string, db: Queryable = dbPool): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM match_participants
       WHERE match_room_id = $1
         AND participant_status = 'joined'`,
      [matchRoomId]
    );

    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  },

  createStateEvent: async (
    input: {
      matchRoomId: string;
      fromStatus: MatchRoomStatus | null;
      toStatus: MatchRoomStatus;
      actorUserId?: string;
      reason: string;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<MatchStateEvent> => {
    const result = await db.query<MatchStateEvent>(
      `INSERT INTO match_state_events (
         match_room_id,
         from_status,
         to_status,
         actor_user_id,
         reason,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [
        input.matchRoomId,
        input.fromStatus,
        input.toStatus,
        input.actorUserId ?? null,
        input.reason,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Match state event creation failed.");
    return row;
  },

  listStateEvents: async (matchRoomId: string, db: Queryable = dbPool): Promise<MatchStateEvent[]> => {
    const result = await db.query<MatchStateEvent>(
      "SELECT * FROM match_state_events WHERE match_room_id = $1 ORDER BY created_at ASC",
      [matchRoomId]
    );
    return result.rows;
  },

  createTournamentMatchCheckIn: async (
    input: {
      tournamentId: string;
      tournamentMatchId: string;
      matchRoomId: string;
      participantId: string;
      userId: string;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<TournamentMatchCheckIn> => {
    const result = await db.query<TournamentMatchCheckIn>(
      `INSERT INTO tournament_match_check_ins (
         tournament_id,
         tournament_match_id,
         match_room_id,
         participant_id,
         user_id,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
         ON CONFLICT (tournament_match_id, user_id, match_room_id)
       DO UPDATE SET metadata = tournament_match_check_ins.metadata || EXCLUDED.metadata
       RETURNING *`,
      [
        input.tournamentId,
        input.tournamentMatchId,
        input.matchRoomId,
        input.participantId,
        input.userId,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament match check-in failed.");
    return row;
  },

  listTournamentMatchCheckIns: async (
    matchRoomId: string,
    db: Queryable = dbPool
  ): Promise<TournamentMatchCheckIn[]> => {
    const result = await db.query<TournamentMatchCheckIn>(
      `SELECT *
       FROM tournament_match_check_ins
       WHERE match_room_id = $1
       ORDER BY checked_in_at ASC`,
      [matchRoomId]
    );
    return result.rows;
  },

  createStartConfirmation: async (
    input: {
      matchRoomId: string;
      participantId: string;
      userId: string;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<MatchStartConfirmation> => {
    const result = await db.query<MatchStartConfirmation>(
      `INSERT INTO match_start_confirmations (
         match_room_id,
         participant_id,
         user_id,
         metadata
       )
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (match_room_id, participant_id)
       DO UPDATE SET metadata = match_start_confirmations.metadata || EXCLUDED.metadata
       RETURNING *`,
      [
        input.matchRoomId,
        input.participantId,
        input.userId,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Match start confirmation failed.");
    return row;
  },

  listStartConfirmations: async (
    matchRoomId: string,
    db: Queryable = dbPool
  ): Promise<MatchStartConfirmation[]> => {
    const result = await db.query<MatchStartConfirmation>(
      `SELECT *
       FROM match_start_confirmations
       WHERE match_room_id = $1
       ORDER BY confirmed_at ASC`,
      [matchRoomId]
    );
    return result.rows;
  }
};
