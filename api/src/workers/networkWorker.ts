import { randomUUID } from "node:crypto";
import { networkCoordinator } from "../services/network/networkCoordinator.js";
import { marketTreasuryService } from "../services/network/marketTreasuryService.js";
import { logger } from "../utils/logger.js";
export function startNetworkWorker() {
  if (process.env.NETWORK_WORKER_ENABLED !== "true") return;
  const workerId = `network:${process.pid}:${randomUUID()}`;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // Market/RPC failures close paid admission; free rescue and catch-up remain useful.
      await Promise.allSettled([
        marketTreasuryService.ingest(),
        marketTreasuryService.observeTreasury(),
      ]);
      await networkCoordinator.tick(workerId);
    } catch (e) {
      logger.warn(
        { code: (e as { code?: string }).code ?? "NETWORK_WORKER_FAILED" },
        "Network catch-up failed; commitments retained.",
      );
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => {
    void tick();
  }, 15000);
  timer.unref();
}
