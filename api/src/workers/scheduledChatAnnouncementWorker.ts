import { processDueChatAnnouncements } from "../services/communityMessagingService.js";
import { logger } from "../utils/logger.js";

const INTERVAL_MS = 60_000;

let started = false;

export function startScheduledChatAnnouncementWorker() {
  if (started) return;
  started = true;

  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const published = await processDueChatAnnouncements();
      if (published.length) logger.info({ count: published.length }, "Published scheduled chat announcements");
    } catch (error) {
      logger.error({ error }, "Scheduled chat announcement worker failed");
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), INTERVAL_MS);
  timer.unref();
}
