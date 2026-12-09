import { dbPool } from "../../config/db.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import type { Queryable } from "../dbTypes.js";

export type RealtimeEventAudience = "user" | "operator";

export type RealtimeEvent = {
  id: string;
  audience: RealtimeEventAudience;
  user_id: string | null;
  actor_user_id: string | null;
  event_type: string;
  entity_type: string | null;
  entity_id: string | null;
  match_room_id: string | null;
  tournament_id: string | null;
  notification_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
};

type AppendRealtimeEventInput = {
  audience: RealtimeEventAudience;
  userId?: string | null;
  actorUserId?: string | null;
  eventType: string;
  entityType?: string | null;
  entityId?: string | null;
  matchRoomId?: string | null;
  tournamentId?: string | null;
  notificationId?: string | null;
  payload?: Record<string, unknown>;
};

function isOperator(actor: AuthenticatedUser) {
  return ["support", "moderator", "admin", "owner"].includes(actor.role);
}

export const realtimeEventQueries = {
  appendMany: async (events: AppendRealtimeEventInput[], db: Queryable = dbPool): Promise<RealtimeEvent[]> => {
    if (!events.length) return [];

    const values: unknown[] = [];
    const rowsSql = events.map((event, index) => {
      const offset = index * 10;
      values.push(
        event.audience,
        event.userId ?? null,
        event.actorUserId ?? null,
        event.eventType,
        event.entityType ?? null,
        event.entityId ?? null,
        event.matchRoomId ?? null,
        event.tournamentId ?? null,
        event.notificationId ?? null,
        JSON.stringify(event.payload ?? {})
      );

      return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}::jsonb)`;
    });

    const result = await db.query<RealtimeEvent>(
      `INSERT INTO realtime_events (
         audience,
         user_id,
         actor_user_id,
         event_type,
         entity_type,
         entity_id,
         match_room_id,
         tournament_id,
         notification_id,
         payload
       )
       VALUES ${rowsSql.join(", ")}
       RETURNING *`,
      values
    );

    return result.rows;
  },

  listVisibleSince: async (
    actor: AuthenticatedUser,
    afterId?: string | null,
    limit = 50,
    db: Queryable = dbPool
  ): Promise<RealtimeEvent[]> => {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const result = await db.query<RealtimeEvent>(
      `SELECT *
       FROM realtime_events
       WHERE id > COALESCE($2::bigint, 0)
         AND (
           (audience = 'user' AND user_id = $1)
           OR ($3::boolean = TRUE AND audience = 'operator')
         )
       ORDER BY id ASC
       LIMIT $4`,
      [actor.id, afterId ?? null, isOperator(actor), safeLimit]
    );
    return result.rows;
  },

  latestVisibleId: async (actor: AuthenticatedUser, db: Queryable = dbPool): Promise<string | null> => {
    const result = await db.query<{ id: string }>(
      `SELECT id
       FROM realtime_events
       WHERE (
         (audience = 'user' AND user_id = $1)
         OR ($2::boolean = TRUE AND audience = 'operator')
       )
       ORDER BY id DESC
       LIMIT 1`,
      [actor.id, isOperator(actor)]
    );
    return result.rows[0]?.id ?? null;
  }
};
