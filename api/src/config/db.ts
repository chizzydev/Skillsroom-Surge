import pg from "pg";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

export const dbPool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
  statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
  lock_timeout: env.DB_LOCK_TIMEOUT_MS,
  idle_in_transaction_session_timeout: 30_000,
  application_name: `skillsroom-surge:${env.SERVICE_ROLE}`,
});

dbPool.on("error", (error) => {
  logger.error({ error }, "Unexpected idle database connection error");
});
