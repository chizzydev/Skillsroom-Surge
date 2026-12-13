import { dbPool } from "../config/db.js";
import { env } from "../config/env.js";
import { verifyMigrationCompatibility } from "../db/migrate.js";

let draining = false;
let schema: {
  at: number;
  value: Awaited<ReturnType<typeof verifyMigrationCompatibility>>;
} | null = null;
export function beginDraining() {
  draining = true;
}
export async function releaseReadiness() {
  if (draining) throw new Error("INSTANCE_DRAINING");
  await dbPool.query("SELECT 1");
  if (!schema || Date.now() - schema.at > 10000)
    schema = { at: Date.now(), value: await verifyMigrationCompatibility() };
  const workers = await dbPool.query<{
    role: string;
    state: string;
    fresh: boolean;
  }>(
    `SELECT DISTINCT ON(role) role,state,last_seen_at>clock_timestamp()-INTERVAL '90 seconds' AS fresh
     FROM release_worker_heartbeats ORDER BY role,last_seen_at DESC`,
  );
  return {
    ready: true,
    schema: schema.value,
    revision: env.DEPLOYMENT_REVISION,
    workers: workers.rows,
    workerState:
      workers.rows.length &&
      workers.rows.every((w) => w.fresh && w.state !== "stopped")
        ? "observed"
        : "degraded",
  };
}
