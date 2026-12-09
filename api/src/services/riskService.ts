import { dbPool } from "../config/db.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { riskQueries } from "../db/queries/riskQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type { ModerationActionType, ModerationStatus, RoomHoldStatus, UserRiskFlag } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";

type CreateRiskFlagInput = {
  actor: AuthenticatedUser;
  userId: string;
  flagType: string;
  severity: "low" | "medium" | "high" | "critical";
  summary: string;
};

type CreateModerationActionInput = {
  actor: AuthenticatedUser;
  targetUserId?: string;
  matchRoomId?: string;
  riskFlagId?: string;
  actionType: ModerationActionType;
  severity: "low" | "medium" | "high" | "critical";
  summary: string;
  expiresAt?: Date;
};

type CreateRoomHoldInput = {
  actor: AuthenticatedUser;
  matchRoomId: string;
  reason: string;
  severity: "low" | "medium" | "high" | "critical";
};

function moderationStatusForAction(actionType: ModerationActionType): ModerationStatus | null {
  if (actionType === "warn") return "watchlisted";
  if (actionType === "restrict") return "restricted";
  if (actionType === "suspend") return "suspended";
  if (actionType === "ban") return "banned";
  return null;
}

export const riskService = {
  createRiskFlag: async (input: CreateRiskFlagInput) => {
    await appUserQueries.upsert({
      id: input.actor.id,
      email: input.actor.email,
      role: input.actor.role,
      status: input.actor.status
    });

    const target = await appUserQueries.findById(input.userId);
    if (!target) throw new AppError("Target user was not found.", 404, "TARGET_USER_NOT_FOUND");

    const flag = await riskQueries.createRiskFlag({
      userId: input.userId,
      flagType: input.flagType,
      severity: input.severity,
      summary: input.summary,
      createdByUserId: input.actor.id
    });
    await realtimeEventService.emitForOperators({
      eventType: "admin.queue.risk.changed",
      entityType: "risk_flag",
      entityId: flag.id,
      actorUserId: input.actor.id,
      payload: { severity: flag.severity, status: flag.status, user_id: flag.user_id }
    });

    await securityEventService.record({
      event: "risk_flag.created",
      actor: input.actor,
      message: "Risk flag created.",
      metadata: { user_id: input.userId, risk_flag_id: flag.id, severity: input.severity }
    });

    return flag;
  },

  updateRiskFlagStatus: async (flagId: string, status: UserRiskFlag["status"], actor: AuthenticatedUser) => {
    const flag = await riskQueries.updateRiskFlagStatus(flagId, status, actor.id);
    await securityEventService.record({
      event: "risk_flag.status_updated",
      actor,
      message: "Risk flag status updated.",
      metadata: { risk_flag_id: flag.id, status }
    });
    return flag;
  },

  createModerationAction: async (input: CreateModerationActionInput) => {
    if (!input.targetUserId && !input.matchRoomId) {
      throw new AppError("A moderation action requires a target user or room.", 400, "MODERATION_TARGET_REQUIRED");
    }

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      if (input.targetUserId) {
        const target = await appUserQueries.findById(input.targetUserId, client);
        if (!target) throw new AppError("Target user was not found.", 404, "TARGET_USER_NOT_FOUND");
      }
      if (input.matchRoomId) {
        const room = await matchRoomQueries.findById(input.matchRoomId, client);
        if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      }

      const action = await riskQueries.createModerationAction(
        {
          targetUserId: input.targetUserId,
          matchRoomId: input.matchRoomId,
          riskFlagId: input.riskFlagId,
          actionType: input.actionType,
          severity: input.severity,
          summary: input.summary,
          expiresAt: input.expiresAt,
          createdByUserId: input.actor.id
        },
        client
      );

      const moderationStatus = input.targetUserId ? moderationStatusForAction(input.actionType) : null;
      if (input.targetUserId && moderationStatus) {
        await riskQueries.updateUserModerationStatus(input.targetUserId, moderationStatus, client);
      }
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.risk.changed",
          entityType: "moderation_action",
          entityId: action.id,
          matchRoomId: input.matchRoomId ?? null,
          actorUserId: input.actor.id,
          payload: { action_type: action.action_type, severity: action.severity }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "moderation_action.created",
        actor: input.actor,
        message: "Moderation action created.",
        metadata: { moderation_action_id: action.id, action_type: action.action_type }
      });

      return action;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  createRoomHold: async (input: CreateRoomHoldInput) => {
    const room = await matchRoomQueries.findById(input.matchRoomId);
    if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");

    const hold = await riskQueries.createRoomHold({
      matchRoomId: input.matchRoomId,
      reason: input.reason,
      severity: input.severity,
      createdByUserId: input.actor.id
    });
    await riskQueries.createModerationAction({
      matchRoomId: input.matchRoomId,
      actionType: "room_hold",
      severity: input.severity,
      summary: input.reason,
      createdByUserId: input.actor.id
    });
    await realtimeEventService.emitMatchRoomEvent(input.matchRoomId, {
      eventType: "match.hold.created",
      entityType: "room_hold",
      entityId: hold.id,
      actorUserId: input.actor.id,
      payload: { severity: hold.severity, status: hold.status, reason: hold.reason }
    });
    await realtimeEventService.emitForOperators({
      eventType: "admin.queue.risk.changed",
      entityType: "room_hold",
      entityId: hold.id,
      matchRoomId: input.matchRoomId,
      actorUserId: input.actor.id,
      payload: { severity: hold.severity, status: hold.status }
    });

    await securityEventService.record({
      event: "room_hold.created",
      actor: input.actor,
      message: "Room moderation hold created.",
      metadata: { match_room_id: input.matchRoomId, hold_id: hold.id }
    });

    return hold;
  },

  releaseRoomHold: async (holdId: string, actor: AuthenticatedUser, releaseNote?: string) => {
    const hold = await riskQueries.releaseRoomHold(holdId, actor.id, releaseNote);
    await riskQueries.createModerationAction({
      matchRoomId: hold.match_room_id,
      actionType: "release_hold",
      severity: hold.severity,
      summary: releaseNote || "Room hold released.",
      createdByUserId: actor.id
    });
    await realtimeEventService.emitMatchRoomEvent(hold.match_room_id, {
      eventType: "match.hold.released",
      entityType: "room_hold",
      entityId: hold.id,
      actorUserId: actor.id,
      payload: { status: hold.status, released_at: hold.released_at }
    });
    await realtimeEventService.emitForOperators({
      eventType: "admin.queue.risk.changed",
      entityType: "room_hold",
      entityId: hold.id,
      matchRoomId: hold.match_room_id,
      actorUserId: actor.id,
      payload: { status: hold.status, released_at: hold.released_at }
    });

    await securityEventService.record({
      event: "room_hold.released",
      actor,
      message: "Room moderation hold released.",
      metadata: { hold_id: hold.id, match_room_id: hold.match_room_id }
    });

    return hold;
  },

  listRiskFlags: async (status?: UserRiskFlag["status"]) => riskQueries.listRiskFlags(status),
  listModerationActions: async () => riskQueries.listModerationActions(),
  listRoomHolds: async (status?: RoomHoldStatus) => riskQueries.listRoomHolds(status),
  dashboard: async () => riskQueries.dashboard()
};
