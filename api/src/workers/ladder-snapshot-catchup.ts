import { dbPool } from "../config/db.js";
import { internalJobService } from "../services/internalJobService.js";
import { logger } from "../utils/logger.js";

async function run() {
  const seed = await internalJobService.ensureLadderSnapshotRefreshJobs();
  let processed = 0;
  let rounds = 0;

  while (rounds < 20) {
    const result = await internalJobService.processDue(100, {
      kinds: ["ladder.snapshot_refresh"],
      ensureLadderSnapshots: false,
      sweepResultDeadlines: false
    });
    processed += result.processed;
    rounds += 1;
    if (result.processed === 0) break;
  }

  logger.info({ seeded_jobs: seed.enqueued, processed_jobs: processed, rounds }, "Ladder snapshot catch-up completed");
}

run()
  .catch((error) => {
    logger.error({ err: error }, "Ladder snapshot catch-up failed");
    process.exitCode = 1;
  })
  .finally(async () => {
    await dbPool.end();
  });
