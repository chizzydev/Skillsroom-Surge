import { randomUUID } from "node:crypto";
import { communityQueries } from "../db/queries/communityQueries.js";
import { engagementQueries, type LadderPeriod, type LadderWindow } from "../db/queries/engagementQueries.js";
import { internalJobQueries, type InternalJob } from "../db/queries/internalJobQueries.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { realtimeEventQueries, type RealtimeEventAudience } from "../db/queries/realtimeEventQueries.js";
import { tournamentQueries } from "../db/queries/tournamentQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import type { ActivityFeedVisibility, JsonRecord } from "../types/domain.js";
import { logger } from "../utils/logger.js";
import { deliverNotificationEmailBatch, type EmailNotificationPayload } from "./emailNotificationService.js";
import { mobilePushNotificationService } from "./mobilePushNotificationService.js";

export type InternalJobKind =
  | "realtime.emit_for_users"
  | "realtime.emit_for_operators"
  | "realtime.emit_match_room"
  | "realtime.emit_tournament"
  | "mobile_push.process"
  | "notification.email_batch"
  | "community.feed_item.create"
  | "result_claim.response_reminder"
  | "result_claim.response_due_check"
  | "result_proof_request.due_check"
  | "ladder.snapshot_refresh";

type RealtimePayload = {
  eventType: string;
  entityType?: string | null;
  entityId?: string | null;
  matchRoomId?: string | null;
  tournamentId?: string | null;
  notificationId?: string | null;
  actorUserId?: string | null;
  payload?: JsonRecord;
};

type RealtimeUsersPayload = RealtimePayload & {
  userIds: string[];
};

const workerId = `${process.pid}:${randomUUID()}`;
const LADDER_DAILY_CATCHUP_WINDOWS = 14;
const LADDER_WEEKLY_CATCHUP_WINDOWS = 8;
const LADDER_JOB_ENSURE_INTERVAL_MS = 15 * 60_000;
const RESULT_DEADLINE_SWEEP_INTERVAL_MS = 60_000;
const STALE_JOB_RELEASE_INTERVAL_MS = 60_000;

let lastLadderJobEnsureAt = 0;
let lastResultDeadlineSweepAt = 0;
let lastStaleJobReleaseAt = 0;

function payloadObject(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function payloadString(payload: JsonRecord, key: string) {
  const value = payload[key];
  return typeof value === "string" && value.length ? value : null;
}

function payloadStringArray(payload: JsonRecord, key: string) {
  const value = payload[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length > 0) : [];
}

function payloadLadderPeriod(payload: JsonRecord): LadderPeriod {
  const value = payloadString(payload, "period");
  if (value === "daily" || value === "weekly") return value;
  throw new Error("Ladder snapshot job is missing a valid period.");
}

function payloadLadderWindow(payload: JsonRecord): LadderWindow {
  const periodStart = payloadString(payload, "periodStart");
  const periodEnd = payloadString(payload, "periodEnd");
  if (!periodStart || !periodEnd) throw new Error("Ladder snapshot job is missing its period window.");
  return { period_start: periodStart, period_end: periodEnd };
}

function payloadEmailNotifications(payload: JsonRecord) {
  const value = payload.notifications;
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): EmailNotificationPayload[] => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    const userId = typeof record.user_id === "string" ? record.user_id : null;
    const title = typeof record.title === "string" ? record.title : null;
    const body = typeof record.body === "string" ? record.body : null;
    const notificationType = typeof record.notification_type === "string" ? record.notification_type : null;
    if (!userId || !title || !body || !notificationType) return [];
    return [{
      user_id: userId,
      title,
      body,
      action_url: typeof record.action_url === "string" ? record.action_url : null,
      notification_type: notificationType
    }];
  });
}

function uniqueUserIds(values: Array<string | null | undefined>) {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0))];
}

function realtimeInput(payload: JsonRecord): RealtimePayload {
  const eventType = payloadString(payload, "eventType");
  if (!eventType) throw new Error("Realtime job payload is missing eventType.");
  return {
    eventType,
    entityType: payloadString(payload, "entityType"),
    entityId: payloadString(payload, "entityId"),
    matchRoomId: payloadString(payload, "matchRoomId"),
    tournamentId: payloadString(payload, "tournamentId"),
    notificationId: payloadString(payload, "notificationId"),
    actorUserId: payloadString(payload, "actorUserId"),
    payload: payloadObject(payload.payload)
  };
}

async function appendRealtimeForUsers(input: RealtimeUsersPayload, audience: RealtimeEventAudience = "user") {
  const recipients = uniqueUserIds(input.userIds);
  if (!recipients.length) return;
  await realtimeEventQueries.appendMany(
    recipients.map((userId) => ({
      audience,
      userId: audience === "user" ? userId : null,
      actorUserId: input.actorUserId ?? null,
      eventType: input.eventType,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      matchRoomId: input.matchRoomId ?? null,
      tournamentId: input.tournamentId ?? null,
      notificationId: input.notificationId ?? null,
      payload: input.payload ?? {}
    }))
  );
}

async function handleRealtimeForUsers(payload: JsonRecord) {
  await appendRealtimeForUsers({
    ...realtimeInput(payload),
    userIds: payloadStringArray(payload, "userIds")
  });
}

async function handleRealtimeForOperators(payload: JsonRecord) {
  const input = realtimeInput(payload);
  await realtimeEventQueries.appendMany([{
    audience: "operator",
    actorUserId: input.actorUserId ?? null,
    eventType: input.eventType,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    matchRoomId: input.matchRoomId ?? null,
    tournamentId: input.tournamentId ?? null,
    notificationId: input.notificationId ?? null,
    payload: input.payload ?? {}
  }]);
}

async function handleRealtimeMatchRoom(payload: JsonRecord) {
  const matchRoomId = payloadString(payload, "matchRoomId");
  if (!matchRoomId) throw new Error("Match room realtime job is missing matchRoomId.");
  const input = realtimeInput({ ...payload, matchRoomId });
  const [room, participants] = await Promise.all([
    matchRoomQueries.findById(matchRoomId),
    matchRoomQueries.listParticipants(matchRoomId)
  ]);
  const recipients = uniqueUserIds([
    room?.created_by_user_id,
    ...participants.filter((item) => item.participant_status === "joined").map((item) => item.user_id)
  ]);
  await appendRealtimeForUsers({ ...input, userIds: recipients, matchRoomId });
}

async function handleRealtimeTournament(payload: JsonRecord) {
  const tournamentId = payloadString(payload, "tournamentId");
  if (!tournamentId) throw new Error("Tournament realtime job is missing tournamentId.");
  const input = realtimeInput({ ...payload, tournamentId });
  const detail = await tournamentQueries.findDetailById(tournamentId);
  if (!detail) return;
  const recipients = uniqueUserIds([
    detail.created_by_user_id,
    ...detail.hosts.filter((host) => host.status === "active").map((host) => host.user_id),
    ...detail.entries.map((entry) => entry.captain_user_id),
    ...detail.entry_members.filter((member) => member.status === "active").map((member) => member.user_id)
  ]);
  await appendRealtimeForUsers({ ...input, userIds: recipients, tournamentId });
}

async function handleNotificationEmailBatch(payload: JsonRecord) {
  await deliverNotificationEmailBatch(payloadEmailNotifications(payload));
}

async function handleCommunityFeedItemCreate(payload: JsonRecord) {
  const eventType = payloadString(payload, "eventType");
  const title = payloadString(payload, "title");
  const body = payloadString(payload, "body");
  if (!eventType || !title || !body) throw new Error("Feed item job is missing eventType, title, or body.");
  const visibility = payloadString(payload, "visibility");
  await communityQueries.createFeedItem({
    actorUserId: payloadString(payload, "actorUserId") ?? undefined,
    subjectUserId: payloadString(payload, "subjectUserId") ?? undefined,
    matchRoomId: payloadString(payload, "matchRoomId") ?? undefined,
    eventType,
    visibility: visibility === "participants" || visibility === "admins" || visibility === "public"
      ? visibility as ActivityFeedVisibility
      : "public",
    title,
    body,
    metadata: payloadObject(payload.metadata)
  });
}

async function handleResultClaimResponseDueCheck(payload: JsonRecord) {
  const resultClaimId = payloadString(payload, "resultClaimId");
  if (!resultClaimId) throw new Error("Result claim response due job is missing resultClaimId.");
  const { resultReviewService } = await import("./resultReviewService.js");
  await resultReviewService.markSubmittedClaimOverdue(resultClaimId);
}

async function handleResultClaimResponseReminder(payload: JsonRecord) {
  const resultClaimId = payloadString(payload, "resultClaimId");
  if (!resultClaimId) throw new Error("Result claim response reminder job is missing resultClaimId.");
  const { resultReviewService } = await import("./resultReviewService.js");
  await resultReviewService.sendSubmittedClaimResponseReminder(resultClaimId);
}

async function handleResultProofRequestDueCheck(payload: JsonRecord) {
  const proofRequestId = payloadString(payload, "proofRequestId");
  if (!proofRequestId) throw new Error("Result proof request due job is missing proofRequestId.");
  const { resultReviewService } = await import("./resultReviewService.js");
  await resultReviewService.awardOverdueProofRequest(proofRequestId);
}

async function handleLadderSnapshotRefresh(payload: JsonRecord) {
  const { ladderService } = await import("./ladderService.js");
  await ladderService.refreshClosedWindowScopes({
    period: payloadLadderPeriod(payload),
    window: payloadLadderWindow(payload)
  });
}

async function handleJob(job: InternalJob) {
  switch (job.kind as InternalJobKind) {
    case "realtime.emit_for_users":
      await handleRealtimeForUsers(job.payload);
      if (payloadString(job.payload, "notificationId")) mobilePushNotificationService.kick();
      return;
    case "realtime.emit_for_operators":
      await handleRealtimeForOperators(job.payload);
      return;
    case "realtime.emit_match_room":
      await handleRealtimeMatchRoom(job.payload);
      return;
    case "realtime.emit_tournament":
      await handleRealtimeTournament(job.payload);
      return;
    case "mobile_push.process":
      await mobilePushNotificationService.processPending();
      return;
    case "notification.email_batch":
      await handleNotificationEmailBatch(job.payload);
      return;
    case "community.feed_item.create":
      await handleCommunityFeedItemCreate(job.payload);
      return;
    case "result_claim.response_reminder":
      await handleResultClaimResponseReminder(job.payload);
      return;
    case "result_claim.response_due_check":
      await handleResultClaimResponseDueCheck(job.payload);
      return;
    case "result_proof_request.due_check":
      await handleResultProofRequestDueCheck(job.payload);
      return;
    case "ladder.snapshot_refresh":
      await handleLadderSnapshotRefresh(job.payload);
      return;
    default:
      throw new Error(`Unsupported internal job kind: ${job.kind}`);
  }
}

function retryDelaySeconds(attempts: number) {
  return Math.min(300, Math.max(5, 2 ** Math.max(0, attempts - 1)));
}

function addMilliseconds(date: Date, milliseconds: number) {
  return new Date(date.getTime() + milliseconds);
}

function closedWindowFromCurrent(window: LadderWindow): LadderWindow {
  const start = new Date(window.period_start);
  const end = new Date(window.period_end);
  const durationMs = end.getTime() - start.getTime();
  return {
    period_start: addMilliseconds(start, -durationMs).toISOString(),
    period_end: start.toISOString()
  };
}

function shiftWindow(window: LadderWindow, periodsBack: number): LadderWindow {
  const start = new Date(window.period_start);
  const end = new Date(window.period_end);
  const durationMs = end.getTime() - start.getTime();
  return {
    period_start: addMilliseconds(start, -durationMs * periodsBack).toISOString(),
    period_end: addMilliseconds(end, -durationMs * periodsBack).toISOString()
  };
}

function ladderSnapshotIdempotencyKey(period: LadderPeriod, window: LadderWindow) {
  return `ladder.snapshot_refresh:${period}:${window.period_start}`;
}

async function enqueueLadderSnapshotRefresh(period: LadderPeriod, window: LadderWindow, runAfter: Date) {
  await internalJobQueries.enqueue({
    kind: "ladder.snapshot_refresh",
    payload: {
      period,
      periodStart: window.period_start,
      periodEnd: window.period_end
    },
    priority: 120,
    idempotencyKey: ladderSnapshotIdempotencyKey(period, window),
    runAfter,
    maxAttempts: 8
  });
}

async function ensureLadderSnapshotRefreshJobs() {
  let enqueued = 0;
  for (const period of ["daily", "weekly"] as const) {
    const currentWindow = await engagementQueries.currentWindow(period);
    const closeRunAt = addMilliseconds(new Date(currentWindow.period_end), 2 * 60_000);
    await enqueueLadderSnapshotRefresh(period, currentWindow, closeRunAt);
    enqueued += 1;

    const catchupWindows = period === "daily" ? LADDER_DAILY_CATCHUP_WINDOWS : LADDER_WEEKLY_CATCHUP_WINDOWS;
    const previousWindow = closedWindowFromCurrent(currentWindow);
    for (let index = 0; index < catchupWindows; index += 1) {
      await enqueueLadderSnapshotRefresh(period, shiftWindow(previousWindow, index), new Date());
      enqueued += 1;
    }
  }
  return { enqueued };
}

async function ensureLadderSnapshotRefreshJobsIfDue(force = false) {
  const now = Date.now();
  if (!force && lastLadderJobEnsureAt && now - lastLadderJobEnsureAt < LADDER_JOB_ENSURE_INTERVAL_MS) {
    return { enqueued: 0, skipped: true };
  }

  const result = await ensureLadderSnapshotRefreshJobs();
  lastLadderJobEnsureAt = now;
  return { ...result, skipped: false };
}

async function sweepResultDeadlinesIfDue(limit: number) {
  const now = Date.now();
  if (lastResultDeadlineSweepAt && now - lastResultDeadlineSweepAt < RESULT_DEADLINE_SWEEP_INTERVAL_MS) {
    return { checked: 0, marked: 0, skipped: true };
  }

  const { resultReviewService } = await import("./resultReviewService.js");
  const result = await resultReviewService.sweepOverdueSubmittedClaims(Math.max(5, Math.min(limit, 25)));
  lastResultDeadlineSweepAt = now;
  return { ...result, skipped: false };
}

async function releaseStaleJobsIfDue() {
  const now = Date.now();
  if (lastStaleJobReleaseAt && now - lastStaleJobReleaseAt < STALE_JOB_RELEASE_INTERVAL_MS) {
    return { released: 0, skipped: true };
  }

  const released = await internalJobQueries.releaseStaleRunning(180);
  lastStaleJobReleaseAt = now;
  return { released, skipped: false };
}

export const internalJobService = {
  enqueue: internalJobQueries.enqueue,

  enqueueRealtime: (
    kind: Extract<InternalJobKind, "realtime.emit_for_users" | "realtime.emit_for_operators" | "realtime.emit_match_room" | "realtime.emit_tournament">,
    payload: JsonRecord,
    db?: Queryable
  ) => internalJobQueries.enqueue({ kind, payload, priority: kind === "realtime.emit_for_operators" ? 40 : 50 }, db),

  enqueueMobilePushProcess: (db?: Queryable) =>
    internalJobQueries.enqueue({
      kind: "mobile_push.process",
      payload: { reason: "notification_fanout" },
      priority: 70
    }, db),

  enqueueCommunityFeedItem: (
    input: {
      actorUserId?: string | null;
      subjectUserId?: string | null;
      matchRoomId?: string | null;
      eventType: string;
      visibility?: ActivityFeedVisibility;
      title: string;
      body: string;
      metadata?: JsonRecord;
    },
    db?: Queryable
  ) =>
    internalJobQueries.enqueue({
      kind: "community.feed_item.create",
      payload: {
        actorUserId: input.actorUserId ?? null,
        subjectUserId: input.subjectUserId ?? null,
        matchRoomId: input.matchRoomId ?? null,
        eventType: input.eventType,
        visibility: input.visibility ?? "public",
        title: input.title,
        body: input.body,
        metadata: input.metadata ?? {}
      },
      priority: 90
    }, db),

  ensureLadderSnapshotRefreshJobs,

  processDue: async (
    limit = 25,
    options: { kinds?: InternalJobKind[]; ensureLadderSnapshots?: boolean; sweepResultDeadlines?: boolean } = {}
  ) => {
    if (options.ensureLadderSnapshots ?? true) await ensureLadderSnapshotRefreshJobsIfDue();
    await releaseStaleJobsIfDue();
    const jobs = await internalJobQueries.claimDue({ limit, workerId, kinds: options.kinds });
    let processed = 0;
    for (const job of jobs) {
      try {
        await handleJob(job);
        await internalJobQueries.markCompleted(job.id,{workerId,attempt:job.attempts});
      } catch (error) {
        const message = error instanceof Error ? error.message : "Internal job failed.";
        await internalJobQueries.markFailed({
          jobId: job.id,
          workerId,
          attempt: job.attempts,
          error: message,
          retryDelaySeconds: retryDelaySeconds(job.attempts)
        });
        logger.warn({ err: error, jobId: job.id, kind: job.kind }, "Internal background job failed.");
      } finally {
        processed += 1;
      }
    }
    let overdueClaimsMarked = 0;
    if (options.sweepResultDeadlines ?? true) {
      const overdueSweep = await sweepResultDeadlinesIfDue(limit);
      overdueClaimsMarked = overdueSweep.marked;
    }
    return { processed, overdueClaimsMarked };
  }
};
