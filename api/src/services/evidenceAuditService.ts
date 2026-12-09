import { securityEventQueries } from "../db/queries/securityEventQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type { AuthAttemptContext } from "../types/auth.js";

type EvidenceAccessAuditInput = {
  actor: AuthenticatedUser;
  context: AuthAttemptContext;
  fileName: string;
  storage: "hardened" | "legacy" | "invalid";
  action:
    | "allowed"
    | "denied"
    | "invalid_request"
    | "metadata_mismatch"
    | "not_found"
    | "retention_expired"
    | "legal_hold_applied"
    | "legal_hold_released"
    | "exported"
    | "chain_reviewed"
    | "quarantined"
    | "restored"
    | "deletion_requested"
    | "deletion_approved"
    | "deletion_rejected"
    | "deleted";
  reason: string;
  statusCode: number;
  contextType?: "match_room" | "tournament";
  contextId?: string;
  uploadedByUserId?: string;
  evidenceType?: "screenshot" | "video" | "link" | "note";
  mimeType?: string;
  byteSize?: number;
  sha256?: string;
  retentionState?: "active" | "expired" | "legal_hold" | "legacy_unclassified";
  retainUntil?: string;
  legalHold?: boolean;
};

function eventNameForAction(action: EvidenceAccessAuditInput["action"]) {
  return `evidence.access.${action}`;
}

function severityForAction(action: EvidenceAccessAuditInput["action"]) {
  return action === "allowed" ||
    action === "legal_hold_applied" ||
    action === "legal_hold_released" ||
    action === "exported" ||
    action === "chain_reviewed" ||
    action === "restored" ||
    action === "deletion_requested" ||
    action === "deletion_approved" ||
    action === "deletion_rejected"
    ? "info"
    : "warning";
}

export const evidenceAuditService = {
  async recordAccess(input: EvidenceAccessAuditInput) {
    const event = await securityEventQueries.create({
      event: eventNameForAction(input.action),
      severity: severityForAction(input.action),
      actorUserId: input.actor.id,
      actorRole: input.actor.role,
      targetUserId: input.uploadedByUserId,
      requestId: input.context.requestId,
      ipAddress: input.context.ipAddress,
      userAgent: input.context.userAgent,
      requestMethod: input.context.method,
      requestPath: input.context.path,
      metadata: {
        file_name: input.fileName,
        storage: input.storage,
        action: input.action,
        reason: input.reason,
        status_code: input.statusCode,
        context_type: input.contextType,
        context_id: input.contextId,
        evidence_type: input.evidenceType,
        mime_type: input.mimeType,
        byte_size: input.byteSize,
        sha256: input.sha256,
        retention_state: input.retentionState,
        retain_until: input.retainUntil,
        legal_hold: input.legalHold
      }
    });

    return { event };
  },

  async listEvidenceAccessEvents(input: { limit?: number; fileName?: string } = {}) {
    const events = await securityEventQueries.listByEventPrefix({
      eventPrefix: "evidence.access.",
      limit: input.limit,
      fileName: input.fileName
    });
    return { events };
  }
};
