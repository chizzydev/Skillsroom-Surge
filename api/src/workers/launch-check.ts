import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

const required = [
  ["DATABASE_URL", env.DATABASE_URL],
  ["WEB_APP_ORIGIN", env.WEB_APP_ORIGIN],
  ["API_BASE_URL", env.API_BASE_URL]
] as const;

const missing = required.filter(([, value]) => !value).map(([key]) => key);
const productionRisks = [
  env.NODE_ENV === "production" && env.AUTH_PROVIDER === "dev" ? "AUTH_PROVIDER cannot be dev in production" : null,
  env.NODE_ENV === "production" &&
  env.AUTH_PROVIDER === "skill-rooms" &&
  env.SKILL_ROOMS_ACCESS_TOKEN_SECRET.includes("change-before-production")
    ? "SKILL_ROOMS_ACCESS_TOKEN_SECRET must be changed before production"
    : null,
  env.NODE_ENV === "production" &&
  env.AUTH_PROVIDER === "decide-mobile" &&
  !env.DECIDE_AUTH_ACCESS_TOKEN_SECRET
    ? "DECIDE_AUTH_ACCESS_TOKEN_SECRET is required for decide-mobile auth"
    : null,
  env.NODE_ENV === "production" &&
  env.AUTH_PROVIDER === "jwt" &&
  !env.AUTH_JWT_PUBLIC_KEY &&
  !env.AUTH_JWT_SHARED_SECRET
    ? "AUTH_JWT_PUBLIC_KEY or AUTH_JWT_SHARED_SECRET is required for JWT auth"
    : null,
  env.NODE_ENV === "production" &&
  env.ADMIN_STEP_UP_REQUIRED &&
  env.ADMIN_STEP_UP_SECRET.includes("change-before-production")
    ? "ADMIN_STEP_UP_SECRET must be changed before production"
    : null
].filter(Boolean);

if (missing.length || productionRisks.length) {
  logger.error({ missing, productionRisks }, "Launch check failed");
  process.exitCode = 1;
} else {
  logger.info({ service: "skill-rooms-api", phase: "v3-9" }, "Launch check passed");
}
