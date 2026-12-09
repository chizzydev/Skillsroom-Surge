import { dbPool } from "../../config/db.js";
import type { CommunityClan, CommunityClanMember } from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type CommunityClanFilters = {
  gameSlug?: string;
  city?: string;
  campus?: string;
  region?: string;
  limit?: number;
};

export type CommunityClanListRow = CommunityClan & {
  captain_username: string | null;
  captain_display_name: string | null;
  member_count: number;
  completed_tournaments: number;
  tournament_wins: number;
  podium_finishes: number;
  match_wins: number;
  match_losses: number;
  match_draws: number;
};

export type CommunityClanTournamentHistoryRow = {
  tournament_id: string;
  tournament_slug: string;
  tournament_title: string;
  tournament_status: string;
  tournament_format: string;
  tournament_game_slug: string | null;
  tournament_game_name: string | null;
  entry_id: string;
  entry_name: string;
  rank: number | null;
  points: number;
  wins: number;
  losses: number;
  draws: number;
  starts_at: string | null;
  ends_at: string | null;
};

function publicClanBaseSelect() {
  return `SELECT
    c.*,
    captain_profile.username AS captain_username,
    captain_profile.display_name AS captain_display_name,
    COALESCE(member_stats.member_count, 0)::int AS member_count,
    COALESCE(history_stats.completed_tournaments, 0)::int AS completed_tournaments,
    COALESCE(history_stats.tournament_wins, 0)::int AS tournament_wins,
    COALESCE(history_stats.podium_finishes, 0)::int AS podium_finishes,
    COALESCE(history_stats.match_wins, 0)::int AS match_wins,
    COALESCE(history_stats.match_losses, 0)::int AS match_losses,
    COALESCE(history_stats.match_draws, 0)::int AS match_draws
  FROM community_clans c
  INNER JOIN app_users captain_user ON captain_user.id = c.captain_user_id
  LEFT JOIN player_profiles captain_profile ON captain_profile.user_id = c.captain_user_id
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS member_count
    FROM community_clan_members cm
    WHERE cm.clan_id = c.id
      AND cm.status = 'active'
  ) member_stats ON TRUE
  LEFT JOIN LATERAL (
    SELECT
      COUNT(DISTINCT CASE WHEN t.status = 'completed' THEN t.id END)::int AS completed_tournaments,
      COUNT(DISTINCT CASE WHEN t.status = 'completed' AND ts.rank = 1 THEN t.id END)::int AS tournament_wins,
      COUNT(DISTINCT CASE WHEN t.status = 'completed' AND ts.rank BETWEEN 1 AND 3 THEN t.id END)::int AS podium_finishes,
      COUNT(*) FILTER (WHERE tms.result IN ('won', 'forfeit', 'no_show'))::int AS match_wins,
      COUNT(*) FILTER (WHERE tms.result IN ('lost', 'disqualified'))::int AS match_losses,
      COUNT(*) FILTER (WHERE tms.result = 'draw')::int AS match_draws
    FROM tournament_entries te
    INNER JOIN tournaments t ON t.id = te.tournament_id
    LEFT JOIN tournament_standings ts ON ts.tournament_id = te.tournament_id AND ts.entry_id = te.id AND ts.stage_id IS NULL
    LEFT JOIN tournament_match_sides tms ON tms.entry_id = te.id
    WHERE te.community_clan_id = c.id
      AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated', 'disqualified')
  ) history_stats ON TRUE
  WHERE c.visibility = 'public'
    AND c.moderation_status NOT IN ('restricted', 'suspended', 'banned')
    AND captain_user.status = 'active'
    AND COALESCE(captain_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')`;
}

export const communityClanQueries = {
  findCaptainClan: async (userId: string, db: Queryable = dbPool): Promise<CommunityClan | null> => {
    const result = await db.query<CommunityClan>(
      `SELECT *
       FROM community_clans
       WHERE captain_user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId]
    );
    return result.rows[0] ?? null;
  },

  upsertClan: async (
    input: {
      captainUserId: string;
      slug: string;
      name: string;
      tag?: string;
      description?: string;
      region: string;
      city?: string;
      campus?: string;
      avatarUrl?: string;
      bannerUrl?: string;
      visibility: CommunityClan["visibility"];
      gameFocus: string[];
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<CommunityClan> => {
    const result = await db.query<CommunityClan>(
      `INSERT INTO community_clans (
         captain_user_id,
         slug,
         name,
         tag,
         description,
         region,
         city,
         campus,
         avatar_url,
         banner_url,
         visibility,
         game_focus,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb)
       ON CONFLICT (captain_user_id) WHERE visibility <> 'hidden'
       DO UPDATE SET
         slug = EXCLUDED.slug,
         name = EXCLUDED.name,
         tag = EXCLUDED.tag,
         description = EXCLUDED.description,
         region = EXCLUDED.region,
         city = EXCLUDED.city,
         campus = EXCLUDED.campus,
         avatar_url = EXCLUDED.avatar_url,
         banner_url = EXCLUDED.banner_url,
         visibility = EXCLUDED.visibility,
         game_focus = EXCLUDED.game_focus,
         metadata = community_clans.metadata || EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [
        input.captainUserId,
        input.slug,
        input.name,
        input.tag ?? null,
        input.description ?? null,
        input.region,
        input.city ?? null,
        input.campus ?? null,
        input.avatarUrl ?? null,
        input.bannerUrl ?? null,
        input.visibility,
        JSON.stringify(input.gameFocus),
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Community clan upsert failed.");
    return row;
  },

  upsertCaptainMembership: async (
    input: { clanId: string; userId: string; metadata?: Record<string, unknown> },
    db: Queryable = dbPool
  ): Promise<CommunityClanMember> => {
    const result = await db.query<CommunityClanMember>(
      `INSERT INTO community_clan_members (
         clan_id,
         user_id,
         role,
         status,
         joined_at,
         metadata
       )
       VALUES ($1, $2, 'captain', 'active', NOW(), $3::jsonb)
       ON CONFLICT (clan_id, user_id)
       DO UPDATE SET
         role = 'captain',
         status = 'active',
         joined_at = COALESCE(community_clan_members.joined_at, NOW()),
         removed_at = NULL,
         metadata = community_clan_members.metadata || EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [input.clanId, input.userId, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Community clan captain membership upsert failed.");
    return row;
  },

  listPublicClans: async (filters: CommunityClanFilters = {}, db: Queryable = dbPool): Promise<CommunityClanListRow[]> => {
    const limit = Math.min(Math.max(filters.limit ?? 24, 1), 100);
    const result = await db.query<CommunityClanListRow>(
      `${publicClanBaseSelect()}
       AND ($1::text IS NULL OR EXISTS (
         SELECT 1
         FROM jsonb_array_elements_text(c.game_focus) AS focus(value)
         WHERE LOWER(focus.value) = LOWER($1)
       ))
       AND ($2::text IS NULL OR LOWER(COALESCE(c.city, '')) = LOWER($2))
       AND ($3::text IS NULL OR LOWER(COALESCE(c.campus, '')) = LOWER($3))
       AND ($4::text IS NULL OR LOWER(c.region) = LOWER($4))
       ORDER BY history_stats.tournament_wins DESC, history_stats.podium_finishes DESC, c.reputation_score DESC, c.created_at DESC
       LIMIT $5`,
      [filters.gameSlug ?? null, filters.city ?? null, filters.campus ?? null, filters.region ?? null, limit]
    );
    return result.rows;
  },

  findPublicClanBySlugOrId: async (slugOrId: string, db: Queryable = dbPool): Promise<CommunityClanListRow | null> => {
    const result = await db.query<CommunityClanListRow>(
      `${publicClanBaseSelect()}
       AND (c.slug = $1 OR c.id::text = $1)
       LIMIT 1`,
      [slugOrId]
    );
    return result.rows[0] ?? null;
  },

  listClanMembers: async (
    clanId: string,
    db: Queryable = dbPool
  ): Promise<Array<CommunityClanMember & { username: string | null; display_name: string | null; reputation_score: number | null; campus: string | null; city: string | null }>> => {
    const result = await db.query<CommunityClanMember & { username: string | null; display_name: string | null; reputation_score: number | null; campus: string | null; city: string | null }>(
      `SELECT
         cm.*,
         pp.username,
         pp.display_name,
         pp.reputation_score,
         pp.campus,
         pp.city
       FROM community_clan_members cm
       INNER JOIN app_users au ON au.id = cm.user_id
       LEFT JOIN player_profiles pp ON pp.user_id = cm.user_id
       WHERE cm.clan_id = $1
         AND cm.status = 'active'
         AND au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       ORDER BY CASE cm.role WHEN 'captain' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, COALESCE(pp.display_name, pp.username, cm.user_id) ASC`,
      [clanId]
    );
    return result.rows;
  },

  listClanTournamentHistory: async (clanId: string, db: Queryable = dbPool): Promise<CommunityClanTournamentHistoryRow[]> => {
    const result = await db.query<CommunityClanTournamentHistoryRow>(
      `SELECT
         t.id AS tournament_id,
         t.slug AS tournament_slug,
         t.title AS tournament_title,
         t.status AS tournament_status,
         t.format AS tournament_format,
         g.slug AS tournament_game_slug,
         g.name AS tournament_game_name,
         te.id AS entry_id,
         COALESCE(te.team_name, te.display_name) AS entry_name,
         ts.rank,
         COALESCE(ts.points, 0)::int AS points,
         COALESCE(ts.wins, 0)::int AS wins,
         COALESCE(ts.losses, 0)::int AS losses,
         COALESCE(ts.draws, 0)::int AS draws,
         t.starts_at,
         t.ends_at
       FROM tournament_entries te
       INNER JOIN tournaments t ON t.id = te.tournament_id
       INNER JOIN games g ON g.id = t.game_id
       LEFT JOIN tournament_standings ts ON ts.tournament_id = t.id AND ts.entry_id = te.id AND ts.stage_id IS NULL
       WHERE te.community_clan_id = $1
         AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated', 'disqualified')
       ORDER BY COALESCE(t.ends_at, t.updated_at) DESC, t.created_at DESC
       LIMIT 12`,
      [clanId]
    );
    return result.rows;
  }
};
