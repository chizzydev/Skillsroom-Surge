import { surgeRewardPayoutService } from "../services/surgeRewardPayoutService.js";
import { logger } from "../utils/logger.js";

// Explicitly opt in. This worker only searches history for already reserved signatures.
export function startSurgeReconciliationWorker() {
  if (process.env.SURGE_RECONCILIATION_ENABLED !== "true") return;
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await surgeRewardPayoutService.reconcilePending(20);
    } catch {
      logger.warn("Surge reconciliation unavailable; original payment identities retained.");
    } finally {
      running = false;
    }
  }, 30_000);
  timer.unref();
}
