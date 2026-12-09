import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import type {
  FundingStatus,
  LedgerAccountType,
  LedgerDirection,
  LedgerEntry,
  LedgerEntryType,
  ManualFundingSubmission,
  ManualFundingSubmissionStatus,
  ManualFundingReview,
  MatchParticipant
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type CreateManualFundingSubmissionInput = {
  matchRoomId: string;
  participantId: string;
  userId: string;
  currency: string;
  amountMinor: number;
  transferReference: string;
  senderAccountName?: string;
  senderBankName?: string;
  payoutRecipientName?: string;
  payoutBankName?: string;
  payoutAccountNumber?: string;
  payoutAccountNumberMasked?: string;
  payoutBankCode?: string;
  payoutNote?: string;
  proofUrl?: string;
  proofNote?: string;
};

export type CreateLedgerEntryInput = {
  transactionId: string;
  matchRoomId: string | null;
  participantId: string | null;
  userId: string | null;
  entryType: LedgerEntryType;
  direction: LedgerDirection;
  accountType: LedgerAccountType;
  currency: string;
  amountMinor: number;
  sourceType: string;
  sourceId: string;
  createdByUserId: string;
  metadata?: Record<string, unknown>;
};

export const fundingQueries = {
  createSubmission: async (
    input: CreateManualFundingSubmissionInput,
    db: Queryable = dbPool
  ): Promise<ManualFundingSubmission> => {
    const result = await db.query<ManualFundingSubmission>(
      `INSERT INTO manual_funding_submissions (
         match_room_id,
         participant_id,
         user_id,
         currency,
         amount_minor,
         transfer_reference,
         sender_account_name,
         sender_bank_name,
         payout_recipient_name,
         payout_bank_name,
         payout_account_number,
         payout_account_number_masked,
         payout_bank_code,
         payout_note,
         proof_url,
         proof_note
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING *`,
      [
        input.matchRoomId,
        input.participantId,
        input.userId,
        input.currency,
        input.amountMinor,
        input.transferReference,
        input.senderAccountName ?? null,
        input.senderBankName ?? null,
        input.payoutRecipientName ?? null,
        input.payoutBankName ?? null,
        input.payoutAccountNumber ?? null,
        input.payoutAccountNumberMasked ?? null,
        input.payoutBankCode ?? null,
        input.payoutNote ?? null,
        input.proofUrl ?? null,
        input.proofNote ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Manual funding submission failed.");
    return row;
  },

  listSubmissionsForRoom: async (
    matchRoomId: string,
    db: Queryable = dbPool
  ): Promise<ManualFundingSubmission[]> => {
    const result = await db.query<ManualFundingSubmission>(
      `SELECT * FROM manual_funding_submissions
       WHERE match_room_id = $1
       ORDER BY created_at ASC`,
      [matchRoomId]
    );
    return result.rows;
  },

  listSubmissions: async (
    status?: ManualFundingSubmissionStatus,
    limit = 25,
    db: Queryable = dbPool
  ): Promise<ManualFundingSubmission[]> => {
    const result = await db.query<ManualFundingSubmission>(
      `SELECT * FROM manual_funding_submissions
       WHERE ($1::manual_funding_submission_status IS NULL OR status = $1)
       ORDER BY created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  findSubmissionForUpdate: async (
    submissionId: string,
    db: Queryable
  ): Promise<ManualFundingSubmission | null> => {
    const result = await db.query<ManualFundingSubmission>(
      "SELECT * FROM manual_funding_submissions WHERE id = $1 FOR UPDATE",
      [submissionId]
    );
    return result.rows[0] ?? null;
  },

  findLatestApprovedSubmissionForParticipant: async (
    participantId: string,
    db: Queryable = dbPool
  ): Promise<ManualFundingSubmission | null> => {
    const result = await db.query<ManualFundingSubmission>(
      `SELECT *
       FROM manual_funding_submissions
       WHERE participant_id = $1
         AND status = 'approved'
       ORDER BY reviewed_at DESC NULLS LAST, created_at DESC
       LIMIT 1`,
      [participantId]
    );
    return result.rows[0] ?? null;
  },

  updateSubmissionStatus: async (
    submissionId: string,
    status: ManualFundingSubmissionStatus,
    reviewedByUserId: string,
    reviewNote: string | undefined,
    db: Queryable
  ): Promise<ManualFundingSubmission> => {
    const result = await db.query<ManualFundingSubmission>(
      `UPDATE manual_funding_submissions
       SET status = $2,
           reviewed_by_user_id = $3,
           reviewed_at = NOW(),
           review_note = $4,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [submissionId, status, reviewedByUserId, reviewNote ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Manual funding review update failed.");
    return row;
  },

  createReview: async (
    input: {
      submissionId: string;
      fromStatus: ManualFundingSubmissionStatus;
      toStatus: ManualFundingSubmissionStatus;
      actorUserId: string;
      note?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable
  ): Promise<ManualFundingReview> => {
    const result = await db.query<ManualFundingReview>(
      `INSERT INTO manual_funding_reviews (
         submission_id,
         from_status,
         to_status,
         actor_user_id,
         note,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [
        input.submissionId,
        input.fromStatus,
        input.toStatus,
        input.actorUserId,
        input.note ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Manual funding review creation failed.");
    return row;
  },

  updateParticipantFundingStatus: async (
    participantId: string,
    status: FundingStatus,
    db: Queryable
  ): Promise<MatchParticipant> => {
    const result = await db.query<MatchParticipant>(
      `UPDATE match_participants
       SET funding_status = $2
       WHERE id = $1
       RETURNING *`,
      [participantId, status]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Participant funding update failed.");
    return row;
  },

  countParticipantsByFundingStatus: async (
    matchRoomId: string,
    status: FundingStatus,
    db: Queryable
  ): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM match_participants
       WHERE match_room_id = $1
         AND participant_status = 'joined'
         AND funding_status = $2`,
      [matchRoomId, status]
    );
    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  },

  createLedgerEntries: async (
    entries: Omit<CreateLedgerEntryInput, "transactionId">[],
    db: Queryable
  ): Promise<LedgerEntry[]> => {
    const transactionId = randomUUID();
    const rows: LedgerEntry[] = [];

    for (const entry of entries) {
      const result = await db.query<LedgerEntry>(
        `INSERT INTO ledger_entries (
           transaction_id,
           match_room_id,
           participant_id,
           user_id,
           entry_type,
           direction,
           account_type,
           currency,
           amount_minor,
           source_type,
           source_id,
           metadata,
           created_by_user_id
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
         RETURNING *`,
        [
          transactionId,
          entry.matchRoomId,
          entry.participantId,
          entry.userId,
          entry.entryType,
          entry.direction,
          entry.accountType,
          entry.currency,
          entry.amountMinor,
          entry.sourceType,
          entry.sourceId,
          JSON.stringify(entry.metadata ?? {}),
          entry.createdByUserId
        ]
      );

      const row = result.rows[0];
      if (!row) throw new Error("Ledger entry creation failed.");
      rows.push(row);
    }

    return rows;
  },

  listLedgerEntriesForRoom: async (matchRoomId: string, db: Queryable = dbPool): Promise<LedgerEntry[]> => {
    const result = await db.query<LedgerEntry>(
      `SELECT * FROM ledger_entries
       WHERE match_room_id = $1
       ORDER BY created_at ASC`,
      [matchRoomId]
    );
    return result.rows;
  }
};
