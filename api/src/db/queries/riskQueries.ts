import { dbPool } from "../../config/db.js";
import type {
  ModerationAction,
  ModerationActionType,
  ModerationStatus,
  RoomModerationHold,
  UserRiskFlag
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export const riskQueries = {
  createRiskFlag: async (
    input: {
      userId: string;
      flagType: string;
      severity: "low" | "medium" | "high" | "critical";
      summary: string;
      createdByUserId: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<UserRiskFlag> => {
    const result = await db.query<UserRiskFlag>(
      `INSERT INTO user_risk_flags (
         user_id,
         flag_type,
         severity,
         summary,
         created_by_user_id,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [
        input.userId,
        input.flagType,
        input.severity,
        input.summary,
        input.createdByUserId,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Risk flag creation failed.");
    return row;
  },

  listRiskFlags: async (status?: UserRiskFlag["status"], db: Queryable = dbPool): Promise<UserRiskFlag[]> => {
    const result = await db.query<UserRiskFlag>(
      `SELECT * FROM user_risk_flags
       WHERE ($1::risk_flag_status IS NULL OR status = $1)
       ORDER BY
         CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
         created_at DESC
       LIMIT 50`,
      [status ?? null]
    );
    return result.rows;
  },

  updateRiskFlagStatus: async (
    flagId: string,
    status: UserRiskFlag["status"],
    actorUserId: string,
    db: Queryable = dbPool
  ): Promise<UserRiskFlag> => {
    const result = await db.query<UserRiskFlag>(
      `UPDATE user_risk_flags
       SET status = $2,
           resolved_by_user_id = CASE WHEN $2 IN ('resolved', 'dismissed') THEN $3 ELSE resolved_by_user_id END,
           resolved_at = CASE WHEN $2 IN ('resolved', 'dismissed') THEN NOW() ELSE resolved_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [flagId, status, actorUserId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Risk flag status update failed.");
    return row;
  },

  createModerationAction: async (
    input: {
      targetUserId?: string;
      matchRoomId?: string;
      riskFlagId?: string;
      actionType: ModerationActionType;
      severity: "low" | "medium" | "high" | "critical";
      summary: string;
      expiresAt?: Date;
      createdByUserId: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<ModerationAction> => {
    const result = await db.query<ModerationAction>(
      `INSERT INTO moderation_actions (
         target_user_id,
         match_room_id,
         risk_flag_id,
         action_type,
         severity,
         summary,
         expires_at,
         created_by_user_id,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       RETURNING *`,
      [
        input.targetUserId ?? null,
        input.matchRoomId ?? null,
        input.riskFlagId ?? null,
        input.actionType,
        input.severity,
        input.summary,
        input.expiresAt ?? null,
        input.createdByUserId,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Moderation action creation failed.");
    return row;
  },

  listModerationActions: async (db: Queryable = dbPool): Promise<ModerationAction[]> => {
    const result = await db.query<ModerationAction>(
      `SELECT * FROM moderation_actions
       ORDER BY created_at DESC
       LIMIT 50`
    );
    return result.rows;
  },

  updateUserModerationStatus: async (
    userId: string,
    status: ModerationStatus,
    db: Queryable = dbPool
  ) => {
    await db.query(
      `UPDATE app_users
       SET moderation_status = $2,
           updated_at = NOW()
       WHERE id = $1`,
      [userId, status]
    );
  },

  createRoomHold: async (
    input: {
      matchRoomId: string;
      reason: string;
      severity: "low" | "medium" | "high" | "critical";
      createdByUserId: string;
    },
    db: Queryable = dbPool
  ): Promise<RoomModerationHold> => {
    const result = await db.query<RoomModerationHold>(
      `INSERT INTO room_moderation_holds (
         match_room_id,
         reason,
         severity,
         created_by_user_id
       )
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [input.matchRoomId, input.reason, input.severity, input.createdByUserId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Room hold creation failed.");
    return row;
  },

  releaseRoomHold: async (
    holdId: string,
    actorUserId: string,
    releaseNote?: string,
    db: Queryable = dbPool
  ): Promise<RoomModerationHold> => {
    const result = await db.query<RoomModerationHold>(
      `UPDATE room_moderation_holds
       SET status = 'released',
           released_by_user_id = $2,
           released_at = NOW(),
           release_note = $3,
           updated_at = NOW()
       WHERE id = $1 AND status = 'active'
       RETURNING *`,
      [holdId, actorUserId, releaseNote ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Room hold release failed.");
    return row;
  },

  listRoomHolds: async (status: RoomModerationHold["status"] = "active", db: Queryable = dbPool): Promise<RoomModerationHold[]> => {
    const result = await db.query<RoomModerationHold>(
      `SELECT * FROM room_moderation_holds
       WHERE status = $1
       ORDER BY
         CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
         created_at DESC
       LIMIT 50`,
      [status]
    );
    return result.rows;
  },

  dashboard: async (db: Queryable = dbPool) => {
    const [flags, holds, actions, users] = await Promise.all([
      db.query<{ status: string; severity: string; count: string }>(
        `SELECT status, severity, COUNT(*) AS count
         FROM user_risk_flags
         GROUP BY status, severity`
      ),
      db.query<{ status: string; count: string }>(
        `SELECT status, COUNT(*) AS count
         FROM room_moderation_holds
         GROUP BY status`
      ),
      db.query<{ action_type: string; count: string }>(
        `SELECT action_type, COUNT(*) AS count
         FROM moderation_actions
         GROUP BY action_type`
      ),
      db.query<{ moderation_status: string; count: string }>(
        `SELECT moderation_status, COUNT(*) AS count
         FROM app_users
         GROUP BY moderation_status`
      )
    ]);

    return {
      risk_flags: flags.rows,
      room_holds: holds.rows,
      moderation_actions: actions.rows,
      users: users.rows
    };
  }
};
