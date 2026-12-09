import { internalJobService } from "../services/internalJobService.js";
import { logger } from "../utils/logger.js";

const INTERVAL_MS = 5_000;

let started = false;

export function startInternalJobWorker() {
  if (started) return;
  started = true;
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      const result = await internalJobService.processDue();
      if (result.processed > 0) logger.debug({ count: result.processed }, "Processed internal background jobs.");
    } catch (error) {
      logger.warn({ err: error }, "Internal background job worker failed.");
    } finally {
      running = false;
    }
  };

  void run();
  const timer = setInterval(() => void run(), INTERVAL_MS);
  timer.unref();
}
