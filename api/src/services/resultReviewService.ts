import { dbPool } from "../config/db.js";
import { networkTrustService } from "./network/trustService.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { resultQueries, type EvidenceInput } from "../db/queries/resultQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import type {
  MatchParticipant,
  MatchResultProofRequest,
  MatchResultProofRequestResponse,
  MatchRoom,
  MatchRoomStatus,
  ResultProofRequestTarget,
  ResultClaimStatus,
  ResultReviewDecision,
  UserNotification,
} from "../types/domain.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import { internalJobService } from "./internalJobService.js";
import { assertMatchTransition } from "./matchStateMachine.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";
import { settlementService } from "./settlementService.js";
import { surgeQualificationService } from "./surgeQualificationService.js";
import { lockQualificationForDecision } from "./surgeEconomicLock.js";
import { tournamentService } from "./tournamentService.js";
import { scheduleNotificationEmails } from "./emailNotificationService.js";
import {
  assertClaimCanBeReviewed,
  RESULT_RESPONSE_REMINDER_LEAD_HOURS,
  RESULT_RESPONSE_WINDOW_HOURS,
} from "./resultClaimPolicy.js";

const operatorRoles = new Set(["moderator", "admin", "owner"]);
const RESULT_PROOF_REQUEST_WINDOW_HOURS = 24;
const AUTOMATED_RESULT_ACTOR: AuthenticatedUser = {
  id: "skillsroom-automation",
  email: "automation@skillsroom.local",
  emailVerified: true,
  role: "owner",
  status: "active",
  provider: "system",
};
const AUTOMATED_NO_RESPONSE_NOTE = "Awarded automatically after the opponent missed the 24-hour response window.";

type SubmitResultClaimInput = {
  matchRoomId: string;
  actor: AuthenticatedUser;
  claimedWinnerParticipantId: string;
  scoreSummary?: string;
  note?: string;
  evidence: EvidenceInput[];
};

type RespondToClaimInput = {
  claimId: string;
  actor: AuthenticatedUser;
  response: "agree" | "dispute";
  note?: string;
  evidence?: EvidenceInput[];
};

type ReviewClaimInput = {
  claimId: string;
  actor: AuthenticatedUser;
  decision: ResultReviewDecision;
  note?: string;
};

type RequestMoreProofInput = {
  claimId: string;
  actor: AuthenticatedUser;
  target: ResultProofRequestTarget;
  message: string;
};

type RespondToProofRequestInput = {
  proofRequestId: string;
  actor: AuthenticatedUser;
  note?: string;
  evidence: EvidenceInput[];
};

type NormalizedEvidenceInput = {
  evidenceType: EvidenceInput["evidenceType"];
  uri?: string;
  title: string;
  notes?: string;
};

function isOperator(actor: AuthenticatedUser) {
  return operatorRoles.has(actor.role);
}

function assertResultRoomStatus(status: MatchRoomStatus) {
  if (!["active", "awaiting_results", "under_review", "disputed"].includes(status)) {
    throw new AppError("This room is not ready for result evidence.", 409, "ROOM_NOT_READY_FOR_RESULTS");
  }
}

function resultActionUrl(matchRoomId: string) {
  return `/matches/${encodeURIComponent(matchRoomId)}#result`;
}

function resultResponseActionUrl(matchRoomId: string) {
  return `/matches/${encodeURIComponent(matchRoomId)}#result-response`;
}

function resultProofRequestActionUrl(matchRoomId: string) {
  return `/matches/${encodeURIComponent(matchRoomId)}#result-proof-request`;
}

function responseDueLabel(value?: string | null) {
  if (!value) return `${RESULT_RESPONSE_WINDOW_HOURS} hours`;
  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  });
}

function opponentParticipants(
  participants: MatchParticipant[],
  claim: {
    claimant_participant_id: string;
    claimed_winner_participant_id: string;
  },
) {
  return participants.filter(
    (participant) =>
      participant.participant_status === "joined" &&
      participant.id !== claim.claimant_participant_id &&
      participant.id !== claim.claimed_winner_participant_id,
  );
}

function proofRequestTargetParticipants(
  participants: MatchParticipant[],
  claim: {
    claimant_participant_id: string;
    claimed_winner_participant_id: string;
  },
  target: ResultProofRequestTarget,
) {
  const joined = participants.filter((participant) => participant.participant_status === "joined");
  const claimant = joined.find((participant) => participant.id === claim.claimant_participant_id);
  const opponents = joined.filter((participant) => participant.id !== claim.claimant_participant_id);
  const requested =
    target === "claimant"
      ? claimant
        ? [claimant]
        : []
      : target === "opponent"
        ? opponents
        : [claimant, ...opponents].filter((item): item is MatchParticipant => Boolean(item));
  return [...new Map(requested.map((participant) => [participant.id, participant])).values()];
}

async function createNotificationAndRealtime(
  input: {
    userId: string;
    actorUserId?: string | null;
    title: string;
    body: string;
    actionUrl: string;
    notificationType: string;
    matchRoomId: string;
    metadata?: Record<string, unknown>;
  },
  client: Queryable,
) {
  const notification = await communityQueries.createNotification(
    {
      userId: input.userId,
      actorUserId: input.actorUserId ?? undefined,
      title: input.title,
      body: input.body,
      actionUrl: input.actionUrl,
      notificationType: input.notificationType,
      matchRoomId: input.matchRoomId,
      metadata: input.metadata,
    },
    client,
  );
  await realtimeEventService.emitNotificationCreated(notification, input.actorUserId ?? null, undefined, client);
  return notification;
}

async function notifyOpponentsOfResultClaim(
  room: MatchRoom,
  participants: MatchParticipant[],
  claim: {
    id: string;
    claimant_participant_id: string;
    claimed_winner_participant_id: string;
    opponent_response_due_at?: string | null;
  },
  actorUserId: string,
  client: Queryable,
) {
  const opponents = opponentParticipants(participants, claim);
  const notifications: UserNotification[] = [];
  for (const opponent of opponents) {
    const notification = await createNotificationAndRealtime(
      {
        userId: opponent.user_id,
        actorUserId,
        title: "Respond to match result",
        body: `A player submitted a result for ${room.title ?? room.room_code}. Agree if it is correct, or dispute it by ${responseDueLabel(claim.opponent_response_due_at)} if proof needs review.`,
        actionUrl: resultResponseActionUrl(room.id),
        notificationType: "match_result_response_required",
        matchRoomId: room.id,
        metadata: {
          result_claim_id: claim.id,
          opponent_response_due_at: claim.opponent_response_due_at ?? null,
        },
      },
      client,
    );
    notifications.push(notification);
  }
  return notifications;
}

async function enqueueResultResponseDeadlineCheck(
  claim: { id: string; opponent_response_due_at?: string | null },
  client: Queryable,
) {
  if (!claim.opponent_response_due_at) return;
  await internalJobService.enqueue(
    {
      kind: "result_claim.response_due_check",
      payload: { resultClaimId: claim.id },
      priority: 60,
      idempotencyKey: `result-claim-response-due:${claim.id}`,
      runAfter: new Date(claim.opponent_response_due_at),
      maxAttempts: 8,
    },
    client,
  );
}

async function enqueueResultProofRequestDeadlineCheck(proofRequest: { id: string; due_at: string }, client: Queryable) {
  await internalJobService.enqueue(
    {
      kind: "result_proof_request.due_check",
      payload: { proofRequestId: proofRequest.id },
      priority: 60,
      idempotencyKey: `result-proof-request-due:${proofRequest.id}`,
      runAfter: new Date(proofRequest.due_at),
      maxAttempts: 8,
    },
    client,
  );
}

async function enqueueResultResponseReminder(
  claim: { id: string; opponent_response_due_at?: string | null },
  client: Queryable,
) {
  if (!claim.opponent_response_due_at) return;
  const dueAt = new Date(claim.opponent_response_due_at).getTime();
  if (!Number.isFinite(dueAt)) return;
  const reminderAt = new Date(Math.max(Date.now(), dueAt - RESULT_RESPONSE_REMINDER_LEAD_HOURS * 60 * 60 * 1000));
  await internalJobService.enqueue(
    {
      kind: "result_claim.response_reminder",
      payload: { resultClaimId: claim.id },
      priority: 55,
      idempotencyKey: `result-claim-response-reminder:${claim.id}`,
      runAfter: reminderAt,
      maxAttempts: 6,
    },
    client,
  );
}

function reviewNotificationCopy(decision: ResultReviewDecision) {
  if (decision === "approve_claim") {
    return {
      title: "Result approved",
      body: "The match result was approved after the opponent agreed. Payout handling is now in progress.",
    };
  }
  if (decision === "approve_disputed_claim") {
    return {
      title: "Result approved after dispute review",
      body: "Skillsroom reviewed the dispute and proof, then confirmed the submitted winner. Payout handling is now in progress.",
    };
  }
  if (decision === "award_opponent_after_dispute_review") {
    return {
      title: "Opponent awarded after dispute review",
      body: "Skillsroom reviewed the dispute and proof, then confirmed the opponent as the winner. Payout handling is now in progress.",
    };
  }
  if (decision === "approve_no_response") {
    return {
      title: "Result awarded after no response",
      body: "The opponent response window expired, so Skillsroom awarded the result after checking the room proof.",
    };
  }
  if (decision === "opponent_timeout_awarded") {
    return {
      title: "Result awarded after no response",
      body: "The opponent response window expired, so Skillsroom awarded the submitted result from the saved room proof.",
    };
  }
  if (decision === "proof_request_timeout_awarded") {
    return {
      title: "Result awarded after missed proof deadline",
      body: "A requested proof deadline passed, so Skillsroom awarded the result from the saved room proof.",
    };
  }
  if (decision === "mark_disputed") {
    return {
      title: "Result moved to dispute review",
      body: "The match result needs dispute review before payout can continue.",
    };
  }
  if (decision === "void_match") {
    return {
      title: "Match voided, refunds queued",
      body: "No winner was confirmed, so entries are being returned after review.",
    };
  }
  return {
    title: "Result claim rejected",
    body: "The submitted result claim was rejected after review. Check the room for the latest status.",
  };
}

function savedReviewDecision(decision: ResultReviewDecision): ResultReviewDecision {
  return decision === "approve_no_response" ? "opponent_timeout_awarded" : decision;
}

function isTimeoutAwardDecision(decision: ResultReviewDecision) {
  return decision === "approve_no_response" || decision === "opponent_timeout_awarded";
}

function isWinnerApprovalDecision(decision: ResultReviewDecision) {
  return [
    "approve_claim",
    "approve_disputed_claim",
    "award_opponent_after_dispute_review",
    "approve_no_response",
    "opponent_timeout_awarded",
    "proof_request_timeout_awarded",
  ].includes(decision);
}

function isOpponentAwardDecision(decision: ResultReviewDecision) {
  return decision === "award_opponent_after_dispute_review";
}

function awardReason(decision: ResultReviewDecision) {
  if (decision === "approve_disputed_claim") return "dispute_review_awarded";
  if (decision === "award_opponent_after_dispute_review") return "dispute_review_opponent_awarded";
  if (decision === "opponent_timeout_awarded") return "opponent_timeout_awarded";
  if (decision === "proof_request_timeout_awarded") return "proof_request_timeout_awarded";
  return undefined;
}

function reviewSource(actor: AuthenticatedUser) {
  return actor.id === AUTOMATED_RESULT_ACTOR.id ? "automatic_response_deadline" : "admin_review";
}

function buildResultReviewMetadata(input: {
  decision: ResultReviewDecision;
  claim: {
    id: string;
    claimant_participant_id: string;
    claimed_winner_participant_id: string;
    submitted_at: string;
    opponent_response_due_at: string | null;
    opponent_response_reminder_sent_at: string | null;
    opponent_response_overdue_at: string | null;
  };
  evidenceItems: Array<{
    id: string;
    evidence_type: string;
    title: string;
    uri: string | null;
    created_at: string;
  }>;
  responses?: Array<{
    id: string;
    responder_participant_id: string;
    responder_user_id: string;
    response: string;
    note: string | null;
    created_at: string;
  }>;
  proofRequests?: MatchResultProofRequest[];
  proofRequestResponses?: MatchResultProofRequestResponse[];
  awardedWinnerParticipantId?: string | null;
}) {
  const evidenceSnapshot = {
    captured_at: new Date().toISOString(),
    result_claim_id: input.claim.id,
    item_count: input.evidenceItems.length,
    items: input.evidenceItems.map((item) => ({
      id: item.id,
      type: item.evidence_type,
      title: item.title,
      has_file_or_link: Boolean(item.uri),
      created_at: item.created_at,
    })),
  };
  const proofRequestSnapshot = {
    captured_at: new Date().toISOString(),
    item_count: input.proofRequests?.length ?? 0,
    items: (input.proofRequests ?? []).map((request) => ({
      id: request.id,
      target: request.target,
      status: request.status,
      due_at: request.due_at,
      created_at: request.created_at,
    })),
    response_count: input.proofRequestResponses?.length ?? 0,
    responses: (input.proofRequestResponses ?? []).map((response) => ({
      id: response.id,
      proof_request_id: response.proof_request_id,
      responder_participant_id: response.responder_participant_id,
      responder_user_id: response.responder_user_id,
      created_at: response.created_at,
    })),
  };

  if (input.decision === "void_match") {
    return {
      void_reason: "mutual_no_winner",
      refund_basis: "match_voided_no_winner",
      player_response_snapshot: {
        captured_at: new Date().toISOString(),
        item_count: input.responses?.length ?? 0,
        items: (input.responses ?? []).map((response) => ({
          id: response.id,
          responder_participant_id: response.responder_participant_id,
          responder_user_id: response.responder_user_id,
          response: response.response,
          note: response.note,
          created_at: response.created_at,
        })),
      },
      evidence_snapshot: evidenceSnapshot,
      proof_request_snapshot: proofRequestSnapshot,
    };
  }

  if (input.decision === "approve_disputed_claim") {
    return {
      award_reason: "dispute_review_awarded",
      awarded_winner_participant_id: input.awardedWinnerParticipantId,
      player_response_snapshot: {
        captured_at: new Date().toISOString(),
        item_count: input.responses?.length ?? 0,
        items: (input.responses ?? []).map((response) => ({
          id: response.id,
          responder_participant_id: response.responder_participant_id,
          responder_user_id: response.responder_user_id,
          response: response.response,
          note: response.note,
          created_at: response.created_at,
        })),
      },
      evidence_snapshot: evidenceSnapshot,
      proof_request_snapshot: proofRequestSnapshot,
    };
  }

  if (input.decision === "award_opponent_after_dispute_review") {
    return {
      award_reason: "dispute_review_opponent_awarded",
      original_claimed_winner_participant_id: input.claim.claimed_winner_participant_id,
      claimant_participant_id: input.claim.claimant_participant_id,
      awarded_winner_participant_id: input.awardedWinnerParticipantId,
      player_response_snapshot: {
        captured_at: new Date().toISOString(),
        item_count: input.responses?.length ?? 0,
        items: (input.responses ?? []).map((response) => ({
          id: response.id,
          responder_participant_id: response.responder_participant_id,
          responder_user_id: response.responder_user_id,
          response: response.response,
          note: response.note,
          created_at: response.created_at,
        })),
      },
      evidence_snapshot: evidenceSnapshot,
      proof_request_snapshot: proofRequestSnapshot,
    };
  }

  if (input.decision === "proof_request_timeout_awarded") {
    return {
      award_reason: "proof_request_timeout_awarded",
      awarded_winner_participant_id: input.awardedWinnerParticipantId,
      proof_request_snapshot: proofRequestSnapshot,
      evidence_snapshot: evidenceSnapshot,
    };
  }

  if (!isTimeoutAwardDecision(input.decision)) {
    return input.proofRequests?.length
      ? {
          proof_request_snapshot: proofRequestSnapshot,
          evidence_snapshot: evidenceSnapshot,
        }
      : {};
  }

  return {
    award_reason: "opponent_timeout_awarded",
    response_window_hours: RESULT_RESPONSE_WINDOW_HOURS,
    opponent_response_due_at: input.claim.opponent_response_due_at,
    opponent_response_reminder_sent_at: input.claim.opponent_response_reminder_sent_at,
    opponent_response_overdue_at: input.claim.opponent_response_overdue_at,
    result_submitted_at: input.claim.submitted_at,
    evidence_snapshot: evidenceSnapshot,
    proof_request_snapshot: proofRequestSnapshot,
  };
}

async function transitionRoomIfNeeded(
  room: MatchRoom,
  nextStatus: MatchRoomStatus,
  actorUserId: string,
  reason: string,
  metadata: Record<string, unknown>,
  client: Queryable,
) {
  if (room.status === nextStatus) return room;
  assertMatchTransition(room.status, nextStatus);
  const updated = await matchRoomQueries.updateStatus(room.id, nextStatus, client);
  await matchRoomQueries.createStateEvent(
    {
      matchRoomId: room.id,
      fromStatus: room.status,
      toStatus: nextStatus,
      actorUserId,
      reason,
      metadata,
    },
    client,
  );
  return updated;
}

function findParticipantOrThrow(participants: MatchParticipant[], participantId: string) {
  const participant = participants.find((item) => item.id === participantId);
  if (!participant || participant.participant_status !== "joined") {
    throw new AppError("Selected participant is not in this room.", 404, "PARTICIPANT_NOT_FOUND");
  }
  return participant;
}

function findActorParticipantOrThrow(participants: MatchParticipant[], actor: AuthenticatedUser) {
  const participant = participants.find((item) => item.user_id === actor.id && item.participant_status === "joined");
  if (!participant) {
    throw new AppError("Only joined room participants can perform this action.", 403, "ROOM_PARTICIPANT_REQUIRED");
  }
  return participant;
}

function resolveReviewWinnerParticipant(
  participants: MatchParticipant[],
  claim: {
    claimant_participant_id: string;
    claimed_winner_participant_id: string;
  },
  decision: ResultReviewDecision,
) {
  if (!isOpponentAwardDecision(decision)) {
    return findParticipantOrThrow(participants, claim.claimed_winner_participant_id);
  }

  const opponents = participants.filter(
    (participant) => participant.participant_status === "joined" && participant.id !== claim.claimant_participant_id,
  );
  if (opponents.length !== 1) {
    throw new AppError(
      "Opponent award needs exactly one joined opponent in this room.",
      409,
      "RESULT_CLAIM_OPPONENT_AWARD_NOT_AVAILABLE",
    );
  }
  return opponents[0];
}

async function ensureParticipantUsersExist(
  participants: MatchParticipant[],
  actor: AuthenticatedUser,
  client: Queryable,
) {
  const knownUserIds = new Set<string>();

  await appUserQueries.upsert(
    {
      id: actor.id,
      email: actor.email,
      role: actor.role,
      status: actor.status,
    },
    client,
  );
  knownUserIds.add(actor.id);

  for (const participant of participants) {
    if (participant.participant_status !== "joined" || knownUserIds.has(participant.user_id)) continue;
    await appUserQueries.upsert(
      {
        id: participant.user_id,
      },
      client,
    );
    knownUserIds.add(participant.user_id);
  }
}

function normalizeEvidenceItems(evidence: EvidenceInput[], options?: { allowEmpty?: boolean }) {
  if (!evidence.length) {
    if (options?.allowEmpty) return [];
    throw new AppError("Upload at least one evidence file before submitting this result.", 400, "EVIDENCE_REQUIRED");
  }

  return evidence.map<NormalizedEvidenceInput>((item, index) => {
    const evidenceType = item.evidenceType;
    const uri = item.uri?.trim();
    const title = item.title?.trim();
    const notes = item.notes?.trim();

    if (!["screenshot", "video", "link", "note"].includes(evidenceType)) {
      throw new AppError("Choose a valid evidence type before submitting this result.", 400, "EVIDENCE_TYPE_INVALID", {
        evidence_index: index,
      });
    }

    if (evidenceType !== "note" && !uri) {
      throw new AppError(
        "Evidence file or link is required for screenshots, videos, and links.",
        400,
        "EVIDENCE_URI_REQUIRED",
        {
          evidence_index: index,
          evidence_type: evidenceType,
        },
      );
    }

    return {
      evidenceType,
      uri: uri || undefined,
      title:
        title || `${evidenceType === "video" ? "Video" : evidenceType === "link" ? "Link" : "Screenshot"} evidence`,
      notes: notes || undefined,
    };
  });
}

export const resultReviewService = {
  submitResultClaim: async (input: SubmitResultClaimInput) => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");

      let room = await matchRoomQueries.findByIdForUpdate(input.matchRoomId, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      assertResultRoomStatus(room.status);

      const participants = await matchRoomQueries.listParticipants(room.id, client);
      await ensureParticipantUsersExist(participants, input.actor, client);
      const claimant = findActorParticipantOrThrow(participants, input.actor);
      const winner = findParticipantOrThrow(participants, input.claimedWinnerParticipantId);
      if (winner.id !== claimant.id) {
        throw new AppError(
          "Submit your own result claim. The opponent can agree or dispute from their side.",
          403,
          "RESULT_CLAIM_WINNER_MUST_BE_SELF",
        );
      }
      const evidence = normalizeEvidenceItems(input.evidence);
      if (!evidence.some((item) => item.evidenceType === "screenshot" && item.uri))
        throw new AppError("Upload at least one image as result proof.", 400, "RESULT_IMAGE_EVIDENCE_REQUIRED");
      const existingOpenClaim = (await resultQueries.listClaimsForRoom(room.id, client)).find((claim) =>
        ["submitted", "opponent_agreed", "opponent_disputed"].includes(claim.status),
      );
      if (existingOpenClaim) {
        throw new AppError(
          "This room already has a result claim in progress. Review or resolve the current claim before submitting another one.",
          409,
          "RESULT_CLAIM_ALREADY_OPEN",
          { result_claim_id: existingOpenClaim.id },
        );
      }

      if (room.status === "active") {
        room = await transitionRoomIfNeeded(
          room,
          "awaiting_results",
          input.actor.id,
          "result_claim_started",
          {},
          client,
        );
      }

      const claim = await resultQueries.createClaim(
        {
          matchRoomId: room.id,
          claimantParticipantId: claimant.id,
          claimantUserId: input.actor.id,
          claimedWinnerParticipantId: winner.id,
          claimedWinnerUserId: winner.user_id,
          scoreSummary: input.scoreSummary,
          note: input.note,
        },
        client,
      );
      await enqueueResultResponseDeadlineCheck(claim, client);
      await enqueueResultResponseReminder(claim, client);
      emailNotifications.push(
        ...(await notifyOpponentsOfResultClaim(room, participants, claim, input.actor.id, client)),
      );

      for (const item of evidence) {
        await resultQueries.createEvidenceItem(
          {
            matchRoomId: room.id,
            resultClaimId: claim.id,
            submittedByUserId: input.actor.id,
            participantId: claimant.id,
            evidenceType: item.evidenceType,
            uri: item.uri,
            title: item.title,
            notes: item.notes,
          },
          client,
        );
      }

      await networkTrustService.inspectClaim(room.id, claim.id, input.actor.id, client);
      // SURGE_E2_PENDING: an accepted Surge offer becomes pending only after result evidence exists.
      await surgeQualificationService.ensurePendingForClaim(
        {
          matchRoomId: room.id,
          resultClaimId: claim.id,
          actorUserId: input.actor.id,
        },
        client,
      );

      await transitionRoomIfNeeded(
        room,
        "under_review",
        input.actor.id,
        "result_claim_submitted",
        {
          result_claim_id: claim.id,
          claimed_winner_participant_id: winner.id,
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.result.submitted",
          entityType: "result_claim",
          entityId: claim.id,
          actorUserId: input.actor.id,
          payload: {
            status: claim.status,
            claimed_winner_participant_id: winner.id,
          },
        },
        client,
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.results.changed",
          entityType: "result_claim",
          entityId: claim.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
          payload: {
            status: claim.status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "result_claim.submitted",
        actor: input.actor,
        message: "Result claim submitted.",
        metadata: { match_room_id: room.id, result_claim_id: claim.id },
      });

      return claim;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  respondToClaim: async (input: RespondToClaimInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await lockQualificationForDecision(input.claimId, client);
      const claim = await resultQueries.findClaimForUpdate(input.claimId, client);
      if (!claim) throw new AppError("Result claim was not found.", 404, "RESULT_CLAIM_NOT_FOUND");
      if (claim.status !== "submitted") {
        const existing = (
          await client.query("SELECT * FROM match_result_responses WHERE result_claim_id=$1 AND responder_user_id=$2", [
            claim.id,
            input.actor.id,
          ])
        ).rows[0];
        if (existing?.response === input.response) {
          await client.query("COMMIT");
          return existing;
        }
        throw new AppError("This result claim is no longer accepting responses.", 409, "RESULT_CLAIM_NOT_RESPONDABLE");
      }
      const responseDueAt = claim.opponent_response_due_at
        ? new Date(claim.opponent_response_due_at).getTime()
        : Number.NaN;
      if (claim.opponent_response_overdue_at || (Number.isFinite(responseDueAt) && responseDueAt <= Date.now())) {
        throw new AppError(
          "The response window has passed. This result is now handled by the no-response rule.",
          409,
          "RESULT_CLAIM_RESPONSE_WINDOW_EXPIRED",
        );
      }

      const room = await matchRoomQueries.findByIdForUpdate(claim.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      const participants = await matchRoomQueries.listParticipants(room.id, client);
      const responder = findActorParticipantOrThrow(participants, input.actor);
      if (responder.id === claim.claimant_participant_id || responder.id === claim.claimed_winner_participant_id) {
        throw new AppError(
          "Only the opponent can respond to this result claim.",
          409,
          "RESULT_CLAIM_OPPONENT_RESPONSE_REQUIRED",
        );
      }
      const existingResponse = await resultQueries.findResponseForParticipant(claim.id, responder.id, client);
      if (existingResponse) {
        throw new AppError("You have already responded to this result claim.", 409, "RESULT_CLAIM_ALREADY_RESPONDED");
      }

      const response = await resultQueries.createResponse(
        {
          resultClaimId: claim.id,
          responderParticipantId: responder.id,
          responderUserId: input.actor.id,
          response: input.response,
          note: input.note,
        },
        client,
      );

      const responseEvidence = normalizeEvidenceItems(input.evidence ?? [], {
        allowEmpty: true,
      });
      for (const item of responseEvidence) {
        await resultQueries.createEvidenceItem(
          {
            matchRoomId: room.id,
            resultClaimId: claim.id,
            submittedByUserId: input.actor.id,
            participantId: responder.id,
            evidenceType: item.evidenceType,
            uri: item.uri,
            title: item.title,
            notes: item.notes,
          },
          client,
        );
      }

      const nextClaimStatus: ResultClaimStatus = input.response === "agree" ? "opponent_agreed" : "opponent_disputed";
      const nextRoomStatus: MatchRoomStatus = input.response === "agree" ? "under_review" : "disputed";
      await resultQueries.updateClaimStatus(claim.id, nextClaimStatus, client);
      await transitionRoomIfNeeded(
        room,
        nextRoomStatus,
        input.actor.id,
        `result_${input.response}`,
        {
          result_claim_id: claim.id,
          response_id: response.id,
        },
        client,
      );
      // SURGE_E2_OPPONENT_RESPONSE: agreement qualifies; dispute blocks.
      await surgeQualificationService.applyOpponentResponse(
        {
          resultClaimId: claim.id,
          response: input.response,
          actorUserId: input.actor.id,
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: `match.result.${input.response}`,
          entityType: "result_claim",
          entityId: claim.id,
          actorUserId: input.actor.id,
          payload: {
            response_id: response.id,
            response: input.response,
            status: nextClaimStatus,
          },
        },
        client,
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.results.changed",
          entityType: "result_claim",
          entityId: claim.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
          payload: {
            status: nextClaimStatus,
            response: input.response,
          },
        },
        client,
      );
      await createNotificationAndRealtime(
        {
          userId: claim.claimant_user_id,
          actorUserId: input.actor.id,
          title: input.response === "agree" ? "Result accepted" : "Result disputed",
          body:
            input.response === "agree"
              ? "Your opponent accepted the result claim. It can now move to final review."
              : "Your opponent disputed the result claim. The room is now waiting for team review.",
          actionUrl: resultActionUrl(room.id),
          notificationType: input.response === "agree" ? "match_result_accepted" : "match_result_disputed",
          matchRoomId: room.id,
          metadata: {
            result_claim_id: claim.id,
            response_id: response.id,
            response: input.response,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: `result_claim.${input.response}`,
        actor: input.actor,
        message: "Result claim response submitted.",
        metadata: { match_room_id: room.id, result_claim_id: claim.id },
      });

      return response;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  getRoomResults: async (matchRoomId: string, actor: AuthenticatedUser) => {
    const room = await matchRoomQueries.findById(matchRoomId);
    if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");

    const participant = await matchRoomQueries.findParticipant(matchRoomId, actor.id);
    if (!participant && !isOperator(actor)) {
      throw new AppError("Only room participants or operators can view result evidence.", 403, "RESULT_VIEW_FORBIDDEN");
    }

    const [participants, claims, evidence_items, responses, reviews, proof_requests, proof_request_responses] =
      await Promise.all([
        matchRoomQueries.listParticipants(matchRoomId),
        resultQueries.listClaimsForRoom(matchRoomId),
        resultQueries.listEvidenceForRoom(matchRoomId),
        resultQueries.listResponsesForRoom(matchRoomId),
        resultQueries.listReviewsForRoom(matchRoomId),
        resultQueries.listProofRequestsForRoom(matchRoomId),
        resultQueries.listProofRequestResponsesForRoom(matchRoomId),
      ]);

    return {
      room,
      participants,
      claims,
      evidence_items,
      responses,
      reviews,
      proof_requests,
      proof_request_responses,
    };
  },

  requestMoreProof: async (input: RequestMoreProofInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const claim = await resultQueries.findClaimForUpdate(input.claimId, client);
      if (!claim) throw new AppError("Result claim was not found.", 404, "RESULT_CLAIM_NOT_FOUND");
      if (!["submitted", "opponent_disputed"].includes(claim.status)) {
        throw new AppError(
          "More proof can be requested only while a result is waiting for review.",
          409,
          "RESULT_PROOF_REQUEST_NOT_AVAILABLE",
        );
      }

      const room = await matchRoomQueries.findByIdForUpdate(claim.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      const participants = await matchRoomQueries.listParticipants(room.id, client);
      const requestedParticipants = proofRequestTargetParticipants(participants, claim, input.target);
      if (!requestedParticipants.length) {
        throw new AppError(
          "No matching player is available for this proof request.",
          409,
          "RESULT_PROOF_REQUEST_TARGET_EMPTY",
        );
      }

      const existingRequests = await resultQueries.listProofRequestsForRoom(room.id, client);
      const activeRequest = existingRequests.find(
        (request) =>
          request.result_claim_id === claim.id &&
          request.status === "pending" &&
          new Date(request.due_at).getTime() > Date.now(),
      );
      if (activeRequest) {
        throw new AppError(
          "This result already has a proof request waiting for a player response.",
          409,
          "RESULT_PROOF_REQUEST_ALREADY_PENDING",
        );
      }

      const dueAt = new Date(Date.now() + RESULT_PROOF_REQUEST_WINDOW_HOURS * 60 * 60 * 1000).toISOString();
      const proofRequest = await resultQueries.createProofRequest(
        {
          matchRoomId: room.id,
          resultClaimId: claim.id,
          requestedByUserId: input.actor.id,
          target: input.target,
          message: input.message.trim(),
          dueAt,
        },
        client,
      );
      await enqueueResultProofRequestDeadlineCheck(proofRequest, client);

      const nextRoomStatus: MatchRoomStatus = claim.status === "opponent_disputed" ? "disputed" : "under_review";
      await transitionRoomIfNeeded(
        room,
        nextRoomStatus,
        input.actor.id,
        "result_more_proof_requested",
        {
          result_claim_id: claim.id,
          proof_request_id: proofRequest.id,
          target: proofRequest.target,
          due_at: proofRequest.due_at,
        },
        client,
      );

      for (const participant of requestedParticipants) {
        await createNotificationAndRealtime(
          {
            userId: participant.user_id,
            actorUserId: input.actor.id,
            title: "Skillsroom needs more proof",
            body: `Add the requested result proof by ${responseDueLabel(proofRequest.due_at)} so the review can keep moving.`,
            actionUrl: resultProofRequestActionUrl(room.id),
            notificationType: "match_result_more_proof_requested",
            matchRoomId: room.id,
            metadata: {
              result_claim_id: claim.id,
              proof_request_id: proofRequest.id,
              due_at: proofRequest.due_at,
            },
          },
          client,
        );
      }
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.result.proof_requested",
          entityType: "result_proof_request",
          entityId: proofRequest.id,
          actorUserId: input.actor.id,
          payload: {
            result_claim_id: claim.id,
            target: proofRequest.target,
            due_at: proofRequest.due_at,
            status: proofRequest.status,
          },
        },
        client,
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.results.changed",
          entityType: "result_proof_request",
          entityId: proofRequest.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
          payload: {
            result_claim_id: claim.id,
            target: proofRequest.target,
            due_at: proofRequest.due_at,
            status: proofRequest.status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "result_claim.more_proof_requested",
        actor: input.actor,
        message: "More result proof requested.",
        metadata: {
          match_room_id: room.id,
          result_claim_id: claim.id,
          proof_request_id: proofRequest.id,
          target: proofRequest.target,
          due_at: proofRequest.due_at,
        },
      });
      return proofRequest;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  respondToProofRequest: async (input: RespondToProofRequestInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const proofRequest = await resultQueries.findProofRequestForUpdate(input.proofRequestId, client);
      if (!proofRequest) throw new AppError("Proof request was not found.", 404, "RESULT_PROOF_REQUEST_NOT_FOUND");
      if (proofRequest.status !== "pending") {
        throw new AppError("This proof request is no longer accepting responses.", 409, "RESULT_PROOF_REQUEST_CLOSED");
      }
      if (new Date(proofRequest.due_at).getTime() <= Date.now()) {
        await resultQueries.updateProofRequestStatus(proofRequest.id, "overdue", client);
        throw new AppError(
          "This proof request deadline has passed. Skillsroom can now decide from the saved room proof.",
          409,
          "RESULT_PROOF_REQUEST_OVERDUE",
        );
      }

      const claim = await resultQueries.findClaimForUpdate(proofRequest.result_claim_id, client);
      if (!claim) throw new AppError("Result claim was not found.", 404, "RESULT_CLAIM_NOT_FOUND");
      if (!["submitted", "opponent_disputed"].includes(claim.status)) {
        throw new AppError("This result is no longer accepting more proof.", 409, "RESULT_CLAIM_RESOLVED");
      }
      const room = await matchRoomQueries.findByIdForUpdate(proofRequest.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      const participants = await matchRoomQueries.listParticipants(room.id, client);
      const responder = findActorParticipantOrThrow(participants, input.actor);
      const requestedParticipants = proofRequestTargetParticipants(participants, claim, proofRequest.target);
      if (!requestedParticipants.some((participant) => participant.id === responder.id)) {
        throw new AppError(
          "This proof request is waiting on another player.",
          403,
          "RESULT_PROOF_REQUEST_NOT_FOR_PLAYER",
        );
      }

      const existingResponses = await resultQueries.listProofRequestResponsesForRoom(room.id, client);
      if (
        existingResponses.some(
          (response) =>
            response.proof_request_id === proofRequest.id && response.responder_participant_id === responder.id,
        )
      ) {
        throw new AppError(
          "You have already sent proof for this request.",
          409,
          "RESULT_PROOF_REQUEST_ALREADY_RESPONDED",
        );
      }

      const evidence = normalizeEvidenceItems(input.evidence);
      const response = await resultQueries.createProofRequestResponse(
        {
          proofRequestId: proofRequest.id,
          resultClaimId: claim.id,
          responderParticipantId: responder.id,
          responderUserId: input.actor.id,
          note: input.note,
        },
        client,
      );
      for (const item of evidence) {
        await resultQueries.createEvidenceItem(
          {
            matchRoomId: room.id,
            resultClaimId: claim.id,
            proofRequestId: proofRequest.id,
            submittedByUserId: input.actor.id,
            participantId: responder.id,
            evidenceType: item.evidenceType,
            uri: item.uri,
            title: item.title,
            notes: item.notes,
            metadata: { proof_request_response_id: response.id },
          },
          client,
        );
      }

      const nextRespondedIds = new Set([
        ...existingResponses
          .filter((item) => item.proof_request_id === proofRequest.id)
          .map((item) => item.responder_participant_id),
        responder.id,
      ]);
      const allRequestedPlayersResponded = requestedParticipants.every((participant) =>
        nextRespondedIds.has(participant.id),
      );
      const updatedProofRequest = allRequestedPlayersResponded
        ? await resultQueries.updateProofRequestStatus(proofRequest.id, "responded", client)
        : proofRequest;

      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.result.proof_submitted",
          entityType: "result_proof_request",
          entityId: proofRequest.id,
          actorUserId: input.actor.id,
          payload: {
            result_claim_id: claim.id,
            proof_request_id: proofRequest.id,
            status: updatedProofRequest.status,
          },
        },
        client,
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.results.changed",
          entityType: "result_proof_request",
          entityId: proofRequest.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
          payload: {
            result_claim_id: claim.id,
            proof_request_id: proofRequest.id,
            status: updatedProofRequest.status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "result_claim.more_proof_submitted",
        actor: input.actor,
        message: "More result proof submitted.",
        metadata: {
          match_room_id: room.id,
          result_claim_id: claim.id,
          proof_request_id: proofRequest.id,
          response_id: response.id,
          evidence_count: evidence.length,
        },
      });
      return response;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  awardOverdueProofRequest: async (proofRequestId: string) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const reference = (
        await client.query("SELECT result_claim_id FROM match_result_proof_requests WHERE id=$1", [proofRequestId])
      ).rows[0];
      if (reference) await lockQualificationForDecision(reference.result_claim_id, client);
      const proofRequest = await resultQueries.findProofRequestForUpdate(proofRequestId, client);
      if (!proofRequest || proofRequest.status !== "pending") {
        await client.query("COMMIT");
        return null;
      }
      const dueAt = new Date(proofRequest.due_at).getTime();
      if (!Number.isFinite(dueAt) || dueAt > Date.now()) {
        await client.query("COMMIT");
        return null;
      }

      const claim = await resultQueries.findClaimForUpdate(proofRequest.result_claim_id, client);
      if (!claim || !["submitted", "opponent_disputed"].includes(claim.status)) {
        await resultQueries.updateProofRequestStatus(proofRequest.id, "overdue", client);
        await client.query("COMMIT");
        return null;
      }

      const room = await matchRoomQueries.findByIdForUpdate(proofRequest.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      const participants = await matchRoomQueries.listParticipants(room.id, client);
      const requestedParticipants = proofRequestTargetParticipants(participants, claim, proofRequest.target);
      const proofRequestResponses = await resultQueries.listProofRequestResponsesForRoom(room.id, client);
      const respondedIds = new Set(
        proofRequestResponses
          .filter((response) => response.proof_request_id === proofRequest.id)
          .map((response) => response.responder_participant_id),
      );
      const missedParticipants = requestedParticipants.filter((participant) => !respondedIds.has(participant.id));
      if (!missedParticipants.length) {
        const updated = await resultQueries.updateProofRequestStatus(proofRequest.id, "responded", client);
        await client.query("COMMIT");
        return updated;
      }

      const claimant =
        participants.find(
          (participant) =>
            participant.id === claim.claimant_participant_id && participant.participant_status === "joined",
        ) ?? null;
      const opponents = participants.filter(
        (participant) =>
          participant.participant_status === "joined" && participant.id !== claim.claimant_participant_id,
      );
      let winnerParticipant: MatchParticipant | null = null;
      if (proofRequest.target === "claimant") {
        winnerParticipant = opponents[0] ?? null;
      } else if (proofRequest.target === "opponent") {
        winnerParticipant = claimant;
      } else {
        const claimantMissed = claimant
          ? missedParticipants.some((participant) => participant.id === claimant.id)
          : false;
        const respondingOpponent = opponents.find((participant) => respondedIds.has(participant.id)) ?? null;
        const opponentMissed = opponents.some((participant) =>
          missedParticipants.some((missed) => missed.id === participant.id),
        );
        winnerParticipant = claimantMissed ? respondingOpponent : opponentMissed ? claimant : null;
      }

      const updatedProofRequest = await resultQueries.updateProofRequestStatus(proofRequest.id, "overdue", client);
      if (!winnerParticipant) {
        await realtimeEventService.emitForOperators(
          {
            eventType: "admin.queue.results.changed",
            entityType: "result_proof_request",
            entityId: proofRequest.id,
            matchRoomId: room.id,
            actorUserId: proofRequest.requested_by_user_id,
            payload: {
              result_claim_id: claim.id,
              proof_request_id: proofRequest.id,
              status: updatedProofRequest.status,
              needs_admin_decision: true,
            },
          },
          client,
        );
        await client.query("COMMIT");
        return updatedProofRequest;
      }

      const evidenceItems = (await resultQueries.listEvidenceForRoom(room.id, client)).filter(
        (item) => item.result_claim_id === claim.id,
      );
      const resultResponses = (await resultQueries.listResponsesForRoom(room.id, client)).filter(
        (response) => response.result_claim_id === claim.id,
      );
      const proofRequests = (await resultQueries.listProofRequestsForRoom(room.id, client)).filter(
        (request) => request.result_claim_id === claim.id,
      );
      const decision: ResultReviewDecision = "proof_request_timeout_awarded";
      const review = await resultQueries.createReview(
        {
          resultClaimId: claim.id,
          decision,
          winnerParticipantId: winnerParticipant.id,
          actorUserId: proofRequest.requested_by_user_id,
          note: "Winner awarded after a requested proof deadline was missed.",
          metadata: {
            ...buildResultReviewMetadata({
              decision,
              claim,
              evidenceItems,
              responses: resultResponses,
              proofRequests,
              proofRequestResponses,
              awardedWinnerParticipantId: winnerParticipant.id,
            }),
            proof_request_id: proofRequest.id,
            missed_participant_ids: missedParticipants.map((participant) => participant.id),
            awarded_winner_participant_id: winnerParticipant.id,
          },
        },
        client,
      );
      const updatedClaim = await resultQueries.approveClaimWithWinner(
        {
          claimId: claim.id,
          winnerParticipantId: winnerParticipant.id,
          winnerUserId: winnerParticipant.user_id,
          resolvedByUserId: proofRequest.requested_by_user_id,
          resolutionNote: "Winner awarded after a requested proof deadline was missed.",
          metadata: {
            award_reason: "proof_request_timeout_awarded",
            proof_request_id: proofRequest.id,
            original_claimed_winner_participant_id: claim.claimed_winner_participant_id,
          },
        },
        client,
      );
      await transitionRoomIfNeeded(
        room,
        "settlement_pending",
        proofRequest.requested_by_user_id,
        "result_review_proof_request_timeout_awarded",
        {
          result_claim_id: claim.id,
          review_id: review.id,
          proof_request_id: proofRequest.id,
          winner_participant_id: winnerParticipant.id,
        },
        client,
      );
      // SURGE_E2_PROOF_TIMEOUT: a saved-proof adjudication is also a valid resolution path.
      await surgeQualificationService.applyReviewDecision(
        {
          resultClaimId: claim.id,
          decision,
          actorUserId: proofRequest.requested_by_user_id,
        },
        client,
      );
      await tournamentService.applyApprovedMatchResult(
        {
          matchRoomId: room.id,
          winnerParticipantId: winnerParticipant.id,
          participants,
          actorUserId: proofRequest.requested_by_user_id,
          resultClaimId: claim.id,
          scoreSummary: claim.score_summary ?? undefined,
        },
        client,
      );
      await settlementService.autoReserveApprovedSettlement(
        {
          matchRoomId: room.id,
          resultClaimId: claim.id,
          actorUserId: proofRequest.requested_by_user_id,
          metadata: {
            settlement_basis: decision,
            result_review_id: review.id,
            award_reason: "proof_request_timeout_awarded",
            proof_request_id: proofRequest.id,
          },
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.result.reviewed.proof_request_timeout_awarded",
          entityType: "result_claim",
          entityId: updatedClaim.id,
          actorUserId: proofRequest.requested_by_user_id,
          payload: {
            decision,
            status: updatedClaim.status,
            proof_request_id: proofRequest.id,
            winner_participant_id: winnerParticipant.id,
          },
        },
        client,
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.results.changed",
          entityType: "result_claim",
          entityId: updatedClaim.id,
          matchRoomId: room.id,
          actorUserId: proofRequest.requested_by_user_id,
          payload: {
            status: updatedClaim.status,
            decision,
            proof_request_id: proofRequest.id,
          },
        },
        client,
      );
      const notice = reviewNotificationCopy(decision);
      for (const userId of [
        ...new Set(
          participants
            .filter((participant) => participant.participant_status === "joined")
            .map((participant) => participant.user_id),
        ),
      ]) {
        await createNotificationAndRealtime(
          {
            userId,
            actorUserId: proofRequest.requested_by_user_id,
            title: notice.title,
            body: notice.body,
            actionUrl: resultActionUrl(room.id),
            notificationType: `match_result_review_${decision}`,
            matchRoomId: room.id,
            metadata: {
              result_claim_id: claim.id,
              review_id: review.id,
              decision,
              proof_request_id: proofRequest.id,
              award_reason: "proof_request_timeout_awarded",
            },
          },
          client,
        );
      }

      await client.query("COMMIT");
      await securityEventService.record({
        event: "result_claim.reviewed.proof_request_timeout_awarded",
        actor: {
          id: proofRequest.requested_by_user_id,
          role: "moderator",
          status: "active",
        },
        message: "Result awarded after requested proof deadline was missed.",
        metadata: {
          match_room_id: room.id,
          result_claim_id: claim.id,
          proof_request_id: proofRequest.id,
          winner_participant_id: winnerParticipant.id,
        },
      });
      return updatedProofRequest;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  listResultQueue: async (status?: ResultClaimStatus, limit?: number) => resultQueries.listClaims(status, limit),

  sendSubmittedClaimResponseReminder: async (claimId: string) => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      const claim = await resultQueries.findClaimForUpdate(claimId, client);
      if (!claim || claim.status !== "submitted" || claim.opponent_response_reminder_sent_at) {
        await client.query("COMMIT");
        return claim;
      }

      const dueAt = claim.opponent_response_due_at ? new Date(claim.opponent_response_due_at).getTime() : Number.NaN;
      if (!Number.isFinite(dueAt) || dueAt <= Date.now()) {
        await client.query("COMMIT");
        return claim;
      }

      const room = await matchRoomQueries.findByIdForUpdate(claim.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      const participants = await matchRoomQueries.listParticipants(room.id, client);
      const updatedClaim = await resultQueries.markOpponentResponseReminderSent(claim.id, client);
      for (const opponent of opponentParticipants(participants, claim)) {
        const notification = await createNotificationAndRealtime(
          {
            userId: opponent.user_id,
            title: "Result response due soon",
            body: `A match result in ${room.title ?? room.room_code} still needs your response by ${responseDueLabel(claim.opponent_response_due_at)}. Agree if it is correct, or dispute it if proof needs review.`,
            actionUrl: resultResponseActionUrl(room.id),
            notificationType: "match_result_response_reminder",
            matchRoomId: room.id,
            metadata: {
              result_claim_id: claim.id,
              opponent_response_due_at: claim.opponent_response_due_at,
            },
          },
          client,
        );
        emailNotifications.push(notification);
      }

      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      return updatedClaim;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  markSubmittedClaimOverdue: async (claimId: string) => {
    const claim = await resultQueries.findClaimById(claimId);
    if (!claim || claim.status !== "submitted") return null;

    const dueAt = claim.opponent_response_due_at ? new Date(claim.opponent_response_due_at).getTime() : Number.NaN;
    if (!Number.isFinite(dueAt) || dueAt > Date.now()) {
      return claim;
    }

    try {
      return await resultReviewService.reviewClaim({
        claimId,
        actor: AUTOMATED_RESULT_ACTOR,
        decision: "opponent_timeout_awarded",
        note: AUTOMATED_NO_RESPONSE_NOTE,
      });
    } catch (error) {
      if (
        error instanceof AppError &&
        ["RESULT_CLAIM_RESOLVED", "RESULT_CLAIM_RESPONSE_WINDOW_ACTIVE"].includes(error.code)
      ) {
        return resultQueries.findClaimById(claimId);
      }
      throw error;
    }
  },

  sweepOverdueSubmittedClaims: async (limit = 25) => {
    const dueClaims = await resultQueries.listDueSubmittedClaims(limit);
    let marked = 0;
    for (const claim of dueClaims) {
      const updatedClaim = await resultReviewService.markSubmittedClaimOverdue(claim.id);
      if (updatedClaim?.status === "admin_approved") marked += 1;
    }
    return { checked: dueClaims.length, marked };
  },

  reviewClaim: async (input: ReviewClaimInput) => {
    if (!isOperator(input.actor))
      throw new AppError("Only a result reviewer can adjudicate a claim.", 403, "RESULT_REVIEW_FORBIDDEN");
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await lockQualificationForDecision(input.claimId, client);
      const claim = await resultQueries.findClaimForUpdate(input.claimId, client);
      if (!claim) throw new AppError("Result claim was not found.", 404, "RESULT_CLAIM_NOT_FOUND");
      const previous = (
        await client.query(
          "SELECT decision FROM match_result_reviews WHERE result_claim_id=$1 ORDER BY created_at DESC LIMIT 1",
          [claim.id],
        )
      ).rows[0];
      if (
        previous?.decision === savedReviewDecision(input.decision) &&
        (["admin_approved", "admin_rejected"].includes(claim.status) || input.decision === "mark_disputed")
      ) {
        await client.query("COMMIT");
        return claim;
      }
      if (!["submitted", "opponent_agreed", "opponent_disputed"].includes(claim.status)) {
        throw new AppError("This result claim has already been resolved.", 409, "RESULT_CLAIM_RESOLVED");
      }
      assertClaimCanBeReviewed(claim, input.decision);
      const decisionToRecord = savedReviewDecision(input.decision);

      const room = await matchRoomQueries.findByIdForUpdate(claim.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      let reviewClaimSnapshot = claim;
      if (isTimeoutAwardDecision(input.decision) && !claim.opponent_response_overdue_at) {
        reviewClaimSnapshot = await resultQueries.markOpponentResponseOverdue(claim.id, client);
      }
      const participants = await matchRoomQueries.listParticipants(room.id, client);
      await ensureParticipantUsersExist(participants, input.actor, client);
      const reviewWinnerParticipant = isWinnerApprovalDecision(input.decision)
        ? resolveReviewWinnerParticipant(participants, claim, input.decision)
        : null;
      const evidenceItems = (await resultQueries.listEvidenceForRoom(room.id, client)).filter(
        (item) => item.result_claim_id === claim.id,
      );
      const resultResponses = (await resultQueries.listResponsesForRoom(room.id, client)).filter(
        (response) => response.result_claim_id === claim.id,
      );
      const proofRequests = (await resultQueries.listProofRequestsForRoom(room.id, client)).filter(
        (request) => request.result_claim_id === claim.id,
      );
      const proofRequestResponses = (await resultQueries.listProofRequestResponsesForRoom(room.id, client)).filter(
        (response) => response.result_claim_id === claim.id,
      );

      const statusByDecision: Record<ResultReviewDecision, ResultClaimStatus> = {
        approve_claim: "admin_approved",
        approve_disputed_claim: "admin_approved",
        award_opponent_after_dispute_review: "admin_approved",
        approve_no_response: "admin_approved",
        opponent_timeout_awarded: "admin_approved",
        proof_request_timeout_awarded: "admin_approved",
        reject_claim: "admin_rejected",
        mark_disputed: "opponent_disputed",
        void_match: "admin_rejected",
      };
      const roomStatusByDecision: Record<ResultReviewDecision, MatchRoomStatus> = {
        approve_claim: "settlement_pending",
        approve_disputed_claim: "settlement_pending",
        award_opponent_after_dispute_review: "settlement_pending",
        approve_no_response: "settlement_pending",
        opponent_timeout_awarded: "settlement_pending",
        proof_request_timeout_awarded: "settlement_pending",
        reject_claim: "under_review",
        mark_disputed: "disputed",
        void_match: "voided",
      };

      const reviewMetadata = {
        ...buildResultReviewMetadata({
          decision: input.decision,
          claim: reviewClaimSnapshot,
          evidenceItems,
          responses: resultResponses,
          proofRequests,
          proofRequestResponses,
          awardedWinnerParticipantId: reviewWinnerParticipant?.id,
        }),
        review_source: reviewSource(input.actor),
      };

      const review = await resultQueries.createReview(
        {
          resultClaimId: claim.id,
          decision: decisionToRecord,
          winnerParticipantId: reviewWinnerParticipant?.id,
          actorUserId: input.actor.id,
          note: input.note,
          metadata: reviewMetadata,
        },
        client,
      );

      const updatedClaim = reviewWinnerParticipant
        ? await resultQueries.approveClaimWithWinner(
            {
              claimId: claim.id,
              winnerParticipantId: reviewWinnerParticipant.id,
              winnerUserId: reviewWinnerParticipant.user_id,
              resolvedByUserId: input.actor.id,
              resolutionNote: input.note,
              metadata: {
                award_reason: awardReason(decisionToRecord),
                review_source: reviewSource(input.actor),
                original_claimed_winner_participant_id: claim.claimed_winner_participant_id,
                awarded_winner_participant_id: reviewWinnerParticipant.id,
              },
            },
            client,
          )
        : await resultQueries.updateClaimStatus(
            claim.id,
            statusByDecision[input.decision],
            client,
            input.actor.id,
            input.note,
          );
      await transitionRoomIfNeeded(
        room,
        roomStatusByDecision[input.decision],
        input.actor.id,
        `result_review_${decisionToRecord}`,
        {
          result_claim_id: claim.id,
          review_id: review.id,
          review_source: reviewSource(input.actor),
          winner_participant_id: reviewWinnerParticipant?.id,
        },
        client,
      );
      // SURGE_E2_ADJUDICATION: dispute/no-response review can qualify; reject/void revokes.
      await surgeQualificationService.applyReviewDecision(
        {
          resultClaimId: claim.id,
          decision: decisionToRecord,
          actorUserId: input.actor.id,
        },
        client,
      );

      if (reviewWinnerParticipant) {
        await tournamentService.applyApprovedMatchResult(
          {
            matchRoomId: room.id,
            winnerParticipantId: reviewWinnerParticipant.id,
            participants,
            actorUserId: input.actor.id,
            resultClaimId: claim.id,
            scoreSummary: claim.score_summary ?? undefined,
          },
          client,
        );
        await settlementService.autoReserveApprovedSettlement(
          {
            matchRoomId: room.id,
            resultClaimId: claim.id,
            actorUserId: input.actor.id,
            metadata: {
              settlement_basis: decisionToRecord,
              result_review_id: review.id,
              award_reason: awardReason(decisionToRecord),
              review_source: reviewSource(input.actor),
              original_claimed_winner_participant_id: claim.claimed_winner_participant_id,
              awarded_winner_participant_id: reviewWinnerParticipant.id,
              opponent_response_due_at: reviewClaimSnapshot.opponent_response_due_at,
              opponent_response_reminder_sent_at: reviewClaimSnapshot.opponent_response_reminder_sent_at,
              opponent_response_overdue_at: reviewClaimSnapshot.opponent_response_overdue_at,
            },
          },
          client,
        );
      }
      if (input.decision === "void_match") {
        await settlementService.autoReserveVoidRefunds(
          {
            matchRoomId: room.id,
            actorUserId: input.actor.id,
            reason: "Match closed without a winner after result review.",
            metadata: {
              refund_basis: "match_voided_no_winner",
              void_reason: "mutual_no_winner",
              result_claim_id: claim.id,
              result_review_id: review.id,
              player_response_count: resultResponses.length,
              evidence_item_count: evidenceItems.length,
            },
          },
          client,
        );
      }
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: `match.result.reviewed.${decisionToRecord}`,
          entityType: "result_claim",
          entityId: updatedClaim.id,
          actorUserId: input.actor.id,
          payload: {
            decision: decisionToRecord,
            status: updatedClaim.status,
            winner_participant_id: reviewWinnerParticipant?.id,
          },
        },
        client,
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.results.changed",
          entityType: "result_claim",
          entityId: updatedClaim.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
          payload: {
            status: updatedClaim.status,
            decision: decisionToRecord,
            winner_participant_id: reviewWinnerParticipant?.id,
          },
        },
        client,
      );
      const reviewNotice = reviewNotificationCopy(decisionToRecord);
      for (const userId of [
        ...new Set(
          participants
            .filter((participant) => participant.participant_status === "joined")
            .map((participant) => participant.user_id),
        ),
      ]) {
        await createNotificationAndRealtime(
          {
            userId,
            actorUserId: input.actor.id,
            title: reviewNotice.title,
            body: reviewNotice.body,
            actionUrl: resultActionUrl(room.id),
            notificationType: `match_result_review_${decisionToRecord}`,
            matchRoomId: room.id,
            metadata: {
              result_claim_id: claim.id,
              review_id: review.id,
              decision: decisionToRecord,
              award_reason: awardReason(decisionToRecord),
              review_source: reviewSource(input.actor),
              winner_participant_id: reviewWinnerParticipant?.id,
              refund_basis: decisionToRecord === "void_match" ? "match_voided_no_winner" : undefined,
            },
          },
          client,
        );
      }

      await client.query("COMMIT");
      await securityEventService.record({
        event: `result_claim.reviewed.${decisionToRecord}`,
        actor: input.actor,
        message: "Result claim reviewed.",
        metadata: {
          match_room_id: room.id,
          result_claim_id: claim.id,
          decision: decisionToRecord,
          review_source: reviewSource(input.actor),
          winner_participant_id: reviewWinnerParticipant?.id,
        },
      });

      return updatedClaim;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
};
