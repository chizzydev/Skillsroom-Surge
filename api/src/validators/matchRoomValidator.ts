import { z } from "zod";

export const createMatchRoomSchema = z.object({
  game_slug: z.string().trim().min(2).max(80),
  ruleset_slug: z.string().trim().min(2).max(120),
  entry_amount_minor: z.coerce.number().int().min(0).max(10_000_000),
  commission_bps: z.coerce.number().int().min(0).max(3000).default(1000),
  title: z.string().trim().min(2).max(120).optional(),
  expires_at: z.string().datetime().optional(),
  metadata: z.record(z.unknown()).optional(),
  open_on_create: z.coerce.boolean().default(false)
});

export const challengeSkillLevelSchema = z.enum(["beginner", "casual", "competitive", "expert", "any"]);
export const challengeVisibilitySchema = z.enum(["public", "private"]);

export const createMatchChallengeSchema = z.object({
  game_slug: z.string().trim().min(2).max(80),
  ruleset_slug: z.string().trim().min(2).max(120),
  entry_amount_minor: z.coerce.number().int().min(0).max(10_000_000),
  commission_bps: z.coerce.number().int().min(0).max(3000).default(1000),
  title: z.string().trim().min(2).max(120).optional(),
  visibility: challengeVisibilitySchema.default("public"),
  platform: z.string().trim().min(2).max(40),
  region: z.string().trim().min(2).max(80),
  skill_level: challengeSkillLevelSchema.default("any"),
  expires_at: z.string().datetime().optional()
});

export const listMatchChallengesQuerySchema = z.object({
  game_slug: z.string().trim().min(2).max(80).optional(),
  platform: z.string().trim().min(2).max(40).optional(),
  region: z.string().trim().min(2).max(80).optional(),
  skill_level: challengeSkillLevelSchema.optional(),
  visibility: challengeVisibilitySchema.optional(),
  scope: z.enum(["mine"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24)
});

export const matchChallengeParamsSchema = z.object({
  challengeId: z.string().uuid()
});

export const transitionMatchRoomSchema = z.object({
  to_status: z.enum([
    "draft",
    "open",
    "awaiting_funding",
    "funding_review",
    "funded",
    "active",
    "awaiting_results",
    "under_review",
    "disputed",
    "settlement_pending",
    "completed",
    "cancelled",
    "refunded",
    "voided"
  ]),
  reason: z.string().trim().min(3).max(160),
  metadata: z.record(z.unknown()).optional()
});

export const joinMatchRoomSchema = z.object({
  room_code: z.string().trim().min(4).max(16).transform((value) => value.toUpperCase())
});

export const listMatchRoomsQuerySchema = z.object({
  view: z.enum(["list", "full"]).default("full"),
  cursor: z.string().trim().min(1).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  status: z
    .enum([
      "draft",
      "open",
      "awaiting_funding",
      "funding_review",
      "funded",
      "active",
      "awaiting_results",
      "under_review",
      "disputed",
      "settlement_pending",
      "completed",
      "cancelled",
      "refunded",
      "voided"
    ])
    .optional()
});

export const matchRoomDetailQuerySchema = z.object({
  view: z.enum(["shell", "summary", "full"]).default("full")
});

export const matchRoomParamsSchema = z.object({
  id: z.string().uuid()
});
