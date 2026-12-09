import { z } from "zod";

export const upsertProfileSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9_]+$/, "Username may only contain letters, numbers, and underscores."),
  display_name: z.string().trim().min(2).max(80).optional(),
  region: z.string().trim().min(2).max(40).default("NG"),
  city: z.string().trim().min(2).max(80).optional(),
  campus: z.string().trim().min(2).max(120).optional(),
  timezone: z.string().trim().min(3).max(80).default("Africa/Lagos"),
  bio: z.string().trim().max(180).optional(),
  avatar_url: z.string().url().optional(),
  visibility: z.enum(["private", "room_participants", "public"]).default("room_participants"),
  age_confirmed: z.boolean().default(false),
  metadata: z.record(z.unknown()).optional()
});

export const upsertGameAccountSchema = z.object({
  game_slug: z.string().trim().min(2).max(80).default("free-fire"),
  handle: z.string().trim().min(2).max(80),
  external_uid: z.string().trim().min(2).max(120).optional(),
  platform: z.string().trim().min(2).max(40).default("mobile"),
  region: z.string().trim().min(2).max(40).default("NG"),
  is_primary: z.boolean().default(true),
  metadata: z.record(z.unknown()).optional()
});

export const upsertPayoutProfileSchema = z.object({
  recipient_name: z.string().trim().min(2).max(120),
  bank_name: z.string().trim().min(2).max(120),
  account_number: z.string().trim().regex(/^\d{6,20}$/, "Account number must be 6 to 20 digits."),
  bank_code: z.string().trim().min(2).max(40).optional(),
  payout_note: z.string().trim().max(240).optional(),
  currency: z.string().trim().min(3).max(8).default("NGN"),
  metadata: z.record(z.unknown()).optional()
});

export const userIdParamsSchema = z.object({
  userId: z.string().min(1).max(160)
});

export const gameAccountParamsSchema = z.object({
  accountId: z.string().uuid()
});

export const adminGameAccountQuerySchema = z.object({
  status: z.enum(["pending", "verified", "rejected", "disabled"]).optional()
});

export const reviewGameAccountSchema = z.object({
  status: z.enum(["verified", "rejected", "disabled", "pending"]),
  verification_notes: z.string().trim().max(240).optional()
});
