import type { Request, Response } from "express";
import { evidenceUploadService } from "../services/evidenceUploadService.js";
import { evidenceAuditService } from "../services/evidenceAuditService.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { buildRequestContext } from "../utils/requestMeta.js";

function requireUser(req: Request) {
  if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  return req.authUser;
}

function requireRawBody(req: Request) {
  if (!Buffer.isBuffer(req.body)) {
    throw new AppError("Upload content must be sent as application/octet-stream.", 415, "EVIDENCE_UPLOAD_CONTENT_TYPE");
  }
  return req.body;
}

function requireUploadId(req: Request) {
  const uploadId = req.params.uploadId;
  if (typeof uploadId !== "string") throw new AppError("Upload session was not found.", 404, "EVIDENCE_UPLOAD_NOT_FOUND");
  return uploadId;
}

function requireFileName(req: Request) {
  const fileName = req.params.fileName;
  if (typeof fileName !== "string") throw new AppError("Evidence file was not found.", 404, "EVIDENCE_FILE_NOT_FOUND");
  return fileName;
}

function auditActionForError(error: unknown) {
  if (!(error instanceof AppError)) return { action: "not_found" as const, reason: "unexpected_error", statusCode: 500 };
  if (error.code === "EVIDENCE_FILE_INVALID") return { action: "invalid_request" as const, reason: "invalid_filename", statusCode: error.statusCode };
  if (error.code === "EVIDENCE_METADATA_MISMATCH") return { action: "metadata_mismatch" as const, reason: "metadata_mismatch", statusCode: error.statusCode };
  if (error.code === "EVIDENCE_FILE_NOT_ACTIVE") return { action: "quarantined" as const, reason: "not_active", statusCode: error.statusCode };
  if (error.code === "EVIDENCE_RETENTION_EXPIRED") return { action: "retention_expired" as const, reason: "retention_expired", statusCode: error.statusCode };
  if (error.code === "EVIDENCE_FILE_FORBIDDEN") return { action: "denied" as const, reason: "access_denied", statusCode: error.statusCode };
  return { action: "not_found" as const, reason: "not_found", statusCode: error.statusCode };
}

async function recordEvidenceAuditSafe(input: Parameters<typeof evidenceAuditService.recordAccess>[0]) {
  try {
    await evidenceAuditService.recordAccess(input);
  } catch {
    // Opening evidence should not fail just because the audit sink is temporarily unavailable.
  }
}

type ByteRange = { start: number; end: number };

function parseByteRange(header: Request["headers"]["range"], size: number): ByteRange | "invalid" | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) return null;
  if (!Number.isSafeInteger(size) || size <= 0) return "invalid";

  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match) return "invalid";

  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return "invalid";

  if (!startRaw) {
    const suffixLength = Number(endRaw);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return "invalid";
    return { start: Math.max(size - suffixLength, 0), end: size - 1 };
  }

  const start = Number(startRaw);
  const end = endRaw ? Number(endRaw) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) {
    return "invalid";
  }

  return { start, end: Math.min(end, size - 1) };
}

export const evidenceUploadController = {
  initiate: async (req: Request, res: Response) => {
    const result = await evidenceUploadService.initiate({
      actor: requireUser(req),
      input: req.body
    });
    res.status(201).json(ok(result));
  },

  storeContent: async (req: Request, res: Response) => {
    const result = await evidenceUploadService.storeContent({
      actor: requireUser(req),
      uploadId: requireUploadId(req),
      bytes: requireRawBody(req)
    });
    res.json(ok(result));
  },

  complete: async (req: Request, res: Response) => {
    const result = await evidenceUploadService.complete({
      actor: requireUser(req),
      uploadId: requireUploadId(req)
    });
    res.json(ok(result));
  },

  readFile: async (req: Request, res: Response) => {
    const actor = requireUser(req);
    const fileName = requireFileName(req);
    try {
      const result = await evidenceUploadService.readFile({ actor, fileName });
      await recordEvidenceAuditSafe({
        actor,
        context: buildRequestContext(req),
        fileName: result.metadata.fileName,
        storage: "hardened",
        action: "allowed",
        reason: result.accessReason,
        statusCode: 200,
        contextType: result.metadata.contextType === "wallet" ? undefined : result.metadata.contextType,
        contextId: result.metadata.contextId,
        uploadedByUserId: result.metadata.uploadedByUserId,
        evidenceType: result.metadata.evidenceType,
        mimeType: result.metadata.mimeType,
        byteSize: result.metadata.byteSize,
        sha256: result.metadata.sha256,
        retentionState: result.retentionState,
        retainUntil: result.metadata.retention?.retainUntil,
        legalHold: result.metadata.retention?.legalHold
      });

      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("Content-Disposition", `inline; filename="${result.metadata.fileName}"`);
      res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' blob:; media-src 'self' blob:; style-src 'none'; script-src 'none'; sandbox");
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Evidence-Access", result.accessReason);
      res.setHeader("X-Evidence-Retention-State", result.retentionState);
      if (result.metadata.retention?.retainUntil) res.setHeader("X-Evidence-Retain-Until", result.metadata.retention.retainUntil);
      res.setHeader("Accept-Ranges", "bytes");

      const range = parseByteRange(req.headers.range, result.file.byteLength);
      if (range === "invalid") {
        res.setHeader("Content-Range", `bytes */${result.file.byteLength}`);
        res.status(416).send();
        return;
      }

      if (range) {
        const chunk = result.file.subarray(range.start, range.end + 1);
        res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${result.file.byteLength}`);
        res.setHeader("Content-Length", chunk.byteLength.toString());
        res.status(206).send(chunk);
        return;
      }

      res.setHeader("Content-Length", result.file.byteLength.toString());
      res.status(200).send(result.file);
    } catch (error) {
      const audit = auditActionForError(error);
      await recordEvidenceAuditSafe({
        actor,
        context: buildRequestContext(req),
        fileName,
        storage: "hardened",
        action: audit.action,
        reason: audit.reason,
        statusCode: audit.statusCode
      });
      throw error;
    }
  }
};
