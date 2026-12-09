import { z } from "zod";

import { appEvidenceUriSchema } from "./evidenceUri.js";

const proofUriSchema = appEvidenceUriSchema("Settlement proof must be a hardened Skillsroom evidence file or an HTTP(S) URL.");

export const reserveSettlementSchema = z.object({
  match_room_id: z.string().uuid(),
  notes: z.string().trim().min(2).max(500).optional()
});

export const completePayoutSchema = z.object({
  payout_reference: z.string().trim().min(1).max(160).optional(),
  completion_proof_url: proofUriSchema
}).superRefine((value, ctx) => {
  if (value.completion_proof_url) return;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ["completion_proof_url"],
    message: "Provide a payout proof file or fallback link."
  });
});

export const reserveRefundsSchema = z.object({
  match_room_id: z.string().uuid(),
  reason: z.string().trim().min(3).max(500)
});

export const completeRefundSchema = z.object({
  refund_reference: z.string().trim().min(1).max(160).optional(),
  completion_proof_url: proofUriSchema
}).superRefine((value, ctx) => {
  if (value.completion_proof_url) return;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ["completion_proof_url"],
    message: "Provide a refund proof file or fallback link."
  });
});

const instructionEditorSchema = z.object({
  recipient_name: z.string().trim().min(2).max(120).optional(),
  bank_name: z.string().trim().min(2).max(120).optional(),
  account_number: z.string().trim().regex(/^\d{6,20}$/, "Account number must be 6 to 20 digits.").optional(),
  bank_code: z.string().trim().min(2).max(40).optional(),
  payout_note: z.string().trim().max(240).optional(),
  use_fallback: z.boolean().optional()
}).superRefine((value, ctx) => {
  if (value.use_fallback) return;

  if (!value.recipient_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["recipient_name"], message: "Recipient name is required." });
  }
  if (!value.bank_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["bank_name"], message: "Bank name is required." });
  }
  if (!value.account_number) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["account_number"], message: "Account number is required." });
  }
});

export const updatePayoutInstructionsSchema = instructionEditorSchema;
export const updateRefundInstructionsSchema = instructionEditorSchema;

export const payoutParamsSchema = z.object({
  id: z.string().uuid()
});

export const refundParamsSchema = z.object({
  id: z.string().uuid()
});

export const settlementQueueQuerySchema = z.object({
  status: z.enum(["reserved", "payout_pending", "completed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const payoutQueueQuerySchema = z.object({
  status: z.enum(["queued", "completed", "failed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const refundQueueQuerySchema = z.object({
  status: z.enum(["queued", "completed", "failed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const tournamentSettlementQueueQuerySchema = z.object({
  status: z.enum(["payout_pending", "completed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const tournamentPayoutQueueQuerySchema = z.object({
  status: z.enum(["queued", "completed", "failed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const tournamentRefundQueueQuerySchema = z.object({
  status: z.enum(["queued", "completed", "failed", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});
