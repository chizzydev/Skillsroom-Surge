import { z } from "zod";

export const trackAnalyticsEventSchema = z.object({
  event_name: z.string().trim().min(3).max(120).regex(/^[a-z][a-z0-9_.:-]*$/),
  platform: z.enum(["web", "android", "ios", "server"]),
  session_id: z.string().trim().min(8).max(120).optional(),
  app_version: z.string().trim().min(1).max(40).optional(),
  screen: z.string().trim().min(1).max(120).optional(),
  path: z.string().trim().min(1).max(240).optional(),
  entity_type: z.string().trim().min(2).max(80).optional(),
  entity_id: z.string().trim().min(1).max(160).optional(),
  match_room_id: z.string().uuid().optional(),
  tournament_id: z.string().uuid().optional(),
  metadata: z.record(z.unknown()).optional(),
  occurred_at: z.string().datetime().optional()
});

export const analyticsSummaryQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(28)
});

export const analyticsUserSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(120),
  limit: z.coerce.number().int().min(1).max(20).default(10)
});

const notFutureDateTime = z.string().datetime().refine((value) => {
  const time = Date.parse(value);
  return Number.isFinite(time) && time <= Date.now() + 5 * 60 * 1000;
}, "Choose a reporting start date that is not in the future.");

export const updateAnalyticsSettingsSchema = z.object({
  production_activity_starts_at: notFutureDateTime,
  production_revenue_starts_at: notFutureDateTime,
  note: z.string().trim().min(8).max(240)
});

export const excludeAnalyticsUserSchema = z.object({
  user_id: z.string().trim().min(1).max(160),
  reason: z.string().trim().min(4).max(240)
});

export const analyticsExcludedUserParamsSchema = z.object({
  userId: z.string().trim().min(1).max(160)
});
