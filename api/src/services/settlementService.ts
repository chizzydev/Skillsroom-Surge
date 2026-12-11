import { dbPool } from "../config/db.js";
import { fundingQueries } from "../db/queries/fundingQueries.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import { resultQueries } from "../db/queries/resultQueries.js";
import { settlementQueries } from "../db/queries/settlementQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type {
  ManualFundingSubmission,
  MatchParticipant,
  MatchResultClaim,
  MatchRoom,
  MatchRoomStatus,
  PayoutStatus,
  PlayerPayoutProfile,
  RefundStatus,
  SettlementStatus,
} from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";
import { assertMatchTransition, listAllowedMatchTransitions } from "./matchStateMachine.js";
import { ledgerService } from "./ledgerService.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";
import { walletService } from "./walletService.js";

type ReserveSettlementInput = {
  matchRoomId: string;
  actor: AuthenticatedUser;
  notes?: string;
};

type CompletePayoutInput = {
  payoutId: string;
  actor: AuthenticatedUser;
  payoutReference?: string;
  completionProofUrl: string;
};

type ReserveRefundsInput = {
  matchRoomId: string;
  actor: AuthenticatedUser;
  reason: string;
  metadata?: Record<string, unknown>;
};

type CompleteRefundInput = {
  refundId: string;
  actor: AuthenticatedUser;
  refundReference?: string;
  completionProofUrl: string;
};

type UpdateInstructionInput = {
  recipientName?: string;
  bankName?: string;
  accountNumber?: string;
  bankCode?: string;
  payoutNote?: string;
  useFallback?: boolean;
};

type InstructionSnapshot = {
  recipientName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  accountNumberMasked: string | null;
  bankCode: string | null;
  payoutNote: string | null;
  instructionStatus: "ready" | "missing";
};

type DatabaseLikeError = Error & {
  code?: string;
  constraint?: string;
  detail?: string;
};

function settlementStageError(code: string, stage: string, error: unknown) {
  const dbError = error as DatabaseLikeError | null;
  const suffix = dbError?.code ? ` (${dbError.code})` : "";
  return new AppError(
    `${code} failed while ${stage}${suffix}.`,
    500,
    code === "PAYOUT_COMPLETION_FAILED" ? code : "REFUND_COMPLETION_FAILED",
  );
}

async function transitionRoomIfAllowed(
  room: MatchRoom,
  nextStatus: MatchRoomStatus,
  actorUserId: string,
  reason: string,
  metadata: Record<string, unknown>,
  client: Queryable,
) {
  if (room.status === nextStatus) return room;
  if (!listAllowedMatchTransitions(room.status).includes(nextStatus)) return room;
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

function approvedParticipants(participants: MatchParticipant[]) {
  return participants.filter(
    (participant) => participant.participant_status === "joined" && participant.funding_status === "approved",
  );
}

function calculateCommission(grossPoolMinor: number, commissionBps: number) {
  return Math.floor((grossPoolMinor * commissionBps) / 10_000);
}

function snapshotPayoutProfile(profile: PlayerPayoutProfile | null | undefined): InstructionSnapshot {
  if (!profile) {
    return {
      recipientName: null,
      bankName: null,
      accountNumber: null,
      accountNumberMasked: null,
      bankCode: null,
      payoutNote: null,
      instructionStatus: "missing" as const,
    };
  }

  return {
    recipientName: profile.recipient_name,
    bankName: profile.bank_name,
    accountNumber: profile.account_number,
    accountNumberMasked: profile.account_number_masked,
    bankCode: profile.bank_code,
    payoutNote: profile.payout_note,
    instructionStatus: "ready" as const,
  };
}

function snapshotFundingSubmission(submission: ManualFundingSubmission | null | undefined): InstructionSnapshot {
  if (!submission?.payout_recipient_name || !submission.payout_bank_name || !submission.payout_account_number) {
    return {
      recipientName: null,
      bankName: null,
      accountNumber: null,
      accountNumberMasked: null,
      bankCode: null,
      payoutNote: null,
      instructionStatus: "missing",
    };
  }

  return {
    recipientName: submission.payout_recipient_name,
    bankName: submission.payout_bank_name,
    accountNumber: submission.payout_account_number,
    accountNumberMasked: submission.payout_account_number_masked ?? null,
    bankCode: submission.payout_bank_code ?? null,
    payoutNote: submission.payout_note ?? null,
    instructionStatus: "ready",
  };
}

function maskAccountNumber(accountNumber: string) {
  const digits = accountNumber.replace(/\s+/g, "");
  if (digits.length <= 4) return digits;
  return `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

function snapshotManualInstructions(
  input: Required<Pick<UpdateInstructionInput, "recipientName" | "bankName" | "accountNumber">> &
    Pick<UpdateInstructionInput, "bankCode" | "payoutNote">,
): InstructionSnapshot {
  const accountNumber = input.accountNumber.replace(/\s+/g, "");
  return {
    recipientName: input.recipientName.trim(),
    bankName: input.bankName.trim(),
    accountNumber,
    accountNumberMasked: maskAccountNumber(accountNumber),
    bankCode: input.bankCode?.trim() || null,
    payoutNote: input.payoutNote?.trim() || null,
    instructionStatus: "ready",
  };
}

async function resolveInstructionSnapshot(
  participant: MatchParticipant,
  client: Queryable,
): Promise<InstructionSnapshot> {
  const latestApprovedSubmission = await fundingQueries.findLatestApprovedSubmissionForParticipant(
    participant.id,
    client,
  );
  const fundingSnapshot = snapshotFundingSubmission(latestApprovedSubmission);
  if (fundingSnapshot.instructionStatus === "ready") {
    return fundingSnapshot;
  }

  const payoutProfile = await profileQueries.findPayoutProfileByUserId(participant.user_id, client);
  return snapshotPayoutProfile(payoutProfile);
}

async function resolveUpdatedInstructionSnapshot(
  participant: MatchParticipant,
  input: UpdateInstructionInput,
  client: Queryable,
): Promise<InstructionSnapshot> {
  if (input.useFallback) {
    const snapshot = await resolveInstructionSnapshot(participant, client);
    if (snapshot.instructionStatus !== "ready") {
      throw new AppError(
        "No saved payout instructions were found on the latest approved funding submission or player payout profile.",
        409,
        "PAYOUT_INSTRUCTIONS_NOT_FOUND",
      );
    }
    return snapshot;
  }

  if (!input.recipientName || !input.bankName || !input.accountNumber) {
    throw new AppError(
      "Recipient name, bank name, and account number are required when saving payout instructions.",
      400,
      "PAYOUT_INSTRUCTIONS_INCOMPLETE",
    );
  }

  return snapshotManualInstructions({
    recipientName: input.recipientName,
    bankName: input.bankName,
    accountNumber: input.accountNumber,
    bankCode: input.bankCode,
    payoutNote: input.payoutNote,
  });
}

async function notifySettlementQueued(
  input: {
    userId: string;
    actorUserId: string;
    matchRoomId: string;
    roomCode: string;
    roomTitle: string | null;
    notificationType: "match_payout_queued" | "match_refund_queued";
    title: string;
    body: string;
    metadata: Record<string, unknown>;
  },
  client: Queryable,
) {
  const notification = await communityQueries.createNotification(
    {
      userId: input.userId,
      actorUserId: input.actorUserId,
      title: input.title,
      body: input.body,
      actionUrl: `/profile?sections=full#settlement-history`,
      notificationType: input.notificationType,
      matchRoomId: input.matchRoomId,
      metadata: {
        room_code: input.roomCode,
        room_title: input.roomTitle,
        ...input.metadata,
      },
    },
    client,
  );
  await realtimeEventService.emitNotificationCreated(notification, input.actorUserId, undefined, client);
}

async function reserveSettlementInTransaction(
  input: {
    room: MatchRoom;
    approvedClaim: MatchResultClaim;
    actorUserId: string;
    notes?: string;
    metadata?: Record<string, unknown>;
  },
  client: Queryable,
) {
  if (input.room.entry_amount_minor === 0) {
    const completed = await matchRoomQueries.updateStatus(input.room.id, "completed", client);
    await matchRoomQueries.createStateEvent(
      {
        matchRoomId: input.room.id,
        fromStatus: input.room.status,
        toStatus: "completed",
        actorUserId: input.actorUserId,
        reason: "zero_entry_result_resolved",
        metadata: {
          result_claim_id: input.approvedClaim.id,
          funding_mode: "not_required",
        },
      },
      client,
    );
    return { settlement: null, payout: null, room: completed };
  }
  const existing = await settlementQueries.findSettlementByRoom(input.room.id, client);
  if (existing) {
    throw new AppError("Settlement has already been reserved for this room.", 409, "SETTLEMENT_ALREADY_RESERVED");
  }

  const participants = await matchRoomQueries.listParticipants(input.room.id, client);
  const fundedParticipants = approvedParticipants(participants);
  if (fundedParticipants.length !== input.room.max_participants) {
    throw new AppError("All participants must have approved funding before settlement.", 409, "ROOM_NOT_FULLY_FUNDED");
  }

  const winner = fundedParticipants.find(
    (participant) => participant.id === input.approvedClaim.claimed_winner_participant_id,
  );
  if (!winner) throw new AppError("Approved winner is not a funded participant.", 409, "WINNER_NOT_FUNDED");

  const grossPoolMinor = input.room.entry_amount_minor * fundedParticipants.length;
  const commissionMinor = calculateCommission(grossPoolMinor, input.room.commission_bps);
  const payoutMinor = grossPoolMinor - commissionMinor;
  const payoutSnapshot = await resolveInstructionSnapshot(winner, client);

  let settlement = await settlementQueries.createSettlement(
    {
      matchRoomId: input.room.id,
      resultClaimId: input.approvedClaim.id,
      winnerParticipantId: winner.id,
      winnerUserId: winner.user_id,
      currency: input.room.currency,
      grossPoolMinor,
      commissionBps: input.room.commission_bps,
      commissionMinor,
      payoutMinor,
      reservedByUserId: input.actorUserId,
      notes: input.notes,
      metadata: input.metadata,
    },
    client,
  );

  let payout = await settlementQueries.createPayout(
    {
      settlementId: settlement.id,
      matchRoomId: input.room.id,
      participantId: winner.id,
      userId: winner.user_id,
      currency: input.room.currency,
      amountMinor: payoutMinor,
      queuedByUserId: input.actorUserId,
      recipientName: payoutSnapshot.recipientName,
      bankName: payoutSnapshot.bankName,
      accountNumber: payoutSnapshot.accountNumber,
      accountNumberMasked: payoutSnapshot.accountNumberMasked,
      bankCode: payoutSnapshot.bankCode,
      payoutNote: payoutSnapshot.payoutNote,
      instructionStatus: payoutSnapshot.instructionStatus,
    },
    client,
  );

  await ledgerService.appendBalancedTransaction(
    [
      {
        matchRoomId: input.room.id,
        participantId: null,
        userId: null,
        entryType: "settlement_reserved",
        direction: "debit",
        accountType: "match_escrow",
        currency: input.room.currency,
        amountMinor: grossPoolMinor,
        sourceType: "match_settlement",
        sourceId: settlement.id,
        createdByUserId: input.actorUserId,
      },
      {
        matchRoomId: input.room.id,
        participantId: winner.id,
        userId: winner.user_id,
        entryType: "settlement_reserved",
        direction: "credit",
        accountType: "player_receivable",
        currency: input.room.currency,
        amountMinor: payoutMinor,
        sourceType: "match_payout",
        sourceId: payout.id,
        createdByUserId: input.actorUserId,
      },
      {
        matchRoomId: input.room.id,
        participantId: null,
        userId: null,
        entryType: "commission_reserved",
        direction: "credit",
        accountType: "commission_revenue",
        currency: input.room.currency,
        amountMinor: commissionMinor,
        sourceType: "match_settlement",
        sourceId: settlement.id,
        createdByUserId: input.actorUserId,
      },
    ],
    client,
  );

  const winningsLedgerEntries = await walletService.creditWinnings(
    {
      userId: winner.user_id,
      amountMinor: payoutMinor,
      currency: input.room.currency,
      sourceType: "match_settlement",
      sourceId: settlement.id,
      actorUserId: input.actorUserId,
      metadata: {
        match_room_id: input.room.id,
        result_claim_id: input.approvedClaim.id,
        payout_id: payout.id,
        gross_pool_minor: grossPoolMinor,
        commission_minor: commissionMinor,
      },
    },
    client,
  );
  const winningsTransactionId = winningsLedgerEntries[0]?.transaction_id;

  await ledgerService.appendBalancedTransaction(
    [
      {
        matchRoomId: input.room.id,
        participantId: winner.id,
        userId: winner.user_id,
        entryType: "manual_payout_completed",
        direction: "debit",
        accountType: "player_receivable",
        currency: input.room.currency,
        amountMinor: payoutMinor,
        sourceType: "match_payout",
        sourceId: payout.id,
        createdByUserId: input.actorUserId,
        metadata: {
          wallet_ledger_transaction_id: winningsTransactionId,
          settled_to: "wallet_winnings",
        },
      },
      {
        matchRoomId: input.room.id,
        participantId: winner.id,
        userId: winner.user_id,
        entryType: "manual_payout_completed",
        direction: "credit",
        accountType: "platform_cash",
        currency: input.room.currency,
        amountMinor: payoutMinor,
        sourceType: "match_payout",
        sourceId: payout.id,
        createdByUserId: input.actorUserId,
        metadata: {
          wallet_ledger_transaction_id: winningsTransactionId,
          settled_to: "wallet_winnings",
        },
      },
    ],
    client,
  );

  payout = await settlementQueries.updatePayoutStatus(
    payout.id,
    "completed",
    input.actorUserId,
    winningsTransactionId ? `WALLET-${winningsTransactionId}` : "WALLET-WINNINGS",
    winningsTransactionId ? `wallet://winnings/${winningsTransactionId}` : "wallet://winnings",
    client,
  );
  settlement = await settlementQueries.updateSettlementStatus(settlement.id, "completed", input.actorUserId, client);
  await transitionRoomIfAllowed(
    input.room,
    "completed",
    input.actorUserId,
    "winner_credited_to_wallet",
    {
      settlement_id: settlement.id,
      payout_id: payout.id,
      wallet_ledger_transaction_id: winningsTransactionId,
    },
    client,
  );

  await realtimeEventService.emitMatchRoomEvent(
    input.room.id,
    {
      eventType: "match.settlement.reserved",
      entityType: "match_settlement",
      entityId: settlement.id,
      actorUserId: input.actorUserId,
      payload: {
        payout_id: payout.id,
        payout_minor: payout.amount_minor,
        commission_minor: commissionMinor,
        instruction_status: payout.instruction_status,
        settled_to: "wallet_winnings",
      },
    },
    client,
  );
  await realtimeEventService.emitForOperators(
    {
      eventType: "admin.queue.settlements.changed",
      entityType: "match_payout",
      entityId: payout.id,
      matchRoomId: input.room.id,
      actorUserId: input.actorUserId,
      payload: {
        status: payout.status,
        amount_minor: payout.amount_minor,
        instruction_status: payout.instruction_status,
        settled_to: "wallet_winnings",
      },
    },
    client,
  );

  await notifySettlementQueued(
    {
      userId: winner.user_id,
      actorUserId: input.actorUserId,
      matchRoomId: input.room.id,
      roomCode: input.room.room_code,
      roomTitle: input.room.title,
      notificationType: "match_payout_queued",
      title: "Winner payout queued",
      body: `${input.room.title || input.room.room_code}: your winnings have been added to your Skillsroom balance.`,
      metadata: {
        settlement_id: settlement.id,
        payout_id: payout.id,
        amount_minor: payout.amount_minor,
        currency: payout.currency,
        instruction_status: payout.instruction_status,
        settled_to: "wallet_winnings",
        wallet_ledger_transaction_id: winningsTransactionId,
      },
    },
    client,
  );

  return { settlement, payout };
}

async function reconcilePendingSettlements() {
  const candidates = await settlementQueries.listAutoReserveCandidates();
  for (const candidate of candidates) {
    if (!candidate.resolved_by_user_id) continue;

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const room = await matchRoomQueries.findByIdForUpdate(candidate.match_room_id, client);
      const claim = await resultQueries.findClaimForUpdate(candidate.result_claim_id, client);
      if (!room || !claim || room.status !== "settlement_pending" || claim.status !== "admin_approved") {
        await client.query("ROLLBACK");
        continue;
      }

      const existing = await settlementQueries.findSettlementByRoom(room.id, client);
      if (!existing) {
        await reserveSettlementInTransaction(
          {
            room,
            approvedClaim: claim,
            actorUserId: candidate.resolved_by_user_id,
          },
          client,
        );
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof AppError && error.code === "SETTLEMENT_ALREADY_RESERVED") continue;
      throw error;
    } finally {
      client.release();
    }
  }
}

async function reserveRefundsInTransaction(
  input: {
    room: MatchRoom;
    actorUserId: string;
    reason: string;
    metadata?: Record<string, unknown>;
  },
  client: Queryable,
) {
  if (input.room.entry_amount_minor === 0) return [];
  const existingRefunds = await settlementQueries.listRefundsForRoom(input.room.id, client);
  if (existingRefunds.length) return existingRefunds;

  const participants = approvedParticipants(await matchRoomQueries.listParticipants(input.room.id, client));
  if (!participants.length) throw new AppError("No approved funding exists to refund.", 409, "NO_APPROVED_FUNDING");

  const refunds = [];
  for (const participant of participants) {
    const refundSnapshot = await resolveInstructionSnapshot(participant, client);
    const refund = await settlementQueries.createRefund(
      {
        matchRoomId: input.room.id,
        participantId: participant.id,
        userId: participant.user_id,
        currency: input.room.currency,
        amountMinor: input.room.entry_amount_minor,
        reason: input.reason,
        queuedByUserId: input.actorUserId,
        recipientName: refundSnapshot.recipientName,
        bankName: refundSnapshot.bankName,
        accountNumber: refundSnapshot.accountNumber,
        accountNumberMasked: refundSnapshot.accountNumberMasked,
        bankCode: refundSnapshot.bankCode,
        payoutNote: refundSnapshot.payoutNote,
        instructionStatus: refundSnapshot.instructionStatus,
        metadata: input.metadata,
      },
      client,
    );
    refunds.push(refund);
  }

  await ledgerService.appendBalancedTransaction(
    [
      {
        matchRoomId: input.room.id,
        participantId: null,
        userId: null,
        entryType: "refund_reserved",
        direction: "debit",
        accountType: "match_escrow",
        currency: input.room.currency,
        amountMinor: input.room.entry_amount_minor * refunds.length,
        sourceType: "match_room",
        sourceId: input.room.id,
        createdByUserId: input.actorUserId,
      },
      ...refunds.map((refund) => ({
        matchRoomId: input.room.id,
        participantId: refund.participant_id,
        userId: refund.user_id,
        entryType: "refund_reserved" as const,
        direction: "credit" as const,
        accountType: "refund_liability" as const,
        currency: input.room.currency,
        amountMinor: refund.amount_minor,
        sourceType: "match_refund",
        sourceId: refund.id,
        createdByUserId: input.actorUserId,
      })),
    ],
    client,
  );
  await realtimeEventService.emitMatchRoomEvent(
    input.room.id,
    {
      eventType: "match.refunds.reserved",
      entityType: "match_room",
      entityId: input.room.id,
      actorUserId: input.actorUserId,
      payload: {
        refund_count: refunds.length,
        refund_minor_total: input.room.entry_amount_minor * refunds.length,
        refund_basis: input.metadata?.refund_basis ?? null,
      },
    },
    client,
  );
  for (const refund of refunds) {
    await realtimeEventService.emitForOperators(
      {
        eventType: "admin.queue.refunds.changed",
        entityType: "match_refund",
        entityId: refund.id,
        matchRoomId: input.room.id,
        actorUserId: input.actorUserId,
        payload: {
          status: refund.status,
          amount_minor: refund.amount_minor,
          instruction_status: refund.instruction_status,
        },
      },
      client,
    );
    await notifySettlementQueued(
      {
        userId: refund.user_id,
        actorUserId: input.actorUserId,
        matchRoomId: input.room.id,
        roomCode: input.room.room_code,
        roomTitle: input.room.title,
        notificationType: "match_refund_queued",
        title: "Refund queued",
        body:
          refund.instruction_status === "ready" && input.metadata?.refund_basis === "match_voided_no_winner"
            ? `${input.room.title || input.room.room_code}: entries are being returned after the match was closed without a winner.`
            : refund.instruction_status === "ready"
              ? `${input.room.title || input.room.room_code}: your refund has been queued for manual settlement.`
              : `${input.room.title || input.room.room_code}: your refund is queued, but your payout instructions still need attention.`,
        metadata: {
          refund_id: refund.id,
          amount_minor: refund.amount_minor,
          currency: refund.currency,
          reason: input.reason,
          instruction_status: refund.instruction_status,
          ...input.metadata,
        },
      },
      client,
    );
  }

  return refunds;
}

export const settlementService = {
  reserveSettlement: async (input: ReserveSettlementInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status,
        },
        client,
      );

      const room = await matchRoomQueries.findByIdForUpdate(input.matchRoomId, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      if (room.status !== "settlement_pending") {
        throw new AppError(
          "Room must be settlement pending before payout reservation.",
          409,
          "ROOM_NOT_SETTLEMENT_PENDING",
        );
      }

      const claims = await resultQueries.listClaimsForRoom(room.id, client);
      const approvedClaim = claims.find((claim) => claim.status === "admin_approved");
      if (!approvedClaim) {
        throw new AppError(
          "An admin-approved result claim is required before settlement.",
          409,
          "APPROVED_RESULT_REQUIRED",
        );
      }

      const result = await reserveSettlementInTransaction(
        {
          room,
          approvedClaim,
          actorUserId: input.actor.id,
          notes: input.notes,
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "settlement.reserved",
        actor: input.actor,
        message: "Settlement payout reserved.",
        metadata: {
          match_room_id: room.id,
          settlement_id: result.settlement?.id,
          payout_id: result.payout?.id,
        },
      });

      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  completePayout: async (input: CompletePayoutInput) => {
    const client = await dbPool.connect();
    let stage = "starting payout completion";
    let committed = false;
    let updatedPayout: Awaited<ReturnType<typeof settlementQueries.updatePayoutStatus>> | null = null;
    let updatedSettlement: Awaited<ReturnType<typeof settlementQueries.updateSettlementStatus>> | null = null;
    let room: MatchRoom | null = null;
    try {
      await client.query("BEGIN");
      stage = "syncing operator account";
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status,
        },
        client,
      );
      stage = "locking payout";
      const payout = await settlementQueries.findPayoutForUpdate(input.payoutId, client);
      if (!payout) throw new AppError("Payout was not found.", 404, "PAYOUT_NOT_FOUND");
      if (payout.status !== "queued")
        throw new AppError("Only queued payouts can be completed.", 409, "PAYOUT_NOT_COMPLETABLE");

      stage = "locking settlement";
      const settlement = await settlementQueries.findSettlementForUpdate(payout.settlement_id, client);
      if (!settlement) throw new AppError("Settlement was not found.", 404, "SETTLEMENT_NOT_FOUND");
      stage = "locking match room";
      room = await matchRoomQueries.findByIdForUpdate(payout.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");

      stage = "marking payout completed";
      updatedPayout = await settlementQueries.updatePayoutStatus(
        payout.id,
        "completed",
        input.actor.id,
        input.payoutReference,
        input.completionProofUrl,
        client,
      );
      stage = "marking settlement completed";
      updatedSettlement = await settlementQueries.updateSettlementStatus(
        settlement.id,
        "completed",
        input.actor.id,
        client,
      );

      stage = "writing payout ledger transaction";
      await ledgerService.appendBalancedTransaction(
        [
          {
            matchRoomId: room.id,
            participantId: payout.participant_id,
            userId: payout.user_id,
            entryType: "manual_payout_completed",
            direction: "debit",
            accountType: "player_receivable",
            currency: payout.currency,
            amountMinor: payout.amount_minor,
            sourceType: "match_payout",
            sourceId: payout.id,
            createdByUserId: input.actor.id,
          },
          {
            matchRoomId: room.id,
            participantId: payout.participant_id,
            userId: payout.user_id,
            entryType: "manual_payout_completed",
            direction: "credit",
            accountType: "platform_cash",
            currency: payout.currency,
            amountMinor: payout.amount_minor,
            sourceType: "match_payout",
            sourceId: payout.id,
            createdByUserId: input.actor.id,
          },
        ],
        client,
      );

      stage = "closing match room";
      await transitionRoomIfAllowed(
        room,
        "completed",
        input.actor.id,
        "manual_payout_completed",
        {
          settlement_id: settlement.id,
          payout_id: payout.id,
        },
        client,
      );

      stage = "committing payout completion";
      await client.query("COMMIT");
      committed = true;
    } catch (error) {
      if (!committed) {
        await client.query("ROLLBACK");
      }
      if (error instanceof AppError) {
        throw error;
      }
      throw settlementStageError("PAYOUT_COMPLETION_FAILED", stage, error);
    } finally {
      client.release();
    }

    if (!updatedPayout || !updatedSettlement || !room) {
      throw new AppError(
        "Payout completion did not produce a final settlement state.",
        500,
        "PAYOUT_COMPLETION_INCOMPLETE",
      );
    }

    try {
      await realtimeEventService.emitMatchRoomEvent(room.id, {
        eventType: "match.payout.completed",
        entityType: "match_payout",
        entityId: updatedPayout.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedPayout.status,
          amount_minor: updatedPayout.amount_minor,
        },
      });
      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.settlements.changed",
        entityType: "match_payout",
        entityId: updatedPayout.id,
        matchRoomId: room.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedPayout.status,
          amount_minor: updatedPayout.amount_minor,
        },
      });
    } catch (error) {
      logger.warn(
        {
          err: error,
          payoutId: updatedPayout.id,
          settlementId: updatedSettlement.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
        },
        "Payout completion realtime emit failed after commit",
      );
    }

    try {
      await securityEventService.record({
        event: "payout.completed",
        actor: input.actor,
        message: "Manual payout completed.",
        metadata: { match_room_id: room.id, payout_id: updatedPayout.id },
      });
    } catch (error) {
      logger.warn(
        {
          err: error,
          payoutId: updatedPayout.id,
          settlementId: updatedSettlement.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
        },
        "Payout completion security event record failed after commit",
      );
    }

    return { settlement: updatedSettlement, payout: updatedPayout };
  },

  reserveRefunds: async (input: ReserveRefundsInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status,
        },
        client,
      );
      const room = await matchRoomQueries.findByIdForUpdate(input.matchRoomId, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      if (["completed", "refunded"].includes(room.status)) {
        throw new AppError("This room can no longer be queued for refunds.", 409, "ROOM_NOT_REFUNDABLE");
      }

      const refunds = await reserveRefundsInTransaction(
        {
          room,
          actorUserId: input.actor.id,
          reason: input.reason,
          metadata: input.metadata,
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "refunds.reserved",
        actor: input.actor,
        message: "Refunds queued.",
        metadata: { match_room_id: room.id, refund_count: refunds.length },
      });

      return { refunds };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  completeRefund: async (input: CompleteRefundInput) => {
    const client = await dbPool.connect();
    let stage = "starting refund completion";
    let committed = false;
    let updatedRefund: Awaited<ReturnType<typeof settlementQueries.updateRefundStatus>> | null = null;
    let room: MatchRoom | null = null;
    try {
      await client.query("BEGIN");
      stage = "syncing operator account";
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status,
        },
        client,
      );
      stage = "locking refund";
      const refund = await settlementQueries.findRefundForUpdate(input.refundId, client);
      if (!refund) throw new AppError("Refund was not found.", 404, "REFUND_NOT_FOUND");
      if (refund.status !== "queued")
        throw new AppError("Only queued refunds can be completed.", 409, "REFUND_NOT_COMPLETABLE");
      stage = "locking match room";
      room = await matchRoomQueries.findByIdForUpdate(refund.match_room_id, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");

      stage = "marking refund completed";
      updatedRefund = await settlementQueries.updateRefundStatus(
        refund.id,
        "completed",
        input.actor.id,
        input.refundReference,
        input.completionProofUrl,
        client,
      );
      stage = "marking participant refunded";
      await fundingQueries.updateParticipantFundingStatus(refund.participant_id, "refunded", client);

      stage = "writing refund ledger transaction";
      await ledgerService.appendBalancedTransaction(
        [
          {
            matchRoomId: room.id,
            participantId: refund.participant_id,
            userId: refund.user_id,
            entryType: "manual_payout_completed",
            direction: "debit",
            accountType: "refund_liability",
            currency: refund.currency,
            amountMinor: refund.amount_minor,
            sourceType: "match_refund",
            sourceId: refund.id,
            createdByUserId: input.actor.id,
          },
          {
            matchRoomId: room.id,
            participantId: refund.participant_id,
            userId: refund.user_id,
            entryType: "manual_payout_completed",
            direction: "credit",
            accountType: "platform_cash",
            currency: refund.currency,
            amountMinor: refund.amount_minor,
            sourceType: "match_refund",
            sourceId: refund.id,
            createdByUserId: input.actor.id,
          },
        ],
        client,
      );

      stage = "marking room refunded";
      await transitionRoomIfAllowed(
        room,
        "refunded",
        input.actor.id,
        "manual_refund_completed",
        {
          refund_id: refund.id,
        },
        client,
      );

      stage = "committing refund completion";
      await client.query("COMMIT");
      committed = true;
    } catch (error) {
      if (!committed) {
        await client.query("ROLLBACK");
      }
      if (error instanceof AppError) {
        throw error;
      }
      throw settlementStageError("REFUND_COMPLETION_FAILED", stage, error);
    } finally {
      client.release();
    }

    if (!updatedRefund || !room) {
      throw new AppError(
        "Refund completion did not produce a final settlement state.",
        500,
        "REFUND_COMPLETION_INCOMPLETE",
      );
    }

    try {
      await realtimeEventService.emitMatchRoomEvent(room.id, {
        eventType: "match.refund.completed",
        entityType: "match_refund",
        entityId: updatedRefund.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedRefund.status,
          amount_minor: updatedRefund.amount_minor,
        },
      });
      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.refunds.changed",
        entityType: "match_refund",
        entityId: updatedRefund.id,
        matchRoomId: room.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedRefund.status,
          amount_minor: updatedRefund.amount_minor,
        },
      });
    } catch (error) {
      logger.warn(
        {
          err: error,
          refundId: updatedRefund.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
        },
        "Refund completion realtime emit failed after commit",
      );
    }

    try {
      await securityEventService.record({
        event: "refund.completed",
        actor: input.actor,
        message: "Manual refund completed.",
        metadata: { match_room_id: room.id, refund_id: updatedRefund.id },
      });
    } catch (error) {
      logger.warn(
        {
          err: error,
          refundId: updatedRefund.id,
          matchRoomId: room.id,
          actorUserId: input.actor.id,
        },
        "Refund completion security event record failed after commit",
      );
    }

    return updatedRefund;
  },

  updatePayoutInstructions: async (
    input: {
      payoutId: string;
      actor: AuthenticatedUser;
    } & UpdateInstructionInput,
  ) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const payout = await settlementQueries.findPayoutForUpdate(input.payoutId, client);
      if (!payout) throw new AppError("Payout was not found.", 404, "PAYOUT_NOT_FOUND");
      if (payout.status !== "queued") {
        throw new AppError("Only queued payouts can be updated.", 409, "PAYOUT_NOT_EDITABLE");
      }

      const participant = await matchRoomQueries.findParticipantById(payout.participant_id, client);
      if (!participant)
        throw new AppError("Participant was not found for this payout.", 404, "PAYOUT_PARTICIPANT_NOT_FOUND");

      const snapshot = await resolveUpdatedInstructionSnapshot(participant, input, client);
      const updatedPayout = await settlementQueries.updatePayoutInstructions(
        {
          payoutId: payout.id,
          recipientName: snapshot.recipientName!,
          bankName: snapshot.bankName!,
          accountNumber: snapshot.accountNumber!,
          accountNumberMasked: snapshot.accountNumberMasked!,
          bankCode: snapshot.bankCode,
          payoutNote: snapshot.payoutNote,
        },
        client,
      );

      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.settlements.changed",
          entityType: "match_payout",
          entityId: updatedPayout.id,
          matchRoomId: updatedPayout.match_room_id,
          actorUserId: input.actor.id,
          payload: {
            status: updatedPayout.status,
            amount_minor: updatedPayout.amount_minor,
            instruction_status: updatedPayout.instruction_status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "payout.instructions_updated",
        actor: input.actor,
        message: "Queued payout instructions updated.",
        metadata: {
          match_room_id: updatedPayout.match_room_id,
          payout_id: updatedPayout.id,
        },
      });

      return updatedPayout;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  updateRefundInstructions: async (
    input: {
      refundId: string;
      actor: AuthenticatedUser;
    } & UpdateInstructionInput,
  ) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const refund = await settlementQueries.findRefundForUpdate(input.refundId, client);
      if (!refund) throw new AppError("Refund was not found.", 404, "REFUND_NOT_FOUND");
      if (refund.status !== "queued") {
        throw new AppError("Only queued refunds can be updated.", 409, "REFUND_NOT_EDITABLE");
      }

      const participant = await matchRoomQueries.findParticipantById(refund.participant_id, client);
      if (!participant)
        throw new AppError("Participant was not found for this refund.", 404, "REFUND_PARTICIPANT_NOT_FOUND");

      const snapshot = await resolveUpdatedInstructionSnapshot(participant, input, client);
      const updatedRefund = await settlementQueries.updateRefundInstructions(
        {
          refundId: refund.id,
          recipientName: snapshot.recipientName!,
          bankName: snapshot.bankName!,
          accountNumber: snapshot.accountNumber!,
          accountNumberMasked: snapshot.accountNumberMasked!,
          bankCode: snapshot.bankCode,
          payoutNote: snapshot.payoutNote,
        },
        client,
      );

      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.refunds.changed",
          entityType: "match_refund",
          entityId: updatedRefund.id,
          matchRoomId: updatedRefund.match_room_id,
          actorUserId: input.actor.id,
          payload: {
            status: updatedRefund.status,
            amount_minor: updatedRefund.amount_minor,
            instruction_status: updatedRefund.instruction_status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "refund.instructions_updated",
        actor: input.actor,
        message: "Queued refund instructions updated.",
        metadata: {
          match_room_id: updatedRefund.match_room_id,
          refund_id: updatedRefund.id,
        },
      });

      return updatedRefund;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  autoReserveApprovedSettlement: async (
    input: {
      matchRoomId: string;
      resultClaimId: string;
      actorUserId: string;
      notes?: string;
      metadata?: Record<string, unknown>;
    },
    client: Queryable,
  ) => {
    const room = await matchRoomQueries.findByIdForUpdate(input.matchRoomId, client);
    if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
    if (room.status !== "settlement_pending") {
      throw new AppError(
        "Room must be settlement pending before payout reservation.",
        409,
        "ROOM_NOT_SETTLEMENT_PENDING",
      );
    }

    const claim = await resultQueries.findClaimForUpdate(input.resultClaimId, client);
    if (!claim || claim.status !== "admin_approved") {
      throw new AppError(
        "An admin-approved result claim is required before settlement.",
        409,
        "APPROVED_RESULT_REQUIRED",
      );
    }

    return reserveSettlementInTransaction(
      {
        room,
        approvedClaim: claim,
        actorUserId: input.actorUserId,
        notes: input.notes,
        metadata: input.metadata,
      },
      client,
    );
  },

  autoReserveVoidRefunds: async (
    input: {
      matchRoomId: string;
      actorUserId: string;
      reason: string;
      metadata?: Record<string, unknown>;
    },
    client: Queryable,
  ) => {
    const room = await matchRoomQueries.findByIdForUpdate(input.matchRoomId, client);
    if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
    if (["completed", "refunded"].includes(room.status)) {
      throw new AppError("This room can no longer be queued for refunds.", 409, "ROOM_NOT_REFUNDABLE");
    }

    return reserveRefundsInTransaction(
      {
        room,
        actorUserId: input.actorUserId,
        reason: input.reason,
        metadata: input.metadata,
      },
      client,
    );
  },

  listSettlements: async (status?: SettlementStatus, limit?: number) => {
    await reconcilePendingSettlements();
    return settlementQueries.listSettlements(status, limit);
  },
  listPayouts: async (status?: PayoutStatus, limit?: number) => settlementQueries.listPayouts(status, limit),
  listRefunds: async (status?: RefundStatus, limit?: number) => settlementQueries.listRefunds(status, limit),
};
