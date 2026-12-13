import { createServer } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { dbPool } from "./config/db.js";
import { beginDraining } from "./services/releaseOperations.js";

if (env.SERVICE_ROLE !== "api") throw new Error("API_ENTRY_REQUIRES_API_ROLE");
const app = createApp();
const server = createServer(app);

server.requestTimeout = 30000;
server.headersTimeout = 15000;
server.keepAliveTimeout = 5000;
server.listen(env.PORT, "0.0.0.0", () => {
  logger.info({ port: env.PORT }, "Skillsroom API listening");
});
let closing = false;
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    beginDraining();
    const deadline = setTimeout(() => process.exit(1), 25000);
    deadline.unref();
    server.close(() => {
      void dbPool.end().finally(() => {
        clearTimeout(deadline);
        process.exit(0);
      });
    });
    server.closeIdleConnections();
  });
