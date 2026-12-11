import { z } from "zod";
import { appEvidenceUriSchema } from "./evidenceUri.js";

const evidenceUriSchema = appEvidenceUriSchema(
  "Evidence must be a hardened Skillsroom evidence file or an HTTP(S) URL.",
);

const evidenceItemSchema = z
  .object({
    evidence_type: z.enum(["screenshot", "video", "link", "note"]),
    uri: evidenceUriSchema.optional(),
    title: z.string().trim().min(2).max(120).optional(),
    notes: z.string().trim().min(2).max(500).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.evidence_type !== "note" && !value.uri) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Evidence URI is required for screenshots, videos, and links.",
        path: ["uri"],
      });
    }
  });

export const submitResultClaimSchema = z.object({
  claimed_winner_participant_id: z.string().uuid(),
  score_summary: z.string().trim().min(2).max(80).optional(),
  note: z.string().trim().min(2).max(500).optional(),
  evidence: z
    .array(evidenceItemSchema)
    .min(1)
    .max(6)
    .refine((items) => items.some((item) => item.evidence_type === "screenshot" && Boolean(item.uri)), {
      message: "Upload at least one image as result proof.",
    }),
});

export const respondToResultClaimSchema = z.object({
  response: z.enum(["agree", "dispute"]),
  note: z.string().trim().min(2).max(500).optional(),
  evidence: z.array(evidenceItemSchema).max(6).optional(),
});

export const listResultClaimsQuerySchema = z.object({
  status: z
    .enum(["submitted", "opponent_agreed", "opponent_disputed", "admin_approved", "admin_rejected", "withdrawn"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const resultClaimParamsSchema = z.object({
  id: z.string().uuid(),
});

export const reviewResultClaimSchema = z.object({
  decision: z.enum([
    "approve_claim",
    "approve_disputed_claim",
    "award_opponent_after_dispute_review",
    "approve_no_response",
    "opponent_timeout_awarded",
    "reject_claim",
    "mark_disputed",
    "void_match",
  ]),
  note: z.string().trim().min(2).max(500).optional(),
});

export const requestMoreResultProofSchema = z.object({
  target: z.enum(["claimant", "opponent", "both"]),
  message: z.string().trim().min(10).max(800),
});

export const resultProofRequestParamsSchema = z.object({
  id: z.string().uuid(),
});

export const respondToResultProofRequestSchema = z.object({
  note: z.string().trim().min(2).max(500).optional(),
  evidence: z.array(evidenceItemSchema).min(1).max(6),
});
