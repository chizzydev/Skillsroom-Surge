import { randomUUID } from "node:crypto";
import { dbPool } from "../config/db.js";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";
export function managedLoop(
  role: string,
  intervalMs: number,
  work: (instance: string) => Promise<unknown>,
) {
  const instance = `${process.pid}:${randomUUID()}`;
  let stopped = false;
  let started = false;
  let active: Promise<void> | null = null;
  const heartbeat = async (state: string, code: string | null = null) => {
    await dbPool.query(
      `INSERT INTO release_worker_heartbeats(role,instance_id,revision,state,last_success_at,error_code)
      VALUES($1,$2,$3,$4,CASE WHEN $4='healthy' THEN clock_timestamp() END,$5)
      ON CONFLICT(role,instance_id) DO UPDATE SET state=$4,last_seen_at=clock_timestamp(),
      last_success_at=CASE WHEN $4='healthy' THEN clock_timestamp() ELSE release_worker_heartbeats.last_success_at END,
      consecutive_failures=CASE WHEN $4='failed' THEN release_worker_heartbeats.consecutive_failures+1 ELSE 0 END,error_code=$5`,
      [role, instance, env.DEPLOYMENT_REVISION, state, code],
    );
  };
  const run = async () => {
    try {
      await heartbeat("running");
      started = true;
      await work(instance);
      await heartbeat("healthy");
    } catch (error) {
      const raw = (error as { code?: string })?.code;
      const code =
        typeof raw === "string" && /^[A-Z0-9_]{1,64}$/.test(raw)
          ? raw
          : "WORKER_TICK_FAILED";
      await heartbeat("failed", code).catch(() => {});
      logger.warn({ role, code }, "Worker tick failed; durable work retained");
    }
  };
  const tick = () => {
    if (stopped || active) return;
    active = run().finally(() => {
      active = null;
    });
  };
  tick();
  const timer = setInterval(tick, intervalMs);
  return {
    ready: () => started && !stopped,
    stop: async () => {
      stopped = true;
      clearInterval(timer);
      if (active) await active;
      await heartbeat("stopped").catch(() => {});
    },
  };
}
