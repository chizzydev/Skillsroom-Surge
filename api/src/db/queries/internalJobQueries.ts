import { dbPool } from "../../config/db.js";
import type { JsonRecord } from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type InternalJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

export type InternalJob = {
  id: string;
  kind: string;
  status: InternalJobStatus;
  priority: number;
  payload: JsonRecord;
  idempotency_key: string | null;
  attempts: number;
  max_attempts: number;
  run_after: string;
  locked_at: string | null;
  locked_by: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export const internalJobQueries = {
  enqueue: async (
    input: {
      kind: string;
      payload?: JsonRecord;
      priority?: number;
      idempotencyKey?: string | null;
      runAfter?: Date | null;
      maxAttempts?: number;
    },
    db: Queryable = dbPool
  ): Promise<InternalJob> => {
    const result = await db.query<InternalJob>(
      `INSERT INTO internal_jobs (
         kind,
         payload,
         priority,
         idempotency_key,
         run_after,
         max_attempts
       )
       VALUES ($1, $2::jsonb, $3, $4, COALESCE($5::timestamptz, NOW()), $6)
       ON CONFLICT (idempotency_key)
       WHERE idempotency_key IS NOT NULL
       DO UPDATE SET updated_at = internal_jobs.updated_at
       RETURNING *`,
      [
        input.kind,
        JSON.stringify(input.payload ?? {}),
        input.priority ?? 100,
        input.idempotencyKey ?? null,
        input.runAfter?.toISOString() ?? null,
        input.maxAttempts ?? 5
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Internal job enqueue failed.");
    return row;
  },

  claimDue: async (
    input: { limit: number; workerId: string; kinds?: string[] },
    db: Queryable = dbPool
  ): Promise<InternalJob[]> => {
    const safeLimit = Math.min(Math.max(input.limit, 1), 100);
    const kinds = input.kinds?.length ? input.kinds : null;
    const result = await db.query<InternalJob>(
      `WITH due AS (
         SELECT id
         FROM internal_jobs
         WHERE status IN ('queued', 'failed')
           AND run_after <= NOW()
           AND attempts < max_attempts
           AND ($2::text[] IS NULL OR kind = ANY($2::text[]))
         ORDER BY priority ASC, run_after ASC, created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE internal_jobs job
       SET status = 'running',
           attempts = job.attempts + 1,
           locked_at = NOW(),
           locked_by = $3,
           updated_at = NOW()
       FROM due
       WHERE job.id = due.id
       RETURNING job.*`,
      [safeLimit, kinds, input.workerId]
    );
    return result.rows;
  },

  markCompleted: async (jobId: string, lease: {workerId:string;attempt:number}, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE internal_jobs
       SET status = 'completed',
           completed_at = NOW(),
           locked_at = NULL,
           locked_by = NULL,
           last_error = NULL,
           updated_at = NOW()
       WHERE id = $1 AND status='running' AND locked_by=$2 AND attempts=$3`,
      [jobId,lease.workerId,lease.attempt]
    );
  },

  markFailed: async (
    input: { jobId: string; error: string; retryDelaySeconds: number; workerId:string; attempt:number },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `UPDATE internal_jobs
       SET status = CASE WHEN attempts >= max_attempts THEN 'cancelled' ELSE 'failed' END,
           run_after = CASE WHEN attempts >= max_attempts THEN run_after ELSE NOW() + ($2::text || ' seconds')::interval END,
           locked_at = NULL,
           locked_by = NULL,
           last_error = $3,
           updated_at = NOW()
       WHERE id = $1 AND status='running' AND locked_by=$4 AND attempts=$5`,
      [input.jobId, input.retryDelaySeconds, input.error.slice(0, 1000),input.workerId,input.attempt]
    );
  },

  releaseStaleRunning: async (olderThanSeconds: number, db: Queryable = dbPool): Promise<number> => {
    const result = await db.query(
      `UPDATE internal_jobs
       SET status = 'failed',
           run_after = NOW(),
           locked_at = NULL,
           locked_by = NULL,
           last_error = COALESCE(last_error, 'Worker lock timed out.'),
           updated_at = NOW()
       WHERE status = 'running'
         AND locked_at < NOW() - ($1::text || ' seconds')::interval`,
      [Math.max(olderThanSeconds, 30)]
    );
    return result.rowCount ?? 0;
  }
};
