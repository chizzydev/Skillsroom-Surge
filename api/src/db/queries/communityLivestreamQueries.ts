import { dbPool } from "../../config/db.js";
import type {
  CommunityLivestreamLink,
  CommunityLivestreamProvider,
  CommunityLivestreamStatus,
  CommunityLivestreamTargetType,
  CommunityLivestreamVisibility
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type CommunityLivestreamListItem = CommunityLivestreamLink & {
  tournament_title?: string | null;
  tournament_slug?: string | null;
  room_code?: string | null;
};

export const communityLivestreamQueries = {
  create: async (
    input: {
      targetType: CommunityLivestreamTargetType;
      tournamentId?: string;
      matchRoomId?: string;
      provider: CommunityLivestreamProvider;
      visibility: CommunityLivestreamVisibility;
      title: string;
      streamUrl: string;
      embedUrl?: string | null;
      displayOrder?: number;
      isFeatured?: boolean;
      createdByUserId: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<CommunityLivestreamLink> => {
    const result = await db.query<CommunityLivestreamLink>(
      `INSERT INTO community_livestream_links (
         target_type,
         tournament_id,
         match_room_id,
         provider,
         visibility,
         title,
         stream_url,
         embed_url,
         display_order,
         is_featured,
         created_by_user_id,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
       RETURNING *`,
      [
        input.targetType,
        input.tournamentId ?? null,
        input.matchRoomId ?? null,
        input.provider,
        input.visibility,
        input.title,
        input.streamUrl,
        input.embedUrl ?? null,
        input.displayOrder ?? 0,
        input.isFeatured ?? false,
        input.createdByUserId,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Livestream creation failed.");
    return row;
  },

  update: async (
    livestreamId: string,
    input: {
      provider: CommunityLivestreamProvider;
      visibility: CommunityLivestreamVisibility;
      title: string;
      streamUrl: string;
      embedUrl?: string | null;
      displayOrder?: number;
      isFeatured?: boolean;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<CommunityLivestreamLink> => {
    const result = await db.query<CommunityLivestreamLink>(
      `UPDATE community_livestream_links
       SET provider = $2,
           visibility = $3,
           title = $4,
           stream_url = $5,
           embed_url = $6,
           display_order = $7,
           is_featured = $8,
           metadata = $9::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        livestreamId,
        input.provider,
        input.visibility,
        input.title,
        input.streamUrl,
        input.embedUrl ?? null,
        input.displayOrder ?? 0,
        input.isFeatured ?? false,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Livestream update failed.");
    return row;
  },

  archive: async (livestreamId: string, actorUserId: string, db: Queryable): Promise<CommunityLivestreamLink> => {
    const result = await db.query<CommunityLivestreamLink>(
      `UPDATE community_livestream_links
       SET status = 'archived',
           archived_by_user_id = $2,
           archived_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [livestreamId, actorUserId]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Livestream archive failed.");
    return row;
  },

  findById: async (livestreamId: string, db: Queryable = dbPool): Promise<CommunityLivestreamListItem | null> => {
    const result = await db.query<CommunityLivestreamListItem>(
      `SELECT
         l.*,
         t.title AS tournament_title,
         t.slug AS tournament_slug,
         mr.room_code
       FROM community_livestream_links l
       LEFT JOIN tournaments t ON t.id = l.tournament_id
       LEFT JOIN match_rooms mr ON mr.id = l.match_room_id
       WHERE l.id = $1`,
      [livestreamId]
    );
    return result.rows[0] ?? null;
  },

  findByIdForUpdate: async (livestreamId: string, db: Queryable): Promise<CommunityLivestreamListItem | null> => {
    const result = await db.query<CommunityLivestreamListItem>(
      `SELECT
         l.*,
         t.title AS tournament_title,
         t.slug AS tournament_slug,
         mr.room_code
       FROM community_livestream_links l
       LEFT JOIN tournaments t ON t.id = l.tournament_id
       LEFT JOIN match_rooms mr ON mr.id = l.match_room_id
       WHERE l.id = $1
       FOR UPDATE`,
      [livestreamId]
    );
    return result.rows[0] ?? null;
  },

  listForTarget: async (
    input: {
      targetType: CommunityLivestreamTargetType;
      tournamentId?: string;
      matchRoomId?: string;
      status?: CommunityLivestreamStatus;
      visibility?: CommunityLivestreamVisibility;
    },
    db: Queryable = dbPool
  ): Promise<CommunityLivestreamListItem[]> => {
    const result = await db.query<CommunityLivestreamListItem>(
      `SELECT
         l.*,
         t.title AS tournament_title,
         t.slug AS tournament_slug,
         mr.room_code
       FROM community_livestream_links l
       LEFT JOIN tournaments t ON t.id = l.tournament_id
       LEFT JOIN match_rooms mr ON mr.id = l.match_room_id
       WHERE l.target_type = $1
         AND ($2::uuid IS NULL OR l.tournament_id = $2)
         AND ($3::uuid IS NULL OR l.match_room_id = $3)
         AND ($4::community_livestream_status IS NULL OR l.status = $4)
         AND ($5::community_livestream_visibility IS NULL OR l.visibility = $5)
       ORDER BY l.is_featured DESC, l.display_order ASC, l.created_at DESC`,
      [
        input.targetType,
        input.tournamentId ?? null,
        input.matchRoomId ?? null,
        input.status ?? null,
        input.visibility ?? null
      ]
    );
    return result.rows;
  }
};
