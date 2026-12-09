import { z } from "zod";
import { appEvidenceUriSchema } from "./evidenceUri.js";

const proofUriSchema = appEvidenceUriSchema("Proof must be a hardened Skillsroom evidence file or an HTTP(S) URL.");

export const submitWalletTopupSchema = z.object({
  amount_minor: z.coerce.number().int().min(10_000).max(100_000_000),
  collection_bank_name: z.string().trim().min(2).max(120),
  collection_account_number: z.string().trim().regex(/^\d{6,20}$/, "Collection account number must be 6 to 20 digits."),
  collection_account_name: z.string().trim().min(2).max(120),
  transfer_reference: z.string().trim().min(3).max(120).optional(),
  sender_account_name: z.string().trim().min(2).max(120).optional(),
  sender_bank_name: z.string().trim().min(2).max(120).optional(),
  proof_url: proofUriSchema,
  proof_note: z.string().trim().min(2).max(500).optional(),
  metadata: z.record(z.unknown()).optional()
});

export const listWalletTopupsQuerySchema = z.object({
  status: z.enum(["submitted", "approved", "rejected", "cancelled"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25)
});

export const listWalletPayoutsQuerySchema = z.object({
  status: z.enum(["requested", "approved", "paid", "rejected", "cancelled", "failed"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25)
});

export const walletDashboardQuerySchema = z.object({
  user_id: z.string().trim().min(1).max(160).optional(),
  match_room_id: z.string().uuid().optional(),
  tournament_id: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25)
});

export const walletTopupParamsSchema = z.object({
  id: z.string().uuid()
});

export const walletPayoutParamsSchema = z.object({
  id: z.string().uuid()
});

export const reviewWalletTopupSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().min(2).max(500).optional()
});

export const reviewWalletPayoutSchema = z.object({
  decision: z.enum(["mark_paid", "reject"]),
  payment_reference: z.string().trim().min(2).max(160).optional(),
  note: z.string().trim().min(2).max(500).optional()
}).superRefine((value, ctx) => {
  if (value.decision === "mark_paid" && !value.payment_reference) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["payment_reference"],
      message: "Add the bank transfer reference before marking this payout paid."
    });
  }

  if (value.decision === "reject" && !value.note) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["note"],
      message: "Add a short reason before rejecting this payout."
    });
  }
});

export const requestWalletPayoutSchema = z.object({
  amount_minor: z.coerce.number().int().min(10_000).max(100_000_000),
  payout_recipient_name: z.string().trim().min(2).max(120),
  payout_bank_name: z.string().trim().min(2).max(120),
  payout_account_number: z.string().trim().regex(/^\d{6,20}$/, "Payout account number must be 6 to 20 digits."),
  payout_bank_code: z.string().trim().min(2).max(40).optional(),
  payout_note: z.string().trim().max(240).optional(),
  metadata: z.record(z.unknown()).optional()
});
