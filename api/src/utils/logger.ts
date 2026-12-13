import pino from "pino";
import { env } from "../config/env.js";
import {safeErrorContext} from "./safeErrorContext.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  serializers: env.NODE_ENV === "production" ? {err:safeErrorContext,error:safeErrorContext} : undefined,
  redact: ["req.headers.authorization", "req.headers.cookie", "req.headers['x-admin-step-up']", "req.headers['x-cg-pro-api-key']", "*.password", "*.token"]
});
