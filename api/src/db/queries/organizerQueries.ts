import { dbPool } from "../../config/db.js";
import type { Queryable } from "../dbTypes.js";

export type OrganizerKind = "clan" | "host";

export type OrganizerBrand = {
  id: string;
  slug: string;
  kind: OrganizerKind;
  name: string;
  tag: string | null;
  description: string | null;
  region: string | null;
  city: string | null;
  campus: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  reputation_score: number;
  game_focus: string[];
  captain_user_id: string | null;
  captain_username: string | null;
  captain_display_name: string | null;
  created_at: string;
};

export type OrganizerEvent = {
  tournament_id: string;
  tournament_slug: string;
  title: string;
  status: string;
  format: string;
  game_slug: string;
  game_name: string;
  currency: string;
  entry_fee_amount_minor: number;
  prize_pool_minor: number;
  registered_entry_count: number;
  starts_at: string | null;
  ends_at: string | null;
  role_label: string;
};

export type OrganizerMember = {
  user_id: string;
  role: string;
  username: string | null;
  display_name: string | null;
  reputation_score: number | null;
  city: string | null;
  campus: string | null;
  joined_at: string | null;
};

export type OrganizerRecord = {
  events_hosted: number;
  completed_events: number;
  tournament_wins: number;
  podium_finishes: number;
  match_wins: number;
  match_losses: number;
  match_draws: number;
};

export type OrganizerLivestream = {
  id: string;
  tournament_id: string | null;
  tournament_title: string | null;
  tournament_slug: string | null;
  provider: string;
  title: string;
  stream_url: string;
  embed_url: string | null;
  is_featured: boolean;
  created_at: string;
};

export type OrganizerAnnouncement = {
  id: string;
  tournament_id: string | null;
  tournament_title: string | null;
  tournament_slug: string | null;
  category: string;
  priority: string;
  title: string;
  summary: string;
  published_at: string | null;
};

export type OrganizerHighlight = {
  tournament_id: string;
  tournament_slug: string;
  title: string;
  game_name: string;
  champion_entry_name: string | null;
  completed_match_count: number;
  projected_prize_minor: number;
  ends_at: string | null;
};

export const organizerQueries = {
  findClanBrand: async (slugOrId: string, db: Queryable = dbPool): Promise<OrganizerBrand | null> => {
    const result = await db.query<OrganizerBrand>(
      `SELECT
         c.id,
         c.slug,
         'clan'::text AS kind,
         c.name,
         c.tag,
         c.description,
         c.region,
         c.city,
         c.campus,
         c.avatar_url,
         c.banner_url,
         c.reputation_score,
         c.game_focus,
         c.captain_user_id,
         pp.username AS captain_username,
         pp.display_name AS captain_display_name,
         c.created_at
       FROM community_clans c
       INNER JOIN app_users au ON au.id = c.captain_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = c.captain_user_id
       WHERE (c.slug = $1 OR c.id::text = $1)
         AND c.visibility = 'public'
         AND c.moderation_status NOT IN ('restricted', 'suspended', 'banned')
         AND au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LIMIT 1`,
      [slugOrId]
    );

    return result.rows[0] ?? null;
  },

  findHostBrand: async (slugOrId: string, db: Queryable = dbPool): Promise<OrganizerBrand | null> => {
    const result = await db.query<OrganizerBrand>(
      `SELECT
         pp.user_id AS id,
         COALESCE(pp.username, pp.user_id) AS slug,
         'host'::text AS kind,
         COALESCE(pp.display_name, pp.username, 'Skillsroom host') AS name,
         NULL::text AS tag,
         pp.bio AS description,
         pp.region,
         pp.city,
         pp.campus,
         pp.avatar_url,
         NULL::text AS banner_url,
         pp.reputation_score,
         COALESCE(game_focus.games, '[]'::jsonb) AS game_focus,
         pp.user_id AS captain_user_id,
         pp.username AS captain_username,
         pp.display_name AS captain_display_name,
         pp.created_at
       FROM player_profiles pp
       INNER JOIN app_users au ON au.id = pp.user_id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(game_names.name ORDER BY game_names.name) AS games
         FROM (
           SELECT DISTINCT g.name
           FROM tournaments t
           INNER JOIN games g ON g.id = t.game_id
           LEFT JOIN tournament_hosts th ON th.tournament_id = t.id AND th.user_id = pp.user_id AND th.status = 'active'
           WHERE (t.created_by_user_id = pp.user_id OR th.id IS NOT NULL)
             AND t.status IN ('published', 'registration_open', 'registration_locked', 'seeding', 'in_progress', 'awaiting_results', 'under_review', 'disputed', 'settlement_pending', 'completed')
         ) game_names
       ) game_focus ON TRUE
       WHERE (pp.username = $1 OR pp.user_id = $1)
         AND pp.visibility = 'public'
         AND pp.profile_completed_at IS NOT NULL
         AND au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
         AND EXISTS (
           SELECT 1
           FROM tournaments t
           LEFT JOIN tournament_hosts th ON th.tournament_id = t.id AND th.user_id = pp.user_id AND th.status = 'active'
           WHERE (t.created_by_user_id = pp.user_id OR th.id IS NOT NULL)
             AND t.status IN ('published', 'registration_open', 'registration_locked', 'seeding', 'in_progress', 'awaiting_results', 'under_review', 'disputed', 'settlement_pending', 'completed')
         )
       LIMIT 1`,
      [slugOrId]
    );

    return result.rows[0] ?? null;
  },

  recordForOrganizer: async (brand: OrganizerBrand, db: Queryable = dbPool): Promise<OrganizerRecord> => {
    const result = await db.query<OrganizerRecord>(
      brand.kind === "clan"
        ? `SELECT
             COUNT(DISTINCT t.id)::int AS events_hosted,
             COUNT(DISTINCT CASE WHEN t.status = 'completed' THEN t.id END)::int AS completed_events,
             COUNT(DISTINCT CASE WHEN t.status = 'completed' AND ts.rank = 1 THEN t.id END)::int AS tournament_wins,
             COUNT(DISTINCT CASE WHEN t.status = 'completed' AND ts.rank BETWEEN 1 AND 3 THEN t.id END)::int AS podium_finishes,
             COUNT(*) FILTER (WHERE tms.result IN ('won', 'forfeit', 'no_show'))::int AS match_wins,
             COUNT(*) FILTER (WHERE tms.result IN ('lost', 'disqualified'))::int AS match_losses,
             COUNT(*) FILTER (WHERE tms.result = 'draw')::int AS match_draws
           FROM tournament_entries te
           INNER JOIN tournaments t ON t.id = te.tournament_id
           LEFT JOIN tournament_standings ts ON ts.tournament_id = te.tournament_id AND ts.entry_id = te.id AND ts.stage_id IS NULL
           LEFT JOIN tournament_match_sides tms ON tms.entry_id = te.id
           WHERE te.community_clan_id = $1
             AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated', 'disqualified')`
        : `SELECT
             COUNT(DISTINCT t.id)::int AS events_hosted,
             COUNT(DISTINCT CASE WHEN t.status = 'completed' THEN t.id END)::int AS completed_events,
             0::int AS tournament_wins,
             0::int AS podium_finishes,
             0::int AS match_wins,
             0::int AS match_losses,
             0::int AS match_draws
           FROM tournaments t
           LEFT JOIN tournament_hosts th ON th.tournament_id = t.id AND th.user_id = $1 AND th.status = 'active'
           WHERE (t.created_by_user_id = $1 OR th.id IS NOT NULL)
             AND t.status IN ('published', 'registration_open', 'registration_locked', 'seeding', 'in_progress', 'awaiting_results', 'under_review', 'disputed', 'settlement_pending', 'completed')`,
      [brand.id]
    );

    return result.rows[0] ?? {
      events_hosted: 0,
      completed_events: 0,
      tournament_wins: 0,
      podium_finishes: 0,
      match_wins: 0,
      match_losses: 0,
      match_draws: 0
    };
  },

  eventsForOrganizer: async (brand: OrganizerBrand, db: Queryable = dbPool): Promise<OrganizerEvent[]> => {
    const result = await db.query<OrganizerEvent>(
      brand.kind === "clan"
        ? `SELECT DISTINCT ON (t.id)
             t.id AS tournament_id,
             t.slug AS tournament_slug,
             t.title,
             t.status,
             t.format,
             g.slug AS game_slug,
             g.name AS game_name,
             t.currency,
             t.entry_fee_amount_minor,
             (t.sponsored_prize_pool_minor + t.guaranteed_prize_pool_minor + COALESCE(contributions.approved_minor, 0))::int AS prize_pool_minor,
             COALESCE(entries.registered_entry_count, 0)::int AS registered_entry_count,
             t.starts_at,
             t.ends_at,
             'Clan event'::text AS role_label
           FROM tournament_entries te
           INNER JOIN tournaments t ON t.id = te.tournament_id
           INNER JOIN games g ON g.id = t.game_id
           LEFT JOIN LATERAL (
             SELECT COALESCE(SUM(amount_minor) FILTER (WHERE status = 'approved'), 0)::int AS approved_minor
             FROM tournament_prize_contributions
             WHERE tournament_id = t.id
           ) contributions ON TRUE
           LEFT JOIN LATERAL (
             SELECT COUNT(*) FILTER (WHERE status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated'))::int AS registered_entry_count
             FROM tournament_entries
             WHERE tournament_id = t.id
           ) entries ON TRUE
           WHERE te.community_clan_id = $1
             AND t.status IN ('published', 'registration_open', 'registration_locked', 'seeding', 'in_progress', 'awaiting_results', 'under_review', 'disputed', 'settlement_pending', 'completed')
           ORDER BY t.id, COALESCE(t.starts_at, t.created_at) DESC
           LIMIT 12`
        : `SELECT DISTINCT ON (t.id)
             t.id AS tournament_id,
             t.slug AS tournament_slug,
             t.title,
             t.status,
             t.format,
             g.slug AS game_slug,
             g.name AS game_name,
             t.currency,
             t.entry_fee_amount_minor,
             (t.sponsored_prize_pool_minor + t.guaranteed_prize_pool_minor + COALESCE(contributions.approved_minor, 0))::int AS prize_pool_minor,
             COALESCE(entries.registered_entry_count, 0)::int AS registered_entry_count,
             t.starts_at,
             t.ends_at,
             CASE WHEN t.created_by_user_id = $1 THEN 'Creator' ELSE COALESCE(th.role::text, 'Host') END AS role_label
           FROM tournaments t
           INNER JOIN games g ON g.id = t.game_id
           LEFT JOIN tournament_hosts th ON th.tournament_id = t.id AND th.user_id = $1 AND th.status = 'active'
           LEFT JOIN LATERAL (
             SELECT COALESCE(SUM(amount_minor) FILTER (WHERE status = 'approved'), 0)::int AS approved_minor
             FROM tournament_prize_contributions
             WHERE tournament_id = t.id
           ) contributions ON TRUE
           LEFT JOIN LATERAL (
             SELECT COUNT(*) FILTER (WHERE status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated'))::int AS registered_entry_count
             FROM tournament_entries
             WHERE tournament_id = t.id
           ) entries ON TRUE
           WHERE (t.created_by_user_id = $1 OR th.id IS NOT NULL)
             AND t.status IN ('published', 'registration_open', 'registration_locked', 'seeding', 'in_progress', 'awaiting_results', 'under_review', 'disputed', 'settlement_pending', 'completed')
           ORDER BY t.id, COALESCE(t.starts_at, t.created_at) DESC
           LIMIT 12`,
      [brand.id]
    );

    return result.rows;
  },

  membersForOrganizer: async (brand: OrganizerBrand, db: Queryable = dbPool): Promise<OrganizerMember[]> => {
    const result = await db.query<OrganizerMember>(
      brand.kind === "clan"
        ? `SELECT
             cm.user_id,
             cm.role::text AS role,
             pp.username,
             pp.display_name,
             pp.reputation_score,
             pp.city,
             pp.campus,
             cm.joined_at
           FROM community_clan_members cm
           INNER JOIN app_users au ON au.id = cm.user_id
           LEFT JOIN player_profiles pp ON pp.user_id = cm.user_id
           WHERE cm.clan_id = $1
             AND cm.status = 'active'
             AND au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           ORDER BY CASE cm.role WHEN 'captain' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, COALESCE(pp.display_name, pp.username, cm.user_id) ASC
           LIMIT 24`
        : `SELECT DISTINCT ON (host_members.user_id)
             host_members.user_id,
             host_members.role,
             host_members.username,
             host_members.display_name,
             host_members.reputation_score,
             host_members.city,
             host_members.campus,
             host_members.joined_at
           FROM (
             SELECT
               creator_pp.user_id,
               'creator'::text AS role,
               creator_pp.username,
               creator_pp.display_name,
               creator_pp.reputation_score,
               creator_pp.city,
               creator_pp.campus,
               MIN(t.created_at) AS joined_at,
               0 AS role_rank
             FROM tournaments t
             INNER JOIN app_users creator_au ON creator_au.id = t.created_by_user_id
             LEFT JOIN player_profiles creator_pp ON creator_pp.user_id = t.created_by_user_id
             WHERE t.created_by_user_id = $1
               AND t.status IN ('published', 'registration_open', 'registration_locked', 'seeding', 'in_progress', 'awaiting_results', 'under_review', 'disputed', 'settlement_pending', 'completed')
               AND creator_au.status = 'active'
               AND COALESCE(creator_au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
               AND creator_pp.visibility = 'public'
             GROUP BY creator_pp.user_id, creator_pp.username, creator_pp.display_name, creator_pp.reputation_score, creator_pp.city, creator_pp.campus
             UNION ALL
             SELECT
               pp.user_id,
               th.role::text AS role,
               pp.username,
               pp.display_name,
               pp.reputation_score,
               pp.city,
               pp.campus,
               th.created_at AS joined_at,
               CASE th.role WHEN 'creator' THEN 1 WHEN 'co_host' THEN 2 WHEN 'sponsor' THEN 3 ELSE 4 END AS role_rank
             FROM tournament_hosts th
             INNER JOIN tournaments t ON t.id = th.tournament_id
             INNER JOIN app_users au ON au.id = th.user_id
             LEFT JOIN player_profiles pp ON pp.user_id = th.user_id
             WHERE (t.created_by_user_id = $1 OR EXISTS (
               SELECT 1 FROM tournament_hosts anchor WHERE anchor.tournament_id = t.id AND anchor.user_id = $1 AND anchor.status = 'active'
             ))
               AND th.status = 'active'
               AND au.status = 'active'
               AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
               AND pp.visibility = 'public'
           ) host_members
           WHERE host_members.user_id IS NOT NULL
           ORDER BY host_members.user_id, host_members.role_rank ASC, host_members.joined_at DESC
           LIMIT 24`,
      [brand.id]
    );

    return result.rows;
  },

  livestreamsForTournaments: async (tournamentIds: string[], db: Queryable = dbPool): Promise<OrganizerLivestream[]> => {
    if (!tournamentIds.length) return [];
    const result = await db.query<OrganizerLivestream>(
      `SELECT
         l.id,
         l.tournament_id,
         t.title AS tournament_title,
         t.slug AS tournament_slug,
         l.provider,
         l.title,
         l.stream_url,
         l.embed_url,
         l.is_featured,
         l.created_at
       FROM community_livestream_links l
       INNER JOIN tournaments t ON t.id = l.tournament_id
       WHERE l.target_type = 'tournament'
         AND l.tournament_id = ANY($1::uuid[])
         AND l.status = 'active'
         AND l.visibility = 'public'
       ORDER BY l.is_featured DESC, l.display_order ASC, l.created_at DESC
       LIMIT 8`,
      [tournamentIds]
    );
    return result.rows;
  },

  announcementsForTournaments: async (tournamentIds: string[], db: Queryable = dbPool): Promise<OrganizerAnnouncement[]> => {
    if (!tournamentIds.length) return [];
    const result = await db.query<OrganizerAnnouncement>(
      `SELECT
         ca.id,
         ca.tournament_id,
         t.title AS tournament_title,
         t.slug AS tournament_slug,
         ca.category,
         ca.priority,
         ca.title,
         ca.summary,
         ca.published_at
       FROM community_announcements ca
       INNER JOIN tournaments t ON t.id = ca.tournament_id
       WHERE ca.scope = 'tournament'
         AND ca.tournament_id = ANY($1::uuid[])
         AND ca.status = 'published'
       ORDER BY ca.published_at DESC NULLS LAST, ca.created_at DESC
       LIMIT 8`,
      [tournamentIds]
    );
    return result.rows;
  },

  highlightsForTournaments: async (tournamentIds: string[], db: Queryable = dbPool): Promise<OrganizerHighlight[]> => {
    if (!tournamentIds.length) return [];
    const result = await db.query<OrganizerHighlight>(
      `SELECT
         t.id AS tournament_id,
         t.slug AS tournament_slug,
         t.title,
         g.name AS game_name,
         champion.entry_name AS champion_entry_name,
         COALESCE(matches.completed_match_count, 0)::int AS completed_match_count,
         (t.sponsored_prize_pool_minor + t.guaranteed_prize_pool_minor + COALESCE(contributions.approved_minor, 0))::int AS projected_prize_minor,
         t.ends_at
       FROM tournaments t
       INNER JOIN games g ON g.id = t.game_id
       LEFT JOIN LATERAL (
         SELECT COALESCE(SUM(amount_minor) FILTER (WHERE status = 'approved'), 0)::int AS approved_minor
         FROM tournament_prize_contributions
         WHERE tournament_id = t.id
       ) contributions ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS completed_match_count
         FROM tournament_matches
         WHERE tournament_id = t.id
           AND status = 'completed'
       ) matches ON TRUE
       LEFT JOIN LATERAL (
         SELECT COALESCE(te.team_name, te.display_name) AS entry_name
         FROM tournament_standings ts
         INNER JOIN tournament_entries te ON te.id = ts.entry_id
         WHERE ts.tournament_id = t.id
           AND ts.rank = 1
         ORDER BY (ts.stage_id IS NULL) DESC, ts.updated_at DESC
         LIMIT 1
       ) champion ON TRUE
       WHERE t.id = ANY($1::uuid[])
         AND t.status IN ('settlement_pending', 'completed')
       ORDER BY COALESCE(t.ends_at, t.updated_at) DESC
       LIMIT 6`,
      [tournamentIds]
    );
    return result.rows;
  }
};
