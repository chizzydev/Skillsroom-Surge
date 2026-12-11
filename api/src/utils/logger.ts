import pino from "pino";
import { env } from "../config/env.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: ["req.headers.authorization", "req.headers.cookie", "req.headers['x-admin-step-up']", "req.headers['x-cg-pro-api-key']", "*.password", "*.token"]
});
