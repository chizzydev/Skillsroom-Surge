import { mobilePushNotificationService } from "../services/mobilePushNotificationService.js";
import { logger } from "../utils/logger.js";

const BACKSTOP_INTERVAL_MS = 60_000;

let started = false;

export function startMobilePushNotificationWorker() {
  if (started) return;
  started = true;

  setInterval(() => {
    void mobilePushNotificationService.processPending().catch((error) => {
      logger.warn({ err: error }, "Mobile push notification worker failed.");
    });
  }, BACKSTOP_INTERVAL_MS).unref();

  mobilePushNotificationService.kick();
}
