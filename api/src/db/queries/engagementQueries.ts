import { dbPool } from "../../config/db.js";
import type { Queryable } from "../dbTypes.js";

export type LadderPeriod = "daily" | "weekly";
export type LadderSnapshotStatus = "draft" | "published" | "reset";
export type LadderEntryReviewStatus = "visible" | "held" | "hidden";

export type PlayerLadderRow = {
  rank: number;
  user_id: string;
  username: string | null;
  display_name: string | null;
  city: string | null;
  region: string | null;
  game_slug: string;
  game_name: string;
  wins: number;
  matches_played: number;
  score: number;
};

export type PlayerLadderSourceRow = PlayerLadderRow & {
  source_settlement_ids: string[];
};

export type LadderWindow = {
  period_start: string;
  period_end: string;
};

export type LadderScope = {
  game_slug: string | null;
  city: string | null;
  wins: number;
};

export type PlayerLadderSnapshot = {
  id: string;
  period: LadderPeriod;
  game_id: string | null;
  game_slug: string | null;
  game_name: string | null;
  city: string | null;
  period_start: string;
  period_end: string;
  status: LadderSnapshotStatus;
  generated_by_user_id: string | null;
  generated_at: string;
  published_by_user_id: string | null;
  published_at: string | null;
  reset_by_user_id: string | null;
  reset_at: string | null;
  admin_note: string | null;
  entry_count: number;
  visible_entry_count: number;
  held_entry_count: number;
  hidden_entry_count: number;
  created_at: string;
  updated_at: string;
};

export type PlayerLadderSnapshotEntry = {
  id: string;
  snapshot_id: string;
  rank: number;
  user_id: string;
  username_snapshot: string | null;
  display_name_snapshot: string | null;
  city_snapshot: string | null;
  region_snapshot: string | null;
  game_slug_snapshot: string;
  game_name_snapshot: string;
  wins: number;
  matches_played: number;
  score: number;
  source_settlement_ids: string[];
  review_status: LadderEntryReviewStatus;
  reviewed_by_user_id: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
};

export type PlayerMissionProgress = {
  profile_complete: boolean;
  completed_matches: number;
  tournament_entries: number;
  verified_match_wins: number;
  invites_sent: number;
};

export const engagementQueries = {
  currentWindow: async (period: LadderPeriod, db: Queryable = dbPool): Promise<LadderWindow> => {
    const expression = period === "daily" ? "date_trunc('day', NOW())" : "date_trunc('week', NOW())";
    const interval = period === "daily" ? "1 day" : "1 week";
    const result = await db.query<LadderWindow>(
      `SELECT ${expression} AS period_start, ${expression} + interval '${interval}' AS period_end`
    );
    const row = result.rows[0];
    if (!row) throw new Error("Ladder period window could not be resolved.");
    return row;
  },

  findGameIdBySlug: async (gameSlug: string, db: Queryable = dbPool): Promise<string | null> => {
    const result = await db.query<{ id: string }>("SELECT id FROM games WHERE slug = $1", [gameSlug]);
    return result.rows[0]?.id ?? null;
  },

  listActiveLadderScopes: async (
    input: { periodStart: string; periodEnd: string; limit?: number },
    db: Queryable = dbPool
  ): Promise<LadderScope[]> => {
    const limit = Math.min(Math.max(input.limit ?? 100, 1), 250);
    const result = await db.query<LadderScope>(
      `WITH winners AS (
         SELECT
           g.slug AS game_slug,
           NULLIF(trim(pp.city), '') AS city,
           COUNT(*)::int AS wins
         FROM match_settlements s
         INNER JOIN match_rooms mr ON mr.id = s.match_room_id
         INNER JOIN games g ON g.id = mr.game_id
         INNER JOIN app_users u ON u.id = s.winner_user_id
         INNER JOIN player_profiles pp ON pp.user_id = s.winner_user_id
         WHERE s.status IN ('reserved', 'payout_pending', 'completed')
           AND s.reserved_at >= $1::timestamptz
           AND s.reserved_at < $2::timestamptz
           AND pp.visibility = 'public'
           AND pp.profile_completed_at IS NOT NULL
           AND u.status = 'active'
           AND COALESCE(u.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
         GROUP BY g.slug, NULLIF(trim(pp.city), '')
       ),
       scopes AS (
         SELECT game_slug, NULL::text AS city, SUM(wins)::int AS wins
         FROM winners
         GROUP BY game_slug
         UNION ALL
         SELECT NULL::text AS game_slug, city, SUM(wins)::int AS wins
         FROM winners
         WHERE city IS NOT NULL
         GROUP BY city
         UNION ALL
         SELECT game_slug, city, wins
         FROM winners
         WHERE city IS NOT NULL
       )
       SELECT game_slug, city, wins
       FROM scopes
       ORDER BY wins DESC, game_slug ASC NULLS FIRST, city ASC NULLS FIRST
       LIMIT $3`,
      [input.periodStart, input.periodEnd, limit]
    );

    return result.rows;
  },

  listLiveLadder: async (
    input: {
      period: LadderPeriod;
      gameSlug?: string;
      city?: string;
      limit?: number;
      periodStart?: string;
      periodEnd?: string;
    },
    db: Queryable = dbPool
  ): Promise<PlayerLadderSourceRow[]> => {
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
    const window = input.periodStart && input.periodEnd
      ? { period_start: input.periodStart, period_end: input.periodEnd }
      : await engagementQueries.currentWindow(input.period, db);

    const result = await db.query<PlayerLadderSourceRow>(
      `WITH verified_matches AS (
         SELECT
           s.winner_user_id AS user_id,
           mr.game_id,
           COUNT(*)::int AS wins,
           COUNT(DISTINCT s.match_room_id)::int AS matches_played,
           ARRAY_AGG(s.id ORDER BY s.reserved_at ASC, s.id ASC)::uuid[] AS source_settlement_ids
         FROM match_settlements s
         INNER JOIN match_rooms mr ON mr.id = s.match_room_id
         WHERE s.status IN ('reserved', 'payout_pending', 'completed')
           AND s.reserved_at >= $3::timestamptz
           AND s.reserved_at < $4::timestamptz
         GROUP BY s.winner_user_id, mr.game_id
       ),
       scored AS (
         SELECT
           vm.user_id,
           pp.username,
           pp.display_name,
           pp.city,
           pp.region,
           g.slug AS game_slug,
           g.name AS game_name,
           vm.wins,
           vm.matches_played,
           (vm.wins * 100 + vm.matches_played * 10 + COALESCE(pp.reputation_score, 1000) / 50)::int AS score,
           vm.source_settlement_ids
         FROM verified_matches vm
         INNER JOIN app_users u ON u.id = vm.user_id
         INNER JOIN player_profiles pp ON pp.user_id = vm.user_id
         INNER JOIN games g ON g.id = vm.game_id
         WHERE pp.visibility = 'public'
           AND pp.profile_completed_at IS NOT NULL
           AND u.status = 'active'
           AND COALESCE(u.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           AND ($1::text IS NULL OR g.slug = $1)
           AND ($2::text IS NULL OR LOWER(COALESCE(pp.city, '')) = LOWER($2))
       )
       SELECT
         ROW_NUMBER() OVER (ORDER BY score DESC, wins DESC, matches_played DESC, username ASC)::int AS rank,
         *
       FROM scored
       ORDER BY rank ASC
       LIMIT $5`,
      [input.gameSlug ?? null, input.city ?? null, window.period_start, window.period_end, limit]
    );

    return result.rows;
  },

  listPublishedSnapshotLadder: async (
    input: { period: LadderPeriod; gameSlug?: string; city?: string; limit?: number },
    db: Queryable = dbPool
  ): Promise<PlayerLadderRow[]> => {
    const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
    const window = await engagementQueries.currentWindow(input.period, db);
    const result = await db.query<PlayerLadderRow>(
      `WITH target_snapshot AS (
         SELECT pls.id
         FROM player_ladder_snapshots pls
         LEFT JOIN games g ON g.id = pls.game_id
         WHERE pls.period = $1::ladder_period_kind
           AND pls.period_start = $2::timestamptz
           AND pls.status = 'published'
           AND ($3::text IS NULL OR g.slug = $3)
           AND ($4::text IS NULL OR LOWER(COALESCE(pls.city, '')) = LOWER($4))
         ORDER BY pls.generated_at DESC
         LIMIT 1
       )
       SELECT
         e.rank,
         e.user_id,
         e.username_snapshot AS username,
         e.display_name_snapshot AS display_name,
         e.city_snapshot AS city,
         e.region_snapshot AS region,
         e.game_slug_snapshot AS game_slug,
         e.game_name_snapshot AS game_name,
         e.wins,
         e.matches_played,
         e.score
       FROM target_snapshot ts
       INNER JOIN player_ladder_snapshot_entries e ON e.snapshot_id = ts.id
       WHERE e.review_status = 'visible'
       ORDER BY e.rank ASC
       LIMIT $5`,
      [input.period, window.period_start, input.gameSlug ?? null, input.city ?? null, limit]
    );

    return result.rows;
  },

  listLadder: async (
    input: {
      period: LadderPeriod;
      gameSlug?: string;
      city?: string;
      limit?: number;
    },
    db: Queryable = dbPool
  ): Promise<PlayerLadderRow[]> => {
    const snapshotRows = await engagementQueries.listPublishedSnapshotLadder(input, db);
    if (snapshotRows.length > 0) return snapshotRows;
    return engagementQueries.listLiveLadder(input, db);
  },

  upsertSnapshot: async (
    input: {
      period: LadderPeriod;
      gameId?: string | null;
      city?: string | null;
      periodStart: string;
      periodEnd: string;
      actorUserId?: string | null;
      adminNote?: string | null;
      status?: LadderSnapshotStatus;
    },
    db: Queryable
  ): Promise<PlayerLadderSnapshot> => {
    const result = await db.query<PlayerLadderSnapshot>(
      `INSERT INTO player_ladder_snapshots (
         period,
         game_id,
         city,
         period_start,
         period_end,
         status,
         generated_by_user_id,
         generated_at,
         published_by_user_id,
         published_at,
         admin_note
       )
       VALUES ($1, $2, $3, $4, $5, $6::ladder_snapshot_status, $7, NOW(), CASE WHEN $6::ladder_snapshot_status = 'published' THEN $7 ELSE NULL END, CASE WHEN $6::ladder_snapshot_status = 'published' THEN NOW() ELSE NULL END, $8)
       ON CONFLICT (period, period_start, COALESCE(game_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(COALESCE(city, '')))
       DO UPDATE SET
         period_end = EXCLUDED.period_end,
         status = EXCLUDED.status,
         generated_by_user_id = EXCLUDED.generated_by_user_id,
         generated_at = NOW(),
         published_by_user_id = CASE WHEN EXCLUDED.status = 'published' THEN EXCLUDED.generated_by_user_id ELSE player_ladder_snapshots.published_by_user_id END,
         published_at = CASE WHEN EXCLUDED.status = 'published' THEN NOW() ELSE player_ladder_snapshots.published_at END,
         reset_by_user_id = NULL,
         reset_at = NULL,
         admin_note = EXCLUDED.admin_note,
         updated_at = NOW()
       RETURNING
         player_ladder_snapshots.*,
         NULL::text AS game_slug,
         NULL::text AS game_name,
         0::int AS entry_count,
         0::int AS visible_entry_count,
         0::int AS held_entry_count,
         0::int AS hidden_entry_count`,
      [
        input.period,
        input.gameId ?? null,
        input.city ?? null,
        input.periodStart,
        input.periodEnd,
        input.status ?? "published",
        input.actorUserId ?? null,
        input.adminNote ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Ladder snapshot could not be saved.");
    return row;
  },

  replaceSnapshotEntries: async (
    snapshotId: string,
    rows: PlayerLadderSourceRow[],
    db: Queryable
  ): Promise<PlayerLadderSnapshotEntry[]> => {
    await db.query("DELETE FROM player_ladder_snapshot_entries WHERE snapshot_id = $1", [snapshotId]);
    const entries: PlayerLadderSnapshotEntry[] = [];

    for (const row of rows) {
      const result = await db.query<PlayerLadderSnapshotEntry>(
        `INSERT INTO player_ladder_snapshot_entries (
           snapshot_id,
           rank,
           user_id,
           username_snapshot,
           display_name_snapshot,
           city_snapshot,
           region_snapshot,
           game_slug_snapshot,
           game_name_snapshot,
           wins,
           matches_played,
           score,
           source_settlement_ids
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::uuid[])
         RETURNING *`,
        [
          snapshotId,
          row.rank,
          row.user_id,
          row.username,
          row.display_name,
          row.city,
          row.region,
          row.game_slug,
          row.game_name,
          row.wins,
          row.matches_played,
          row.score,
          row.source_settlement_ids
        ]
      );
      const entry = result.rows[0];
      if (entry) entries.push(entry);
    }

    return entries;
  },

  listSnapshots: async (
    input: { period?: LadderPeriod; status?: LadderSnapshotStatus; limit?: number } = {},
    db: Queryable = dbPool
  ): Promise<PlayerLadderSnapshot[]> => {
    const limit = Math.min(Math.max(input.limit ?? 20, 1), 100);
    const result = await db.query<PlayerLadderSnapshot>(
      `SELECT
         pls.*,
         g.slug AS game_slug,
         g.name AS game_name,
         COUNT(e.id)::int AS entry_count,
         COUNT(e.id) FILTER (WHERE e.review_status = 'visible')::int AS visible_entry_count,
         COUNT(e.id) FILTER (WHERE e.review_status = 'held')::int AS held_entry_count,
         COUNT(e.id) FILTER (WHERE e.review_status = 'hidden')::int AS hidden_entry_count
       FROM player_ladder_snapshots pls
       LEFT JOIN games g ON g.id = pls.game_id
       LEFT JOIN player_ladder_snapshot_entries e ON e.snapshot_id = pls.id
       WHERE ($1::ladder_period_kind IS NULL OR pls.period = $1)
         AND ($2::ladder_snapshot_status IS NULL OR pls.status = $2)
       GROUP BY pls.id, g.slug, g.name
       ORDER BY pls.period_start DESC, pls.generated_at DESC
       LIMIT $3`,
      [input.period ?? null, input.status ?? null, limit]
    );

    return result.rows;
  },

  findSnapshotById: async (snapshotId: string, db: Queryable = dbPool): Promise<PlayerLadderSnapshot | null> => {
    const result = await db.query<PlayerLadderSnapshot>(
      `SELECT
         pls.*,
         g.slug AS game_slug,
         g.name AS game_name,
         COUNT(e.id)::int AS entry_count,
         COUNT(e.id) FILTER (WHERE e.review_status = 'visible')::int AS visible_entry_count,
         COUNT(e.id) FILTER (WHERE e.review_status = 'held')::int AS held_entry_count,
         COUNT(e.id) FILTER (WHERE e.review_status = 'hidden')::int AS hidden_entry_count
       FROM player_ladder_snapshots pls
       LEFT JOIN games g ON g.id = pls.game_id
       LEFT JOIN player_ladder_snapshot_entries e ON e.snapshot_id = pls.id
       WHERE pls.id = $1
       GROUP BY pls.id, g.slug, g.name`,
      [snapshotId]
    );

    return result.rows[0] ?? null;
  },

  listSnapshotEntries: async (
    snapshotId: string,
    input: { includeHidden?: boolean } = {},
    db: Queryable = dbPool
  ): Promise<PlayerLadderSnapshotEntry[]> => {
    const result = await db.query<PlayerLadderSnapshotEntry>(
      `SELECT *
       FROM player_ladder_snapshot_entries
       WHERE snapshot_id = $1
         AND ($2::boolean = TRUE OR review_status <> 'hidden')
       ORDER BY rank ASC`,
      [snapshotId, input.includeHidden ?? false]
    );

    return result.rows;
  },

  updateSnapshotStatus: async (
    input: { snapshotId: string; status: LadderSnapshotStatus; actorUserId: string; note?: string | null },
    db: Queryable = dbPool
  ): Promise<PlayerLadderSnapshot> => {
    const result = await db.query<PlayerLadderSnapshot>(
      `UPDATE player_ladder_snapshots
       SET status = $2::ladder_snapshot_status,
           published_by_user_id = CASE WHEN $2::ladder_snapshot_status = 'published' THEN $3 ELSE published_by_user_id END,
           published_at = CASE WHEN $2::ladder_snapshot_status = 'published' THEN NOW() ELSE published_at END,
           reset_by_user_id = CASE WHEN $2::ladder_snapshot_status = 'reset' THEN $3 ELSE reset_by_user_id END,
           reset_at = CASE WHEN $2::ladder_snapshot_status = 'reset' THEN NOW() ELSE reset_at END,
           admin_note = COALESCE($4, admin_note),
           updated_at = NOW()
       WHERE id = $1
       RETURNING
         player_ladder_snapshots.*,
         NULL::text AS game_slug,
         NULL::text AS game_name,
         0::int AS entry_count,
         0::int AS visible_entry_count,
         0::int AS held_entry_count,
         0::int AS hidden_entry_count`,
      [input.snapshotId, input.status, input.actorUserId, input.note ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Ladder snapshot status could not be updated.");
    return row;
  },

  updateEntryReviewStatus: async (
    input: { entryId: string; reviewStatus: LadderEntryReviewStatus; actorUserId: string; note?: string | null },
    db: Queryable = dbPool
  ): Promise<PlayerLadderSnapshotEntry> => {
    const result = await db.query<PlayerLadderSnapshotEntry>(
      `UPDATE player_ladder_snapshot_entries
       SET review_status = $2,
           reviewed_by_user_id = $3,
           reviewed_at = NOW(),
           review_note = $4,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.entryId, input.reviewStatus, input.actorUserId, input.note ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Ladder entry review could not be updated.");
    return row;
  },

  missionProgress: async (userId: string, db: Queryable = dbPool): Promise<PlayerMissionProgress> => {
    const result = await db.query<PlayerMissionProgress>(
      `SELECT
         COALESCE(pp.profile_completed_at IS NOT NULL, FALSE) AS profile_complete,
         COALESCE(pp.completed_matches, 0)::int AS completed_matches,
         COALESCE(tournaments.count, 0)::int AS tournament_entries,
         COALESCE(match_wins.count, 0)::int AS verified_match_wins,
         COALESCE(invites.count, 0)::int AS invites_sent
       FROM app_users u
       LEFT JOIN player_profiles pp ON pp.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM tournament_entries
         WHERE captain_user_id = u.id
           AND status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated')
       ) tournaments ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM match_settlements
         WHERE winner_user_id = u.id
           AND status IN ('reserved', 'payout_pending', 'completed')
       ) match_wins ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM room_invites
         WHERE inviter_user_id = u.id
       ) invites ON TRUE
       WHERE u.id = $1`,
      [userId]
    );

    return result.rows[0] ?? {
      profile_complete: false,
      completed_matches: 0,
      tournament_entries: 0,
      verified_match_wins: 0,
      invites_sent: 0
    };
  }
};
