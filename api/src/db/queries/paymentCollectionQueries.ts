import { dbPool } from "../../config/db.js";
import type {
  JsonRecord,
  PaymentCollectionMethod,
  PaymentWebhookEvent,
  PaymentWebhookEventStatus,
  PaymentIntent,
  PaymentIntentPurpose,
  PaymentIntentStatus,
  ProviderTransaction,
  ProviderTransactionStatus
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

type PaymentIntentRow = Omit<PaymentIntent, "amount_minor"> & { amount_minor: string | number };
type ProviderTransactionRow = Omit<ProviderTransaction, "amount_minor"> & { amount_minor: string | number };
type PaymentWebhookEventRow = PaymentWebhookEvent;

function toNumber(value: string | number) {
  return typeof value === "number" ? value : Number.parseInt(value, 10);
}

function mapPaymentIntent(row: PaymentIntentRow): PaymentIntent {
  return { ...row, amount_minor: toNumber(row.amount_minor) };
}

function mapProviderTransaction(row: ProviderTransactionRow): ProviderTransaction {
  return { ...row, amount_minor: toNumber(row.amount_minor) };
}

function mapPaymentWebhookEvent(row: PaymentWebhookEventRow): PaymentWebhookEvent {
  return row;
}

export const paymentCollectionQueries = {
  createPaymentIntent: async (
    input: {
      intentReference: string;
      userId: string;
      walletAccountId?: string | null;
      purpose: PaymentIntentPurpose;
      collectionMethod: PaymentCollectionMethod;
      providerCode: string;
      providerReference?: string | null;
      currency: string;
      amountMinor: number;
      status?: PaymentIntentStatus;
      sourceType?: string | null;
      sourceId?: string | null;
      submittedAt?: Date | null;
      expiresAt?: Date | null;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<PaymentIntent> => {
    const result = await db.query<PaymentIntentRow>(
      `INSERT INTO payment_intents (
         intent_reference,
         user_id,
         wallet_account_id,
         purpose,
         collection_method,
         provider_code,
         provider_reference,
         currency,
         amount_minor,
         status,
         source_type,
         source_id,
         submitted_at,
         expires_at,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, 'requires_payment'::payment_intent_status), $11, $12, $13, $14, $15::jsonb)
       RETURNING *`,
      [
        input.intentReference,
        input.userId,
        input.walletAccountId ?? null,
        input.purpose,
        input.collectionMethod,
        input.providerCode,
        input.providerReference ?? null,
        input.currency,
        input.amountMinor,
        input.status ?? null,
        input.sourceType ?? null,
        input.sourceId ?? null,
        input.submittedAt ?? null,
        input.expiresAt ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Payment intent creation failed.");
    return mapPaymentIntent(row);
  },

  attachPaymentIntentSource: async (
    input: {
      paymentIntentId: string;
      sourceType: string;
      sourceId: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<PaymentIntent> => {
    const result = await db.query<PaymentIntentRow>(
      `UPDATE payment_intents
       SET source_type = $2,
           source_id = $3,
           metadata = metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.paymentIntentId,
        input.sourceType,
        input.sourceId,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Payment intent source update failed.");
    return mapPaymentIntent(row);
  },

  updatePaymentIntentReview: async (
    input: {
      paymentIntentId: string;
      status: Extract<PaymentIntentStatus, "succeeded" | "failed">;
      walletLedgerTransactionId?: string | null;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<PaymentIntent | null> => {
    const result = await db.query<PaymentIntentRow>(
      `UPDATE payment_intents
       SET status = $2,
           confirmed_at = CASE WHEN $2::payment_intent_status = 'succeeded' THEN NOW() ELSE confirmed_at END,
           cancelled_at = CASE WHEN $2::payment_intent_status = 'failed' THEN NOW() ELSE cancelled_at END,
           wallet_ledger_transaction_id = $3,
           metadata = metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $1
         AND status IN ('requires_payment', 'submitted', 'processing')
       RETURNING *`,
      [
        input.paymentIntentId,
        input.status,
        input.walletLedgerTransactionId ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    return result.rows[0] ? mapPaymentIntent(result.rows[0]) : null;
  },

  createProviderTransaction: async (
    input: {
      paymentIntentId?: string | null;
      userId?: string | null;
      providerCode: string;
      providerTransactionId?: string | null;
      providerReference?: string | null;
      providerStatus?: string | null;
      status: ProviderTransactionStatus;
      currency: string;
      amountMinor: number;
      paidAt?: Date | null;
      rawPayload?: JsonRecord;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<ProviderTransaction> => {
    const result = await db.query<ProviderTransactionRow>(
      `INSERT INTO provider_transactions (
         payment_intent_id,
         user_id,
         provider_code,
         provider_transaction_id,
         provider_reference,
         provider_status,
         status,
         currency,
         amount_minor,
         paid_at,
         raw_payload,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb)
       RETURNING *`,
      [
        input.paymentIntentId ?? null,
        input.userId ?? null,
        input.providerCode,
        input.providerTransactionId ?? null,
        input.providerReference ?? null,
        input.providerStatus ?? null,
        input.status,
        input.currency,
        input.amountMinor,
        input.paidAt ?? null,
        JSON.stringify(input.rawPayload ?? {}),
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Provider transaction creation failed.");
    return mapProviderTransaction(row);
  },

  updateProviderTransactionsForIntentReview: async (
    input: {
      paymentIntentId: string;
      status: Extract<ProviderTransactionStatus, "successful" | "failed">;
      providerStatus: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<ProviderTransaction[]> => {
    const result = await db.query<ProviderTransactionRow>(
      `UPDATE provider_transactions
       SET status = $2,
           provider_status = $3,
           paid_at = CASE WHEN $2::provider_transaction_status = 'successful' THEN NOW() ELSE paid_at END,
           metadata = metadata || $4::jsonb,
           updated_at = NOW()
       WHERE payment_intent_id = $1
         AND status IN ('submitted', 'pending')
       RETURNING *`,
      [
        input.paymentIntentId,
        input.status,
        input.providerStatus,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    return result.rows.map(mapProviderTransaction);
  },

  listPaymentIntents: async (
    filters: { userId?: string; status?: PaymentIntentStatus; limit?: number; cursor?: string },
    db: Queryable = dbPool
  ): Promise<PaymentIntent[]> => {
    const result = await db.query<PaymentIntentRow>(
      `SELECT * FROM payment_intents
       WHERE ($1::text IS NULL OR user_id = $1)
         AND ($2::payment_intent_status IS NULL OR status = $2)
         AND ($4::timestamptz IS NULL OR created_at < $4)
       ORDER BY created_at DESC
       LIMIT $3`,
      [filters.userId ?? null, filters.status ?? null, filters.limit ?? 25, filters.cursor ?? null]
    );
    return result.rows.map(mapPaymentIntent);
  },

  listProviderTransactions: async (
    filters: { paymentIntentId?: string; userId?: string; status?: ProviderTransactionStatus; limit?: number },
    db: Queryable = dbPool
  ): Promise<ProviderTransaction[]> => {
    const result = await db.query<ProviderTransactionRow>(
      `SELECT * FROM provider_transactions
       WHERE ($1::uuid IS NULL OR payment_intent_id = $1)
         AND ($2::text IS NULL OR user_id = $2)
         AND ($3::provider_transaction_status IS NULL OR status = $3)
       ORDER BY created_at DESC
       LIMIT $4`,
      [
        filters.paymentIntentId ?? null,
        filters.userId ?? null,
        filters.status ?? null,
        filters.limit ?? 25
      ]
    );
    return result.rows.map(mapProviderTransaction);
  },

  createWebhookEvent: async (
    input: {
      providerCode: string;
      providerEventId?: string | null;
      providerTransactionId?: string | null;
      providerReference?: string | null;
      paymentIntentId?: string | null;
      status?: PaymentWebhookEventStatus;
      signatureValid?: boolean | null;
      headers?: JsonRecord;
      rawPayload?: JsonRecord;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<PaymentWebhookEvent> => {
    const result = await db.query<PaymentWebhookEventRow>(
      `INSERT INTO payment_webhook_events (
         provider_code,
         provider_event_id,
         provider_transaction_id,
         provider_reference,
         payment_intent_id,
         status,
         signature_valid,
         headers,
         raw_payload,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'received'::payment_webhook_event_status), $7, $8::jsonb, $9::jsonb, $10::jsonb)
       RETURNING *`,
      [
        input.providerCode,
        input.providerEventId ?? null,
        input.providerTransactionId ?? null,
        input.providerReference ?? null,
        input.paymentIntentId ?? null,
        input.status ?? null,
        input.signatureValid ?? null,
        JSON.stringify(input.headers ?? {}),
        JSON.stringify(input.rawPayload ?? {}),
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Payment webhook event creation failed.");
    return mapPaymentWebhookEvent(row);
  },

  listWebhookEvents: async (
    filters: { providerCode?: string; status?: PaymentWebhookEventStatus; limit?: number },
    db: Queryable = dbPool
  ): Promise<PaymentWebhookEvent[]> => {
    const result = await db.query<PaymentWebhookEventRow>(
      `SELECT * FROM payment_webhook_events
       WHERE ($1::text IS NULL OR provider_code = $1)
         AND ($2::payment_webhook_event_status IS NULL OR status = $2)
       ORDER BY received_at DESC
       LIMIT $3`,
      [filters.providerCode ?? null, filters.status ?? null, filters.limit ?? 25]
    );
    return result.rows.map(mapPaymentWebhookEvent);
  }
};
