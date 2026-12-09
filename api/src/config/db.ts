import pg from "pg";
import { env } from "./env.js";
import { logger } from "../utils/logger.js";

export const dbPool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: 30_000
});

dbPool.on("error", (error) => {
  logger.error({ error }, "Unexpected idle database connection error");
});
