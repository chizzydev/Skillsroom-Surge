import { dbPool } from "../../config/db.js";
import type {
  JsonRecord,
  WalletAccount,
  WalletAccountStatus,
  WalletBalanceBucket,
  WalletHold,
  WalletHoldStatus,
  WalletLedgerDirection,
  WalletLedgerEntry,
  WalletLedgerEntryType,
  WalletPayoutRequest,
  WalletPayoutRequestStatus,
  WalletTopup,
  WalletTopupStatus
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

type WalletAccountRow = Omit<
  WalletAccount,
  "available_balance_minor" | "locked_balance_minor" | "winnings_balance_minor"
> & {
  available_balance_minor: string | number;
  locked_balance_minor: string | number;
  winnings_balance_minor: string | number;
};

type WalletLedgerEntryRow = Omit<
  WalletLedgerEntry,
  "amount_minor" | "balance_after_available_minor" | "balance_after_locked_minor" | "balance_after_winnings_minor"
> & {
  amount_minor: string | number;
  balance_after_available_minor: string | number;
  balance_after_locked_minor: string | number;
  balance_after_winnings_minor: string | number;
};

type WalletTopupRow = Omit<WalletTopup, "amount_minor"> & { amount_minor: string | number };
type WalletHoldRow = Omit<WalletHold, "amount_minor"> & { amount_minor: string | number };
type WalletPayoutRequestRow = Omit<WalletPayoutRequest, "amount_minor"> & { amount_minor: string | number };

export type SuspiciousWalletTopupGroup = {
  duplicate_type: "transfer_reference" | "proof_url";
  group_key: string;
  occurrence_count: number;
  user_count: number;
  amount_minor_total: number;
  first_seen_at: string;
  last_seen_at: string;
  sample_topup_ids: string[];
};

type SuspiciousWalletTopupGroupRow = Omit<
  SuspiciousWalletTopupGroup,
  "occurrence_count" | "user_count" | "amount_minor_total" | "sample_topup_ids"
> & {
  occurrence_count: string | number;
  user_count: string | number;
  amount_minor_total: string | number;
  sample_topup_ids: string[] | string;
};

export type WalletFinancialTimelineItem = {
  id: string;
  event_type: string;
  source_table: string;
  user_id: string | null;
  currency: string | null;
  amount_minor: number;
  status: string | null;
  detail: string | null;
  created_at: string;
  metadata: JsonRecord;
};

type WalletFinancialTimelineRow = Omit<WalletFinancialTimelineItem, "amount_minor"> & {
  amount_minor: string | number | null;
};

export type CreateWalletLedgerEntryInput = {
  transactionId: string;
  walletAccountId: string;
  userId: string;
  bucket: WalletBalanceBucket;
  entryType: WalletLedgerEntryType;
  direction: WalletLedgerDirection;
  currency: string;
  amountMinor: number;
  balanceAfterAvailableMinor: number;
  balanceAfterLockedMinor: number;
  balanceAfterWinningsMinor: number;
  sourceType: string;
  sourceId?: string | null;
  idempotencyKey: string;
  metadata?: JsonRecord;
  createdByUserId?: string | null;
};

export type WalletBalanceUpdate = {
  availableBalanceMinor: number;
  lockedBalanceMinor: number;
  winningsBalanceMinor: number;
};

function toNumber(value: string | number) {
  return typeof value === "number" ? value : Number.parseInt(value, 10);
}

function mapAccount(row: WalletAccountRow): WalletAccount {
  return {
    ...row,
    available_balance_minor: toNumber(row.available_balance_minor),
    locked_balance_minor: toNumber(row.locked_balance_minor),
    winnings_balance_minor: toNumber(row.winnings_balance_minor)
  };
}

function mapLedgerEntry(row: WalletLedgerEntryRow): WalletLedgerEntry {
  return {
    ...row,
    amount_minor: toNumber(row.amount_minor),
    balance_after_available_minor: toNumber(row.balance_after_available_minor),
    balance_after_locked_minor: toNumber(row.balance_after_locked_minor),
    balance_after_winnings_minor: toNumber(row.balance_after_winnings_minor)
  };
}

function mapTopup(row: WalletTopupRow): WalletTopup {
  return { ...row, amount_minor: toNumber(row.amount_minor) };
}

function mapHold(row: WalletHoldRow): WalletHold {
  return { ...row, amount_minor: toNumber(row.amount_minor) };
}

function mapPayoutRequest(row: WalletPayoutRequestRow): WalletPayoutRequest {
  return { ...row, amount_minor: toNumber(row.amount_minor) };
}

function mapSuspiciousTopupGroup(row: SuspiciousWalletTopupGroupRow): SuspiciousWalletTopupGroup {
  return {
    ...row,
    occurrence_count: toNumber(row.occurrence_count),
    user_count: toNumber(row.user_count),
    amount_minor_total: toNumber(row.amount_minor_total),
    sample_topup_ids: Array.isArray(row.sample_topup_ids)
      ? row.sample_topup_ids
      : row.sample_topup_ids.split(",").filter(Boolean)
  };
}

function mapFinancialTimelineItem(row: WalletFinancialTimelineRow): WalletFinancialTimelineItem {
  return {
    ...row,
    amount_minor: row.amount_minor == null ? 0 : toNumber(row.amount_minor)
  };
}

export const walletQueries = {
  enableWalletWrite: async (db: Queryable): Promise<void> => {
    await db.query("SELECT set_config('skillsroom.wallet_write', 'on', true)");
  },

  findAccount: async (userId: string, currency = "NGN", db: Queryable = dbPool): Promise<WalletAccount | null> => {
    const result = await db.query<WalletAccountRow>(
      `SELECT * FROM wallet_accounts
       WHERE user_id = $1 AND currency = $2
       LIMIT 1`,
      [userId, currency]
    );
    return result.rows[0] ? mapAccount(result.rows[0]) : null;
  },

  findOrCreateAccountForUpdate: async (
    userId: string,
    currency = "NGN",
    db: Queryable
  ): Promise<WalletAccount> => {
    await db.query(
      `INSERT INTO wallet_accounts (user_id, currency)
       VALUES ($1, $2)
       ON CONFLICT (user_id, currency) DO NOTHING`,
      [userId, currency]
    );

    const result = await db.query<WalletAccountRow>(
      `SELECT * FROM wallet_accounts
       WHERE user_id = $1 AND currency = $2
       FOR UPDATE`,
      [userId, currency]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet account lookup failed.");
    return mapAccount(row);
  },

  updateAccountBalances: async (
    walletAccountId: string,
    balances: WalletBalanceUpdate,
    db: Queryable
  ): Promise<WalletAccount> => {
    const result = await db.query<WalletAccountRow>(
      `UPDATE wallet_accounts
       SET available_balance_minor = $2,
           locked_balance_minor = $3,
           winnings_balance_minor = $4,
           version = version + 1,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        walletAccountId,
        balances.availableBalanceMinor,
        balances.lockedBalanceMinor,
        balances.winningsBalanceMinor
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet balance update failed.");
    return mapAccount(row);
  },

  setAccountStatus: async (
    walletAccountId: string,
    status: WalletAccountStatus,
    db: Queryable
  ): Promise<WalletAccount> => {
    const result = await db.query<WalletAccountRow>(
      `UPDATE wallet_accounts
       SET status = $2, version = version + 1, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [walletAccountId, status]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet status update failed.");
    return mapAccount(row);
  },

  createLedgerEntry: async (input: CreateWalletLedgerEntryInput, db: Queryable): Promise<WalletLedgerEntry> => {
    const result = await db.query<WalletLedgerEntryRow>(
      `INSERT INTO wallet_ledger_entries (
         transaction_id,
         wallet_account_id,
         user_id,
         bucket,
         entry_type,
         direction,
         currency,
         amount_minor,
         balance_after_available_minor,
         balance_after_locked_minor,
         balance_after_winnings_minor,
         source_type,
         source_id,
         idempotency_key,
         metadata,
         created_by_user_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16)
       RETURNING *`,
      [
        input.transactionId,
        input.walletAccountId,
        input.userId,
        input.bucket,
        input.entryType,
        input.direction,
        input.currency,
        input.amountMinor,
        input.balanceAfterAvailableMinor,
        input.balanceAfterLockedMinor,
        input.balanceAfterWinningsMinor,
        input.sourceType,
        input.sourceId ?? null,
        input.idempotencyKey,
        JSON.stringify(input.metadata ?? {}),
        input.createdByUserId ?? null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet ledger entry creation failed.");
    return mapLedgerEntry(row);
  },

  listLedgerEntries: async (
    walletAccountId: string,
    limit = 50,
    cursor?: string,
    db: Queryable = dbPool
  ): Promise<WalletLedgerEntry[]> => {
    const result = await db.query<WalletLedgerEntryRow>(
      `SELECT * FROM wallet_ledger_entries
       WHERE wallet_account_id = $1
         AND ($3::timestamptz IS NULL OR created_at < $3)
       ORDER BY created_at DESC
       LIMIT $2`,
      [walletAccountId, limit, cursor ?? null]
    );
    return result.rows.map(mapLedgerEntry);
  },

  listRecentLedgerEntries: async (
    filters: { userId?: string; sourceType?: string; sourceId?: string; limit?: number },
    db: Queryable = dbPool
  ): Promise<WalletLedgerEntry[]> => {
    const result = await db.query<WalletLedgerEntryRow>(
      `SELECT * FROM wallet_ledger_entries
       WHERE ($1::text IS NULL OR user_id = $1)
         AND ($2::text IS NULL OR source_type = $2)
         AND ($3::uuid IS NULL OR source_id = $3)
       ORDER BY created_at DESC
       LIMIT $4`,
      [filters.userId ?? null, filters.sourceType ?? null, filters.sourceId ?? null, filters.limit ?? 25]
    );
    return result.rows.map(mapLedgerEntry);
  },

  createTopup: async (
    input: {
      walletAccountId: string;
      userId: string;
      currency: string;
      amountMinor: number;
      paymentIntentId?: string;
      collectionBankName: string;
      collectionAccountNumber: string;
      collectionAccountName: string;
      transferReference?: string;
      senderAccountName?: string;
      senderBankName?: string;
      proofUrl: string;
      proofNote?: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<WalletTopup> => {
    const result = await db.query<WalletTopupRow>(
      `INSERT INTO wallet_topups (
         wallet_account_id,
         user_id,
         currency,
         amount_minor,
         payment_intent_id,
         collection_bank_name,
         collection_account_number,
         collection_account_name,
         transfer_reference,
         sender_account_name,
         sender_bank_name,
         proof_url,
         proof_note,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
       RETURNING *`,
      [
        input.walletAccountId,
        input.userId,
        input.currency,
        input.amountMinor,
        input.paymentIntentId ?? null,
        input.collectionBankName,
        input.collectionAccountNumber,
        input.collectionAccountName,
        input.transferReference ?? null,
        input.senderAccountName ?? null,
        input.senderBankName ?? null,
        input.proofUrl,
        input.proofNote ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet top-up creation failed.");
    return mapTopup(row);
  },

  findTopupForUpdate: async (topupId: string, db: Queryable): Promise<WalletTopup | null> => {
    const result = await db.query<WalletTopupRow>(
      "SELECT * FROM wallet_topups WHERE id = $1 FOR UPDATE",
      [topupId]
    );
    return result.rows[0] ? mapTopup(result.rows[0]) : null;
  },

  findActiveTopupByReference: async (
    userId: string,
    transferReference: string,
    db: Queryable
  ): Promise<WalletTopup | null> => {
    const result = await db.query<WalletTopupRow>(
      `SELECT * FROM wallet_topups
       WHERE user_id = $1
         AND lower(transfer_reference) = lower($2)
         AND status IN ('submitted', 'approved')
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId, transferReference]
    );
    return result.rows[0] ? mapTopup(result.rows[0]) : null;
  },

  findActiveTopupByProofUrl: async (
    proofUrl: string,
    db: Queryable
  ): Promise<WalletTopup | null> => {
    const result = await db.query<WalletTopupRow>(
      `SELECT * FROM wallet_topups
       WHERE proof_url = $1
         AND status IN ('submitted', 'approved')
       ORDER BY created_at DESC
       LIMIT 1`,
      [proofUrl]
    );
    return result.rows[0] ? mapTopup(result.rows[0]) : null;
  },

  listTopups: async (
    filters: { userId?: string; status?: WalletTopupStatus; limit?: number; cursor?: string },
    db: Queryable = dbPool
  ): Promise<WalletTopup[]> => {
    const result = await db.query<WalletTopupRow>(
      `SELECT * FROM wallet_topups
       WHERE ($1::text IS NULL OR user_id = $1)
         AND ($2::wallet_topup_status IS NULL OR status = $2)
         AND ($4::timestamptz IS NULL OR created_at < $4)
       ORDER BY created_at DESC
       LIMIT $3`,
      [filters.userId ?? null, filters.status ?? null, filters.limit ?? 25, filters.cursor ?? null]
    );
    return result.rows.map(mapTopup);
  },

  summarizeTopups: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<{ pending_count: number; pending_amount_minor: number }> => {
    const result = await db.query<{ pending_count: string | number; pending_amount_minor: string | number }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'submitted') AS pending_count,
         COALESCE(SUM(amount_minor) FILTER (WHERE status = 'submitted'), 0) AS pending_amount_minor
       FROM wallet_topups
       WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0] ?? { pending_count: 0, pending_amount_minor: 0 };
    return {
      pending_count: toNumber(row.pending_count),
      pending_amount_minor: toNumber(row.pending_amount_minor)
    };
  },

  listSuspiciousTopupGroups: async (
    limit = 20,
    db: Queryable = dbPool
  ): Promise<SuspiciousWalletTopupGroup[]> => {
    const result = await db.query<SuspiciousWalletTopupGroupRow>(
      `WITH reference_groups AS (
         SELECT
           'transfer_reference'::text AS duplicate_type,
           lower(transfer_reference) AS group_key,
           COUNT(*) AS occurrence_count,
           COUNT(DISTINCT user_id) AS user_count,
           COALESCE(SUM(amount_minor), 0) AS amount_minor_total,
           MIN(created_at) AS first_seen_at,
           MAX(created_at) AS last_seen_at,
           ARRAY_AGG(id::text ORDER BY created_at DESC) AS sample_topup_ids
         FROM wallet_topups
         WHERE transfer_reference IS NOT NULL
           AND status IN ('submitted', 'approved')
         GROUP BY lower(transfer_reference)
         HAVING COUNT(*) > 1
       ),
       proof_groups AS (
         SELECT
           'proof_url'::text AS duplicate_type,
           proof_url AS group_key,
           COUNT(*) AS occurrence_count,
           COUNT(DISTINCT user_id) AS user_count,
           COALESCE(SUM(amount_minor), 0) AS amount_minor_total,
           MIN(created_at) AS first_seen_at,
           MAX(created_at) AS last_seen_at,
           ARRAY_AGG(id::text ORDER BY created_at DESC) AS sample_topup_ids
         FROM wallet_topups
         WHERE proof_url IS NOT NULL
           AND status IN ('submitted', 'approved')
         GROUP BY proof_url
         HAVING COUNT(*) > 1
       )
       SELECT *
       FROM (
         SELECT * FROM reference_groups
         UNION ALL
         SELECT * FROM proof_groups
       ) suspicious
       ORDER BY last_seen_at DESC
       LIMIT $1`,
      [limit]
    );
    return result.rows.map(mapSuspiciousTopupGroup);
  },

  updateTopupReview: async (
    input: {
      topupId: string;
      status: Extract<WalletTopupStatus, "approved" | "rejected">;
      reviewedByUserId: string;
      reviewNote?: string;
      walletLedgerTransactionId?: string;
    },
    db: Queryable
  ): Promise<WalletTopup> => {
    const result = await db.query<WalletTopupRow>(
      `UPDATE wallet_topups
       SET status = $2,
           reviewed_by_user_id = $3,
           reviewed_at = NOW(),
           review_note = $4,
           wallet_ledger_transaction_id = $5,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.topupId,
        input.status,
        input.reviewedByUserId,
        input.reviewNote ?? null,
        input.walletLedgerTransactionId ?? null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet top-up review update failed.");
    return mapTopup(row);
  },

  createHold: async (
    input: {
      walletAccountId: string;
      userId: string;
      currency: string;
      amountMinor: number;
      sourceType: string;
      sourceId: string;
      reason: string;
      createdLedgerTransactionId: string;
      expiresAt?: Date;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<WalletHold> => {
    const result = await db.query<WalletHoldRow>(
      `INSERT INTO wallet_holds (
         wallet_account_id,
         user_id,
         currency,
         amount_minor,
         source_type,
         source_id,
         reason,
         created_ledger_transaction_id,
         expires_at,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       RETURNING *`,
      [
        input.walletAccountId,
        input.userId,
        input.currency,
        input.amountMinor,
        input.sourceType,
        input.sourceId,
        input.reason,
        input.createdLedgerTransactionId,
        input.expiresAt ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet hold creation failed.");
    return mapHold(row);
  },

  findActiveHoldForUpdate: async (
    walletAccountId: string,
    sourceType: string,
    sourceId: string,
    db: Queryable
  ): Promise<WalletHold | null> => {
    const result = await db.query<WalletHoldRow>(
      `SELECT * FROM wallet_holds
       WHERE wallet_account_id = $1
         AND source_type = $2
         AND source_id = $3
         AND status = 'active'
       FOR UPDATE`,
      [walletAccountId, sourceType, sourceId]
    );
    return result.rows[0] ? mapHold(result.rows[0]) : null;
  },

  updateHoldStatus: async (
    input: {
      holdId: string;
      status: Extract<WalletHoldStatus, "released" | "captured" | "cancelled" | "expired">;
      ledgerTransactionId?: string;
    },
    db: Queryable
  ): Promise<WalletHold> => {
    const releasedAt = input.status === "released" || input.status === "cancelled" || input.status === "expired";
    const capturedAt = input.status === "captured";
    const result = await db.query<WalletHoldRow>(
      `UPDATE wallet_holds
       SET status = $2,
           release_ledger_transaction_id = CASE WHEN $3::boolean THEN $4 ELSE release_ledger_transaction_id END,
           capture_ledger_transaction_id = CASE WHEN $5::boolean THEN $4 ELSE capture_ledger_transaction_id END,
           released_at = CASE WHEN $3::boolean THEN NOW() ELSE released_at END,
           captured_at = CASE WHEN $5::boolean THEN NOW() ELSE captured_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.holdId, input.status, releasedAt, input.ledgerTransactionId ?? null, capturedAt]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet hold update failed.");
    return mapHold(row);
  },

  listActiveHolds: async (
    filters: { userId?: string; sourceType?: string; sourceId?: string; limit?: number },
    db: Queryable = dbPool
  ): Promise<WalletHold[]> => {
    const result = await db.query<WalletHoldRow>(
      `SELECT * FROM wallet_holds
       WHERE status = 'active'
         AND ($1::text IS NULL OR user_id = $1)
         AND ($2::text IS NULL OR source_type = $2)
         AND ($3::uuid IS NULL OR source_id = $3)
       ORDER BY created_at DESC
       LIMIT $4`,
      [filters.userId ?? null, filters.sourceType ?? null, filters.sourceId ?? null, filters.limit ?? 25]
    );
    return result.rows.map(mapHold);
  },

  createPayoutRequest: async (
    input: {
      walletAccountId: string;
      userId: string;
      currency: string;
      amountMinor: number;
      payoutRecipientName: string;
      payoutBankName: string;
      payoutAccountNumber: string;
      payoutAccountNumberMasked: string;
      payoutBankCode?: string;
      payoutNote?: string;
      requestedLedgerTransactionId: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<WalletPayoutRequest> => {
    const result = await db.query<WalletPayoutRequestRow>(
      `INSERT INTO wallet_payout_requests (
         wallet_account_id,
         user_id,
         currency,
         amount_minor,
         payout_recipient_name,
         payout_bank_name,
         payout_account_number,
         payout_account_number_masked,
         payout_bank_code,
         payout_note,
         requested_ledger_transaction_id,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
       RETURNING *`,
      [
        input.walletAccountId,
        input.userId,
        input.currency,
        input.amountMinor,
        input.payoutRecipientName,
        input.payoutBankName,
        input.payoutAccountNumber,
        input.payoutAccountNumberMasked,
        input.payoutBankCode ?? null,
        input.payoutNote ?? null,
        input.requestedLedgerTransactionId,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Wallet payout request creation failed.");
    return mapPayoutRequest(row);
  },

  findPayoutRequestForUpdate: async (payoutRequestId: string, db: Queryable): Promise<WalletPayoutRequest | null> => {
    const result = await db.query<WalletPayoutRequestRow>(
      "SELECT * FROM wallet_payout_requests WHERE id = $1 FOR UPDATE",
      [payoutRequestId]
    );
    return result.rows[0] ? mapPayoutRequest(result.rows[0]) : null;
  },

  updatePayoutRequestReview: async (
    input: {
      payoutRequestId: string;
      status: Extract<WalletPayoutRequestStatus, "paid" | "rejected">;
      reviewedByUserId: string;
      reviewNote?: string;
      paidLedgerTransactionId?: string | null;
      paymentReference?: string | null;
    },
    db: Queryable
  ): Promise<WalletPayoutRequest | null> => {
    const result = await db.query<WalletPayoutRequestRow>(
      `UPDATE wallet_payout_requests
       SET status = $2,
           reviewed_by_user_id = $3,
           reviewed_at = NOW(),
           review_note = $4,
           paid_ledger_transaction_id = $5,
           payment_reference = $6,
           paid_at = CASE WHEN $2::wallet_payout_request_status = 'paid' THEN NOW() ELSE paid_at END,
           updated_at = NOW()
       WHERE id = $1
         AND status = 'requested'
       RETURNING *`,
      [
        input.payoutRequestId,
        input.status,
        input.reviewedByUserId,
        input.reviewNote ?? null,
        input.paidLedgerTransactionId ?? null,
        input.paymentReference ?? null
      ]
    );
    return result.rows[0] ? mapPayoutRequest(result.rows[0]) : null;
  },

  listPayoutRequests: async (
    filters: { userId?: string; status?: WalletPayoutRequestStatus; limit?: number; cursor?: string },
    db: Queryable = dbPool
  ): Promise<WalletPayoutRequest[]> => {
    const result = await db.query<WalletPayoutRequestRow>(
      `SELECT * FROM wallet_payout_requests
       WHERE ($1::text IS NULL OR user_id = $1)
         AND ($2::wallet_payout_request_status IS NULL OR status = $2)
         AND ($4::timestamptz IS NULL OR created_at < $4)
       ORDER BY created_at DESC
       LIMIT $3`,
      [filters.userId ?? null, filters.status ?? null, filters.limit ?? 25, filters.cursor ?? null]
    );
    return result.rows.map(mapPayoutRequest);
  },

  summarizePayoutRequests: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<{ pending_count: number; pending_amount_minor: number }> => {
    const result = await db.query<{ pending_count: string | number; pending_amount_minor: string | number }>(
      `SELECT
         COUNT(*) FILTER (WHERE status IN ('requested', 'approved')) AS pending_count,
         COALESCE(SUM(amount_minor) FILTER (WHERE status IN ('requested', 'approved')), 0) AS pending_amount_minor
       FROM wallet_payout_requests
       WHERE user_id = $1`,
      [userId]
    );
    const row = result.rows[0] ?? { pending_count: 0, pending_amount_minor: 0 };
    return {
      pending_count: toNumber(row.pending_count),
      pending_amount_minor: toNumber(row.pending_amount_minor)
    };
  },

  listRoomFinancialTimeline: async (
    matchRoomId: string,
    db: Queryable = dbPool
  ): Promise<WalletFinancialTimelineItem[]> => {
    const result = await db.query<WalletFinancialTimelineRow>(
      `SELECT *
       FROM (
         SELECT
           mfs.id::text AS id,
           'manual_funding_submission'::text AS event_type,
           'manual_funding_submissions'::text AS source_table,
           mfs.user_id,
           mfs.currency,
           mfs.amount_minor,
           mfs.status::text AS status,
           mfs.transfer_reference AS detail,
           mfs.created_at,
           jsonb_build_object(
             'participant_id', mfs.participant_id,
             'reviewed_at', mfs.reviewed_at,
             'review_note', mfs.review_note
           ) AS metadata
         FROM manual_funding_submissions mfs
         WHERE mfs.match_room_id = $1::uuid

         UNION ALL

         SELECT
           le.id::text AS id,
           le.entry_type::text AS event_type,
           'ledger_entries'::text AS source_table,
           le.user_id,
           le.currency,
           le.amount_minor,
           le.direction::text AS status,
           le.account_type::text AS detail,
           le.created_at,
           le.metadata
         FROM ledger_entries le
         WHERE le.match_room_id = $1::uuid

         UNION ALL

         SELECT
           wh.id::text AS id,
           wh.reason AS event_type,
           'wallet_holds'::text AS source_table,
           wh.user_id,
           wh.currency,
           wh.amount_minor,
           wh.status::text AS status,
           wh.source_type AS detail,
           wh.created_at,
           wh.metadata || jsonb_build_object(
             'source_id', wh.source_id,
             'created_ledger_transaction_id', wh.created_ledger_transaction_id,
             'release_ledger_transaction_id', wh.release_ledger_transaction_id,
             'capture_ledger_transaction_id', wh.capture_ledger_transaction_id
           ) AS metadata
         FROM wallet_holds wh
         WHERE wh.source_type = 'match_room'
           AND wh.source_id = $1::uuid

         UNION ALL

         SELECT
           ms.id::text AS id,
           'match_settlement'::text AS event_type,
           'match_settlements'::text AS source_table,
           ms.winner_user_id AS user_id,
           ms.currency,
           ms.payout_minor AS amount_minor,
           ms.status::text AS status,
           'winner payout'::text AS detail,
           ms.created_at,
           ms.metadata || jsonb_build_object(
             'gross_pool_minor', ms.gross_pool_minor,
             'commission_minor', ms.commission_minor,
             'result_claim_id', ms.result_claim_id
           ) AS metadata
         FROM match_settlements ms
         WHERE ms.match_room_id = $1::uuid
       ) events
       ORDER BY created_at ASC`,
      [matchRoomId]
    );
    return result.rows.map(mapFinancialTimelineItem);
  },

  listTournamentFinancialTimeline: async (
    tournamentId: string,
    db: Queryable = dbPool
  ): Promise<WalletFinancialTimelineItem[]> => {
    const result = await db.query<WalletFinancialTimelineRow>(
      `SELECT *
       FROM (
         SELECT
           tpc.id::text AS id,
           'tournament_contribution'::text AS event_type,
           'tournament_prize_contributions'::text AS source_table,
           tpc.contributor_user_id AS user_id,
           tpc.currency,
           tpc.amount_minor,
           tpc.status::text AS status,
           tpc.source::text AS detail,
           tpc.created_at,
           tpc.metadata
         FROM tournament_prize_contributions tpc
         WHERE tpc.tournament_id = $1::uuid

         UNION ALL

         SELECT
           wh.id::text AS id,
           wh.reason AS event_type,
           'wallet_holds'::text AS source_table,
           wh.user_id,
           wh.currency,
           wh.amount_minor,
           wh.status::text AS status,
           wh.source_type AS detail,
           wh.created_at,
           wh.metadata || jsonb_build_object(
             'source_id', wh.source_id,
             'created_ledger_transaction_id', wh.created_ledger_transaction_id,
             'release_ledger_transaction_id', wh.release_ledger_transaction_id,
             'capture_ledger_transaction_id', wh.capture_ledger_transaction_id
           ) AS metadata
         FROM wallet_holds wh
         JOIN tournament_entries te ON te.id = wh.source_id
         WHERE wh.source_type = 'tournament'
           AND te.tournament_id = $1::uuid

         UNION ALL

         SELECT
           ts.id::text AS id,
           'tournament_settlement'::text AS event_type,
           'tournament_settlements'::text AS source_table,
           NULL::text AS user_id,
           ts.currency,
           ts.payout_pool_minor AS amount_minor,
           ts.status::text AS status,
           'prize pool'::text AS detail,
           ts.created_at,
           ts.metadata || jsonb_build_object(
             'gross_pool_minor', ts.gross_pool_minor,
             'commission_minor', ts.commission_minor
           ) AS metadata
         FROM tournament_settlements ts
         WHERE ts.tournament_id = $1::uuid

         UNION ALL

         SELECT
           tp.id::text AS id,
           'tournament_payout'::text AS event_type,
           'tournament_payouts'::text AS source_table,
           tp.user_id,
           tp.currency,
           tp.amount_minor,
           tp.status::text AS status,
           tp.payout_reference AS detail,
           tp.created_at,
           tp.metadata || jsonb_build_object(
             'entry_id', tp.entry_id,
             'prize_allocation_id', tp.prize_allocation_id
           ) AS metadata
         FROM tournament_payouts tp
         WHERE tp.tournament_id = $1::uuid
       ) events
       ORDER BY created_at ASC`,
      [tournamentId]
    );
    return result.rows.map(mapFinancialTimelineItem);
  }
};
