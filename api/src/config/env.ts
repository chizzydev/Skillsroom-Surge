import "dotenv/config";
import { z } from "zod";

const envBoolean = z.preprocess((value) => {
  if (typeof value !== "string") return value;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return value;
}, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4100),
  API_BASE_URL: z.string().url().default("http://localhost:4100"),
  WEB_APP_ORIGIN: z.string().url().default("http://localhost:3100"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgres://postgres:postgres@localhost:5432/skill_rooms"),
  DB_POOL_MAX: z.coerce.number().int().min(2).max(100).default(10),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  METRICS_EXPORT_ENABLED: envBoolean.default(true),
  METRICS_BEARER_TOKEN: z.string().min(16).optional(),
  METRICS_INSTANCE_ID: z.string().trim().min(1).optional(),
  AUTH_PROVIDER: z.enum(["skill-rooms", "dev", "decide-mobile", "jwt"]).default("skill-rooms"),
  SKILL_ROOMS_ACCESS_TOKEN_SECRET: z
    .string()
    .default("skill-rooms-local-access-token-secret-change-before-production"),
  SKILL_ROOMS_ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(20),
  SKILL_ROOMS_REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  SKILL_ROOMS_OWNER_EMAIL: z.string().email().optional(),
  SKILL_ROOMS_OWNER_PASSWORD: z.string().min(12).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_ANDROID_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_IOS_CLIENT_ID: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  RESEND_FROM_EMAIL: z.string().email().optional(),
  RESEND_REPLY_TO_EMAIL: z.string().email().optional(),
  AUTH_JWT_PUBLIC_KEY: z.string().optional(),
  AUTH_JWT_SHARED_SECRET: z.string().optional(),
  AUTH_ISSUER: z.string().optional(),
  AUTH_AUDIENCE: z.string().default("skill-rooms"),
  DECIDE_AUTH_ACCESS_TOKEN_SECRET: z.string().optional(),
  DECIDE_AUTH_TOKEN_PREFIX: z.string().default("decide-mobile"),
  DEV_AUTH_SECRET: z.string().default("skill-rooms-local-dev-secret-change-before-production"),
  ADMIN_STEP_UP_REQUIRED: z.coerce.boolean().default(false),
  ADMIN_STEP_UP_SECRET: z.string().default("skill-rooms-local-step-up-secret-change-before-production"),
  MANUAL_COLLECTION_BANK_NAME: z.string().trim().min(2).default("Opay"),
  MANUAL_COLLECTION_ACCOUNT_NUMBER: z.string().trim().regex(/^\d{6,20}$/).default("8134979631"),
  MANUAL_COLLECTION_ACCOUNT_NAME: z.string().trim().min(2).default("Chizaram Anthony Chukwuka"),
  CHAT_MESSAGE_EDIT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  EVIDENCE_STORAGE_PROVIDER: z.enum(["local", "s3_compatible", "cloudflare_r2"]).default("local"),
  EVIDENCE_STORAGE_ROOT: z.string().trim().min(1).optional(),
  ALLOW_UNSAFE_LOCAL_EVIDENCE_STORAGE: envBoolean.default(false),
  EVIDENCE_S3_BUCKET: z.string().trim().min(1).optional(),
  EVIDENCE_S3_REGION: z.string().trim().min(1).optional(),
  EVIDENCE_S3_ENDPOINT: z.string().trim().url().optional(),
  EVIDENCE_S3_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
  EVIDENCE_S3_SECRET_ACCESS_KEY: z.string().trim().min(1).optional(),
  EVIDENCE_S3_PREFIX: z.string().trim().optional(),
  EVIDENCE_S3_FORCE_PATH_STYLE: envBoolean.default(false),
  EVIDENCE_R2_ACCOUNT_ID: z.string().trim().min(1).optional(),
  EVIDENCE_R2_BUCKET: z.string().trim().min(1).optional(),
  EVIDENCE_R2_ENDPOINT: z.string().trim().url().optional(),
  EVIDENCE_R2_REGION: z.string().trim().min(1).optional(),
  EVIDENCE_R2_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
  EVIDENCE_R2_SECRET_ACCESS_KEY: z.string().trim().min(1).optional(),
  EVIDENCE_R2_PREFIX: z.string().trim().optional(),
  EVIDENCE_R2_FORCE_PATH_STYLE: envBoolean.default(false),
  EVIDENCE_UPLOAD_SESSION_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  CHAT_MEDIA_SIGNING_SECRET: z.string().min(12).optional(),
  WEB_PUSH_PUBLIC_KEY: z.string().min(1).optional(),
  WEB_PUSH_PRIVATE_KEY: z.string().min(1).optional(),
  WEB_PUSH_SUBJECT: z.string().default("mailto:support@skillsroom.xyz"),
  EXPO_PUSH_ACCESS_TOKEN: z.string().min(1).optional()
});

export const env = envSchema.parse(process.env);
