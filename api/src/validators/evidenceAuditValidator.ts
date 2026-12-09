import { z } from "zod";

export const evidenceAccessAuditSchema = z.object({
  file_name: z.string().min(1).max(180),
  storage: z.enum(["hardened", "legacy", "invalid"]),
  action: z.enum([
    "allowed",
    "denied",
    "invalid_request",
    "metadata_mismatch",
    "not_found",
    "retention_expired",
    "legal_hold_applied",
    "legal_hold_released",
    "exported",
    "chain_reviewed",
    "quarantined",
    "restored",
    "deletion_requested",
    "deletion_approved",
    "deletion_rejected",
    "deleted"
  ]),
  reason: z.string().min(1).max(80),
  status_code: z.number().int().min(100).max(599),
  context_type: z.enum(["match_room", "tournament"]).optional(),
  context_id: z.string().min(1).max(120).optional(),
  uploaded_by_user_id: z.string().min(1).max(120).optional(),
  evidence_type: z.enum(["screenshot", "video", "link", "note"]).optional(),
  mime_type: z.string().min(1).max(120).optional(),
  byte_size: z.number().int().nonnegative().optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
  retention_state: z.enum(["active", "expired", "legal_hold", "legacy_unclassified"]).optional(),
  retain_until: z.string().datetime().optional(),
  legal_hold: z.boolean().optional()
});

export const evidenceAuditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  file_name: z.string().min(1).max(180).optional()
});
