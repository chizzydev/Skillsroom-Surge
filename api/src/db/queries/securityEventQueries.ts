import { dbPool } from "../../config/db.js";
import type { Queryable } from "../dbTypes.js";

export type SecurityEventRow = {
  id: string;
  event: string;
  severity: "info" | "warning" | "critical";
  actor_user_id: string | null;
  actor_role: string | null;
  target_user_id: string | null;
  request_id: string | null;
  ip_address: string | null;
  user_agent: string | null;
  request_method: string | null;
  request_path: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

export const securityEventQueries = {
  create: async (
    input: {
      event: string;
      severity: "info" | "warning" | "critical";
      actorUserId?: string;
      actorRole?: string;
      targetUserId?: string;
      requestId?: string;
      ipAddress?: string;
      userAgent?: string;
      requestMethod?: string;
      requestPath?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<SecurityEventRow> => {
    const result = await db.query<SecurityEventRow>(
      `INSERT INTO security_events (
         event,
         severity,
         actor_user_id,
         actor_role,
         target_user_id,
         request_id,
         ip_address,
         user_agent,
         request_method,
         request_path,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
       RETURNING *`,
      [
        input.event,
        input.severity,
        input.actorUserId ?? null,
        input.actorRole ?? null,
        input.targetUserId ?? null,
        input.requestId ?? null,
        input.ipAddress ?? null,
        input.userAgent ?? null,
        input.requestMethod ?? null,
        input.requestPath ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Security event creation failed.");
    return row;
  },

  listByEventPrefix: async (
    input: { eventPrefix: string; limit?: number; fileName?: string },
    db: Queryable = dbPool
  ): Promise<SecurityEventRow[]> => {
    const result = await db.query<SecurityEventRow>(
      `SELECT *
       FROM security_events
       WHERE event LIKE $1
         AND ($3::text IS NULL OR metadata->>'file_name' = $3)
       ORDER BY created_at DESC
       LIMIT $2`,
      [`${input.eventPrefix}%`, input.limit ?? 50, input.fileName ?? null]
    );

    return result.rows;
  }
};
