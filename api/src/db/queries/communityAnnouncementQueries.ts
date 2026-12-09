import { dbPool } from "../../config/db.js";
import type {
  CommunityAnnouncement,
  CommunityAnnouncementCategory,
  CommunityAnnouncementPriority,
  CommunityAnnouncementScope,
  CommunityAnnouncementStatus
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type CommunityAnnouncementListItem = CommunityAnnouncement & {
  tournament_slug?: string | null;
  tournament_title?: string | null;
  game_slug?: string | null;
  game_name?: string | null;
  author_username?: string | null;
  author_display_name?: string | null;
};

export type CommunityAnnouncementFilters = {
  scope?: CommunityAnnouncementScope;
  tournamentId?: string;
  category?: CommunityAnnouncementCategory;
  priority?: CommunityAnnouncementPriority;
  status?: CommunityAnnouncementStatus;
  limit?: number;
};

function announcementSelect(includeStatusFilter = true) {
  return `SELECT
      ca.*,
      t.slug AS tournament_slug,
      t.title AS tournament_title,
      g.slug AS game_slug,
      g.name AS game_name,
      pp.username AS author_username,
      pp.display_name AS author_display_name
    FROM community_announcements ca
    LEFT JOIN tournaments t ON t.id = ca.tournament_id
    LEFT JOIN games g ON g.id = COALESCE(ca.game_id, t.game_id)
    LEFT JOIN player_profiles pp ON pp.user_id = ca.author_user_id
    WHERE 1 = 1
      ${includeStatusFilter ? "AND ($1::community_announcement_status IS NULL OR ca.status = $1)" : ""}`;
}

export const communityAnnouncementQueries = {
  create: async (
    input: {
      scope: CommunityAnnouncementScope;
      category: CommunityAnnouncementCategory;
      status: CommunityAnnouncementStatus;
      priority: CommunityAnnouncementPriority;
      tournamentId?: string;
      gameId?: string;
      authorUserId: string;
      title: string;
      summary: string;
      body: string;
      ctaLabel?: string;
      ctaUrl?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<CommunityAnnouncement> => {
    const result = await db.query<CommunityAnnouncement>(
      `INSERT INTO community_announcements (
         scope,
         category,
         status,
         priority,
         tournament_id,
         game_id,
         author_user_id,
         title,
         summary,
         body,
         cta_label,
         cta_url,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
       RETURNING *`,
      [
        input.scope,
        input.category,
        input.status,
        input.priority,
        input.tournamentId ?? null,
        input.gameId ?? null,
        input.authorUserId,
        input.title,
        input.summary,
        input.body,
        input.ctaLabel ?? null,
        input.ctaUrl ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Community announcement creation failed.");
    return row;
  },

  update: async (
    announcementId: string,
    input: {
      category: CommunityAnnouncementCategory;
      priority: CommunityAnnouncementPriority;
      title: string;
      summary: string;
      body: string;
      ctaLabel?: string;
      ctaUrl?: string;
      gameId?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<CommunityAnnouncement> => {
    const result = await db.query<CommunityAnnouncement>(
      `UPDATE community_announcements
       SET category = $2,
           priority = $3,
           title = $4,
           summary = $5,
           body = $6,
           cta_label = $7,
           cta_url = $8,
           game_id = $9,
           metadata = $10::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        announcementId,
        input.category,
        input.priority,
        input.title,
        input.summary,
        input.body,
        input.ctaLabel ?? null,
        input.ctaUrl ?? null,
        input.gameId ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Community announcement update failed.");
    return row;
  },

  findById: async (announcementId: string, db: Queryable = dbPool): Promise<CommunityAnnouncementListItem | null> => {
    const result = await db.query<CommunityAnnouncementListItem>(
      `${announcementSelect(false)} AND ca.id = $1`,
      [announcementId]
    );
    return result.rows[0] ?? null;
  },

  findByIdForUpdate: async (announcementId: string, db: Queryable): Promise<CommunityAnnouncementListItem | null> => {
    const result = await db.query<CommunityAnnouncementListItem>(
      `${announcementSelect(false)} AND ca.id = $1 FOR UPDATE`,
      [announcementId]
    );
    return result.rows[0] ?? null;
  },

  list: async (filters: CommunityAnnouncementFilters = {}, db: Queryable = dbPool): Promise<CommunityAnnouncementListItem[]> => {
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 100);
    const result = await db.query<CommunityAnnouncementListItem>(
      `${announcementSelect(true)}
       AND ($2::community_announcement_scope IS NULL OR ca.scope = $2)
       AND ($3::uuid IS NULL OR ca.tournament_id = $3)
       AND ($4::community_announcement_category IS NULL OR ca.category = $4)
       AND ($5::community_announcement_priority IS NULL OR ca.priority = $5)
       ORDER BY
         CASE ca.priority
           WHEN 'critical' THEN 0
           WHEN 'high' THEN 1
           WHEN 'normal' THEN 2
           ELSE 3
         END,
         COALESCE(ca.published_at, ca.created_at) DESC
       LIMIT $6`,
      [
        filters.status ?? null,
        filters.scope ?? null,
        filters.tournamentId ?? null,
        filters.category ?? null,
        filters.priority ?? null,
        limit
      ]
    );
    return result.rows;
  },

  publish: async (announcementId: string, actorUserId: string, db: Queryable): Promise<CommunityAnnouncement> => {
    const result = await db.query<CommunityAnnouncement>(
      `UPDATE community_announcements
       SET status = 'published',
           published_by_user_id = $2,
           archived_by_user_id = NULL,
           published_at = COALESCE(published_at, NOW()),
           archived_at = NULL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [announcementId, actorUserId]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Community announcement publish failed.");
    return row;
  },

  archive: async (announcementId: string, actorUserId: string, db: Queryable): Promise<CommunityAnnouncement> => {
    const result = await db.query<CommunityAnnouncement>(
      `UPDATE community_announcements
       SET status = 'archived',
           archived_by_user_id = $2,
           archived_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [announcementId, actorUserId]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Community announcement archive failed.");
    return row;
  }
};
