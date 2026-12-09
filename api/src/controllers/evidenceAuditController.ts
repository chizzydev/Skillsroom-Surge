import type { Request, Response } from "express";
import { evidenceAuditService } from "../services/evidenceAuditService.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { buildRequestContext } from "../utils/requestMeta.js";

function requireUser(req: Request) {
  if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  return req.authUser;
}

export const evidenceAuditController = {
  recordAccess: async (req: Request, res: Response) => {
    const result = await evidenceAuditService.recordAccess({
      actor: requireUser(req),
      context: buildRequestContext(req),
      fileName: req.body.file_name,
      storage: req.body.storage,
      action: req.body.action,
      reason: req.body.reason,
      statusCode: req.body.status_code,
      contextType: req.body.context_type,
      contextId: req.body.context_id,
      uploadedByUserId: req.body.uploaded_by_user_id,
      evidenceType: req.body.evidence_type,
      mimeType: req.body.mime_type,
      byteSize: req.body.byte_size,
      sha256: req.body.sha256,
      retentionState: req.body.retention_state,
      retainUntil: req.body.retain_until,
      legalHold: req.body.legal_hold
    });
    res.status(201).json(ok(result));
  },

  listAccessEvents: async (req: Request, res: Response) => {
    const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;
    const fileName = typeof req.query.file_name === "string" ? req.query.file_name : undefined;
    res.json(ok(await evidenceAuditService.listEvidenceAccessEvents({ limit, fileName })));
  }
};
