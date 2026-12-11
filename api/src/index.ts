import { createServer } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { startMobilePushNotificationWorker } from "./workers/mobilePushNotificationWorker.js";
import { startScheduledChatAnnouncementWorker } from "./workers/scheduledChatAnnouncementWorker.js";
import { startInternalJobWorker } from "./workers/internalJobWorker.js";
import { startSurgeReconciliationWorker } from "./workers/surgeReconciliationWorker.js";
import { startNetworkWorker } from "./workers/networkWorker.js";

const app = createApp();
const server = createServer(app);

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "Skillsroom API listening");
  startInternalJobWorker();
  startScheduledChatAnnouncementWorker();
  startMobilePushNotificationWorker();
  startSurgeReconciliationWorker();
  startNetworkWorker();
});
