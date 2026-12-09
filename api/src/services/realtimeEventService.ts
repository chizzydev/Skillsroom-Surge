import type { AuthenticatedUser } from "../types/auth.js";
import { realtimeEventQueries } from "../db/queries/realtimeEventQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import { internalJobService } from "./internalJobService.js";

type EmitRealtimeEventInput = {
  eventType: string;
  entityType?: string | null;
  entityId?: string | null;
  matchRoomId?: string | null;
  tournamentId?: string | null;
  notificationId?: string | null;
  actorUserId?: string | null;
  payload?: Record<string, unknown>;
};

type EmitUserRealtimeEventInput = EmitRealtimeEventInput & {
  userIds: string[];
};

function uniqueUserIds(values: Array<string | null | undefined>) {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0))];
}

function realtimePayload(input: EmitRealtimeEventInput & { userIds?: string[] }) {
  return {
    eventType: input.eventType,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    matchRoomId: input.matchRoomId ?? null,
    tournamentId: input.tournamentId ?? null,
    notificationId: input.notificationId ?? null,
    actorUserId: input.actorUserId ?? null,
    payload: input.payload ?? {},
    ...(input.userIds ? { userIds: input.userIds } : {})
  };
}

export const realtimeEventService = {
  listVisibleSince: (actor: AuthenticatedUser, afterId?: string | null, limit?: number) =>
    realtimeEventQueries.listVisibleSince(actor, afterId, limit),
  latestVisibleId: (actor: AuthenticatedUser) => realtimeEventQueries.latestVisibleId(actor),

  emitForUsers: async (input: EmitUserRealtimeEventInput, db?: Queryable) => {
    const recipients = uniqueUserIds(input.userIds);
    if (!recipients.length) return [];

    await internalJobService.enqueueRealtime(
      "realtime.emit_for_users",
      realtimePayload({ ...input, userIds: recipients }),
      db
    );
    return [];
  },

  emitForOperators: async (input: EmitRealtimeEventInput, db?: Queryable) =>
    internalJobService
      .enqueueRealtime("realtime.emit_for_operators", realtimePayload(input), db)
      .then(() => []),

  emitNotificationCreated: async (
    notification: { id: string; user_id: string; notification_type: string; match_room_id: string | null; title: string; action_url: string | null; created_at: string },
    actorUserId?: string | null,
    tournamentId?: string | null,
    db?: Queryable
  ) => {
    await realtimeEventService.emitForUsers(
      {
        userIds: [notification.user_id],
        eventType: "notification.created",
        entityType: "notification",
        entityId: notification.id,
        matchRoomId: notification.match_room_id,
        tournamentId,
        notificationId: notification.id,
        actorUserId,
        payload: {
          notification_type: notification.notification_type,
          title: notification.title,
          action_url: notification.action_url,
          created_at: notification.created_at
        }
      },
      db
    );
    await internalJobService.enqueueMobilePushProcess(db);
    return [];
  },

  emitNotificationRead: async (
    notification: { id: string; user_id: string; notification_type: string; match_room_id: string | null; read_at?: string | null },
    actorUserId?: string | null,
    db?: Queryable
  ) =>
    realtimeEventService.emitForUsers(
      {
        userIds: [notification.user_id],
        eventType: "notification.read",
        entityType: "notification",
        entityId: notification.id,
        matchRoomId: notification.match_room_id,
        notificationId: notification.id,
        actorUserId,
        payload: {
          notification_type: notification.notification_type,
          read_at: notification.read_at ?? null
        }
      },
      db
    ),

  emitMatchRoomEvent: async (matchRoomId: string, input: EmitRealtimeEventInput, db?: Queryable) => {
    await internalJobService.enqueueRealtime(
      "realtime.emit_match_room",
      realtimePayload({ ...input, matchRoomId }),
      db
    );
    return [];
  },

  emitTournamentEvent: async (tournamentId: string, input: EmitRealtimeEventInput, db?: Queryable) => {
    await internalJobService.enqueueRealtime(
      "realtime.emit_tournament",
      realtimePayload({ ...input, tournamentId }),
      db
    );
    return [];
  }
};
