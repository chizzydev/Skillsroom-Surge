import { z } from "zod";

export const devTokenRequestSchema = z.object({
  id: z.string().min(1).default("dev-player-1"),
  email: z.string().email().optional(),
  role: z.enum(["player", "support", "moderator", "admin", "owner"]).default("player"),
  status: z.enum(["active", "locked", "disabled"]).default("active"),
  ttl_seconds: z.coerce.number().int().positive().max(60 * 60 * 24).optional()
});

const usernameSchema = z
  .string()
  .trim()
  .min(3)
  .max(24)
  .regex(/^[A-Za-z0-9_]+$/, "Username can only contain letters, numbers, and underscores.");

export const registerRequestSchema = z
  .object({
    email: z.string().email().trim().toLowerCase(),
    username: usernameSchema,
    password: z.string().min(10).max(128),
    password_confirm: z.string().min(10).max(128),
    referral_code: z.string().trim().min(4).max(20).regex(/^[A-Za-z0-9]+$/).optional()
  })
  .refine((input) => input.password === input.password_confirm, {
    message: "Passwords do not match.",
    path: ["password_confirm"]
  });

export const loginRequestSchema = z.object({
  identifier: z.string().trim().min(1).max(160),
  password: z.string().min(1).max(128)
});

export const stepUpRequestSchema = z.object({
  password: z.string().min(1).max(128)
});

export const googleAuthRequestSchema = z.object({
  id_token: z.string().min(20),
  referral_code: z.string().trim().min(4).max(20).regex(/^[A-Za-z0-9]+$/).optional()
});

export const refreshRequestSchema = z.object({
  refresh_token: z.string().min(32)
});

export const passwordResetRequestSchema = z.object({
  email: z.string().email().trim().toLowerCase()
});

export const passwordResetCompleteSchema = z.object({
  token: z.string().min(32),
  password: z.string().min(10).max(128)
});

export const emailVerificationRequestSchema = z.object({
  email: z.string().email().trim().toLowerCase()
});

export const emailVerificationCompleteSchema = z.object({
  token: z.string().min(32)
});

export const ownerSetupRequestSchema = z.object({
  email: z.string().email().trim().toLowerCase(),
  password: z.string().min(12).max(128),
  password_confirm: z.string().min(12).max(128).optional(),
  display_name: z.string().trim().min(2).max(80).optional()
}).refine((input) => !input.password_confirm || input.password === input.password_confirm, {
  message: "Passwords do not match.",
  path: ["password_confirm"]
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type StepUpRequest = z.infer<typeof stepUpRequestSchema>;
export type GoogleAuthRequest = z.infer<typeof googleAuthRequestSchema>;
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;
export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;
export type PasswordResetCompleteRequest = z.infer<typeof passwordResetCompleteSchema>;
export type EmailVerificationRequest = z.infer<typeof emailVerificationRequestSchema>;
export type EmailVerificationCompleteRequest = z.infer<typeof emailVerificationCompleteSchema>;
export type OwnerSetupRequest = z.infer<typeof ownerSetupRequestSchema>;
