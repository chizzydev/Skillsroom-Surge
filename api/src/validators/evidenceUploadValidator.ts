import { z } from "zod";

export const evidenceUploadContextSchema = z.enum(["match_room", "tournament", "wallet"]);

export const initiateEvidenceUploadSchema = z.object({
  context_type: evidenceUploadContextSchema,
  context_id: z.string().trim().min(1).max(120),
  original_name: z.string().trim().min(1).max(180).optional(),
  mime_type: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "video/quicktime"]),
  byte_size: z.coerce.number().int().positive().max(80 * 1024 * 1024).optional()
});

export const evidenceUploadParamsSchema = z.object({
  uploadId: z.string().uuid()
});

export const evidenceFileParamsSchema = z.object({
  fileName: z.string().trim().regex(/^evidence-v1_[a-zA-Z0-9_-]{1,80}_[a-zA-Z0-9_-]{1,80}_[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm|mov)$/i)
});

export type InitiateEvidenceUploadInput = z.infer<typeof initiateEvidenceUploadSchema>;
