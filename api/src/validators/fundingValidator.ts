import { z } from "zod";
import { appEvidenceUriSchema } from "./evidenceUri.js";

const proofUriSchema = appEvidenceUriSchema("Proof must be a hardened Skillsroom evidence file or an HTTP(S) URL.");

export const submitManualFundingSchema = z.object({
  amount_minor: z.coerce.number().int().min(10_000).max(10_000_000),
  collection_bank_name: z.string().trim().min(2).max(120),
  collection_account_number: z.string().trim().regex(/^\d{6,20}$/, "Collection account number must be 6 to 20 digits."),
  collection_account_name: z.string().trim().min(2).max(120),
  transfer_reference: z.string().trim().min(3).max(120).optional(),
  sender_account_name: z.string().trim().min(2).max(120),
  sender_bank_name: z.string().trim().min(2).max(120),
  payout_recipient_name: z.string().trim().min(2).max(120).optional(),
  payout_bank_name: z.string().trim().min(2).max(120).optional(),
  payout_account_number: z.string().trim().regex(/^\d{6,20}$/, "Payout account number must be 6 to 20 digits.").optional(),
  payout_bank_code: z.string().trim().min(2).max(40).optional(),
  payout_note: z.string().trim().max(240).optional(),
  proof_url: proofUriSchema,
  proof_note: z.string().trim().min(2).max(500).optional()
}).superRefine((value, ctx) => {
  const anyPayoutField = Boolean(
    value.payout_recipient_name ||
    value.payout_bank_name ||
    value.payout_account_number ||
    value.payout_bank_code ||
    value.payout_note
  );

  if (!anyPayoutField) return;

  if (!value.payout_recipient_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payout_recipient_name"], message: "Recipient name is required when adding payout instructions." });
  }
  if (!value.payout_bank_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payout_bank_name"], message: "Bank name is required when adding payout instructions." });
  }
  if (!value.payout_account_number) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payout_account_number"], message: "Account number is required when adding payout instructions." });
  }
});

export const payRoomWithBalanceSchema = z.object({}).strict();

export const listFundingSubmissionsQuerySchema = z.object({
  status: z.enum(["submitted", "approved", "rejected", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const fundingSubmissionParamsSchema = z.object({
  id: z.string().uuid()
});

export const reviewFundingSubmissionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().min(2).max(500).optional()
});
