import crypto from "node:crypto";
import path from "node:path";
import { env } from "../config/env.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { tournamentQueries } from "../db/queries/tournamentQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import type { InitiateEvidenceUploadInput } from "../validators/evidenceUploadValidator.js";
import { evidenceObjectStorageProvider } from "./evidenceObjectStorageService.js";
import { dbPool } from "../config/db.js";

type EvidenceType = "screenshot" | "video";
type EvidenceContextType = "match_room" | "tournament" | "wallet";

type EvidenceRule = {
  extension: "jpg" | "png" | "webp" | "mp4" | "webm" | "mov";
  evidenceType: EvidenceType;
  maxBytes: number;
  matches: (bytes: Buffer) => boolean;
};

type UploadSession = {
  id: string;
  userId: string;
  contextType: EvidenceContextType;
  contextId: string;
  originalName?: string;
  mimeType: string;
  declaredByteSize?: number;
  status: "initiated" | "uploaded";
  createdAt: string;
  expiresAt: string;
};

export type StoredEvidenceMetadata = {
  version: number;
  fileName: string;
  contextId: string;
  contextType: EvidenceContextType;
  uploadedByUserId: string;
  mimeType: string;
  evidenceType: EvidenceType;
  byteSize: number;
  sha256: string;
  createdAt: string;
  retention?: {
    retainUntil?: string;
    legalHold?: boolean;
  };
  cleanup?: {
    status?: string;
  };
};

const evidenceFileNamePattern = /^evidence-v1_[a-zA-Z0-9_-]{1,80}_[a-zA-Z0-9_-]{1,80}_[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm|mov)$/i;
const allowedTypes = new Map<string, EvidenceRule>([
  ["image/jpeg", { extension: "jpg", evidenceType: "screenshot", maxBytes: 8 * 1024 * 1024, matches: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff }],
  ["image/png", { extension: "png", evidenceType: "screenshot", maxBytes: 8 * 1024 * 1024, matches: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) }],
  ["image/webp", { extension: "webp", evidenceType: "screenshot", maxBytes: 8 * 1024 * 1024, matches: (bytes) => bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP" }],
  ["video/mp4", { extension: "mp4", evidenceType: "video", maxBytes: 80 * 1024 * 1024, matches: (bytes) => bytes.subarray(4, 8).toString("ascii") === "ftyp" }],
  ["video/webm", { extension: "webm", evidenceType: "video", maxBytes: 80 * 1024 * 1024, matches: (bytes) => bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) }],
  ["video/quicktime", { extension: "mov", evidenceType: "video", maxBytes: 80 * 1024 * 1024, matches: (bytes) => bytes.subarray(4, 8).toString("ascii") === "ftyp" }]
]);

function safeSegment(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "unknown";
}

function ensureRule(mimeType: string) {
  const rule = allowedTypes.get(mimeType);
  if (!rule) throw new AppError("This file type is not supported for evidence uploads.", 415, "EVIDENCE_TYPE_UNSUPPORTED");
  return rule;
}

function assertOwnSession(session: UploadSession, actor: AuthenticatedUser) {
  if (session.userId !== actor.id) {
    throw new AppError("This upload session does not belong to you.", 403, "EVIDENCE_UPLOAD_FORBIDDEN");
  }

  if (Date.parse(session.expiresAt) <= Date.now()) {
    throw new AppError("This upload session has expired. Start a new upload.", 410, "EVIDENCE_UPLOAD_EXPIRED");
  }
}

async function readSession(uploadId: string) {
  try {
    return JSON.parse(await evidenceObjectStorageProvider().readUploadSession(uploadId)) as UploadSession;
  } catch {
    throw new AppError("Upload session was not found.", 404, "EVIDENCE_UPLOAD_NOT_FOUND");
  }
}

async function writeSession(session: UploadSession) {
  await evidenceObjectStorageProvider().writeUploadSession(session.id, session);
}

function metadataRetentionReason(contextType: EvidenceContextType) {
  if (contextType === "wallet") return "wallet_topup_proof";
  if (contextType === "tournament") return "tournament_evidence";
  return "match_room_evidence";
}

function buildPublicUrl(fileName: string) {
  return `/api/evidence-files/${fileName}`;
}

function extensionContentType(fileName: string) {
  const extension = path.extname(fileName).toLowerCase();
  for (const [mimeType, rule] of allowedTypes.entries()) {
    if (`.${rule.extension}` === extension) return mimeType;
  }
  return "application/octet-stream";
}

function isActiveOperator(actor: AuthenticatedUser) {
  return actor.status === "active" && ["support", "moderator", "admin", "owner"].includes(actor.role);
}

async function canOpenMatchRoomEvidence(actor: AuthenticatedUser, matchRoomId: string) {
  const shell = await matchRoomQueries.findShellById(matchRoomId);
  if (!shell?.room) return { allowed: false, reason: "match_room_unavailable" };
  if (shell.room.created_by_user_id === actor.id) return { allowed: true, reason: "match_room_creator" };
  const activeParticipant = shell.participants.some(
    (participant) =>
      participant.user_id === actor.id &&
      ["reserved", "joined"].includes(participant.participant_status)
  );
  return activeParticipant
    ? { allowed: true, reason: "match_room_participant" }
    : { allowed: false, reason: "match_room_forbidden" };
}

async function canOpenTournamentEvidence(actor: AuthenticatedUser, tournamentId: string) {
  const tournament = await tournamentQueries.findSummaryById(tournamentId);
  if (!tournament) return { allowed: false, reason: "tournament_unavailable" };
  if (tournament.created_by_user_id === actor.id) return { allowed: true, reason: "tournament_creator" };
  const host = await tournamentQueries.findActiveHostForUser(tournamentId, actor.id);
  return host
    ? { allowed: true, reason: "tournament_host" }
    : { allowed: false, reason: "tournament_forbidden" };
}

async function decideEvidenceAccess(actor: AuthenticatedUser, metadata: StoredEvidenceMetadata) {
  if (metadata.uploadedByUserId === actor.id) return { allowed: true, reason: "uploader" };
  if (isActiveOperator(actor)) return { allowed: true, reason: "operator" };
  if (metadata.contextType === "match_room") return canOpenMatchRoomEvidence(actor, metadata.contextId);
  if (metadata.contextType === "tournament") return canOpenTournamentEvidence(actor, metadata.contextId);
  return { allowed: false, reason: "unknown_context" };
}

async function readMetadata(fileName: string) {
  try {
    return JSON.parse(await evidenceObjectStorageProvider().readMetadata(fileName)) as StoredEvidenceMetadata;
  } catch {
    throw new AppError("Evidence file was not found.", 404, "EVIDENCE_FILE_NOT_FOUND");
  }
}

export const evidenceUploadService = {
  initiate: async ({ actor, input }: { actor: AuthenticatedUser; input: InitiateEvidenceUploadInput }) => {
    const rule = ensureRule(input.mime_type);
    if (input.byte_size && input.byte_size > rule.maxBytes) {
      throw new AppError("This evidence file is too large.", 413, "EVIDENCE_FILE_TOO_LARGE");
    }

    const id = crypto.randomUUID();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + env.EVIDENCE_UPLOAD_SESSION_TTL_MINUTES * 60 * 1000);
    const session: UploadSession = {
      id,
      userId: actor.id,
      contextType: input.context_type,
      contextId: input.context_id,
      originalName: input.original_name,
      mimeType: input.mime_type,
      declaredByteSize: input.byte_size,
      status: "initiated",
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString()
    };

    await writeSession(session);

    return {
      upload: {
        id,
        status: session.status,
        method: "PUT",
        upload_url: `/evidence/uploads/${id}/content`,
        expires_at: session.expiresAt,
        max_bytes: rule.maxBytes,
        mime_type: input.mime_type
      }
    };
  },

  storeContent: async ({ actor, uploadId, bytes }: { actor: AuthenticatedUser; uploadId: string; bytes: Buffer }) => {
    const session = await readSession(uploadId);
    assertOwnSession(session, actor);
    const rule = ensureRule(session.mimeType);

    if (!Buffer.isBuffer(bytes) || bytes.byteLength === 0) {
      throw new AppError("Upload content is required.", 400, "EVIDENCE_UPLOAD_EMPTY");
    }

    if (bytes.byteLength > rule.maxBytes) {
      throw new AppError("This evidence file is too large.", 413, "EVIDENCE_FILE_TOO_LARGE");
    }

    await evidenceObjectStorageProvider().writeUploadBytes(uploadId, bytes);
    await writeSession({ ...session, status: "uploaded" });

    return {
      upload: {
        id: uploadId,
        status: "uploaded" as const,
        byte_size: bytes.byteLength
      }
    };
  },

  complete: async ({ actor, uploadId }: { actor: AuthenticatedUser; uploadId: string }) => {
    const session = await readSession(uploadId);
    assertOwnSession(session, actor);
    const rule = ensureRule(session.mimeType);

    let bytes: Buffer;
    try {
      bytes = await evidenceObjectStorageProvider().readUploadBytes(uploadId);
    } catch {
      throw new AppError("Upload content has not been received yet.", 409, "EVIDENCE_UPLOAD_INCOMPLETE");
    }

    if (bytes.byteLength > rule.maxBytes) {
      throw new AppError("This evidence file is too large.", 413, "EVIDENCE_FILE_TOO_LARGE");
    }

    if (!rule.matches(bytes)) {
      throw new AppError("The uploaded file does not match the declared media type.", 422, "EVIDENCE_FILE_SIGNATURE_MISMATCH");
    }

    const fileId = crypto.randomUUID();
    const fileName = `evidence-v1_${safeSegment(session.contextId)}_${safeSegment(actor.id)}_${fileId}.${rule.extension}`;
    const storageProvider = evidenceObjectStorageProvider();
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    const createdAt = new Date().toISOString();
    const retainUntil = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
    const metadata = {
      version: 1,
      fileName,
      contextId: session.contextId,
      contextType: session.contextType,
      uploadedByUserId: actor.id,
      mimeType: session.mimeType,
      evidenceType: rule.evidenceType,
      byteSize: bytes.byteLength,
      sha256,
      createdAt,
      retention: {
        policyId: "closed_beta_evidence_retention_v1",
        retentionDays: 180,
        retainUntil,
        legalHold: false,
        reason: metadataRetentionReason(session.contextType)
      },
      cleanup: {
        policyId: "closed_beta_evidence_cleanup_v1",
        status: "active"
      },
      storage: {
        provider: storageProvider.name,
        objectKey: storageProvider.objectKey(fileName),
        metadataObjectKey: storageProvider.metadataObjectKey(fileName)
      }
    };

    await storageProvider.writeActiveFile(fileName, bytes, { contentType: session.mimeType, exclusive: true });
    await storageProvider.writeMetadata(fileName, metadata, { exclusive: true });
    await dbPool.query(`INSERT INTO network_uploaded_proofs(uri,file_name,context_type,context_id,uploaded_by_user_id,sha256,mime_type,byte_size)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[buildPublicUrl(fileName),fileName,session.contextType,session.contextId,actor.id,sha256,session.mimeType,bytes.byteLength]);
    await storageProvider.deleteUpload(uploadId);

    return {
      upload: {
        id: uploadId,
        status: "completed" as const
      },
      evidence: {
        file_name: fileName,
        url: buildPublicUrl(fileName),
        context_type: session.contextType,
        context_id: session.contextId,
        evidence_type: rule.evidenceType,
        mime_type: session.mimeType,
        byte_size: bytes.byteLength,
        sha256
      }
    };
  },

  readFile: async ({ actor, fileName }: { actor: AuthenticatedUser; fileName: string }) => {
    const safeName = path.basename(fileName);
    if (safeName !== fileName || !evidenceFileNamePattern.test(safeName)) {
      throw new AppError("Invalid evidence file.", 400, "EVIDENCE_FILE_INVALID");
    }

    const storageProvider = evidenceObjectStorageProvider();
    const contentType = extensionContentType(safeName);
    const metadata = await readMetadata(safeName);

    if (metadata.fileName !== safeName || metadata.mimeType !== contentType) {
      throw new AppError("Evidence file metadata does not match.", 409, "EVIDENCE_METADATA_MISMATCH");
    }

    if (metadata.cleanup?.status && metadata.cleanup.status !== "active") {
      throw new AppError("Evidence file is not available in active storage.", 410, "EVIDENCE_FILE_NOT_ACTIVE");
    }

    const retainUntil = metadata.retention?.retainUntil;
    const legalHold = Boolean(metadata.retention?.legalHold);
    if (retainUntil && Date.parse(retainUntil) <= Date.now() && !legalHold) {
      throw new AppError("Evidence file retention period has expired.", 410, "EVIDENCE_RETENTION_EXPIRED");
    }

    const decision = await decideEvidenceAccess(actor, metadata);
    if (!decision.allowed) {
      throw new AppError("You do not have access to this evidence file.", 403, "EVIDENCE_FILE_FORBIDDEN", { reason: decision.reason });
    }

    let file: Buffer;
    try {
      file = await storageProvider.readActiveFile(safeName);
    } catch {
      throw new AppError("Evidence file was not found.", 404, "EVIDENCE_FILE_NOT_FOUND");
    }

    if (file.byteLength !== metadata.byteSize) {
      throw new AppError("Evidence file metadata does not match.", 409, "EVIDENCE_METADATA_MISMATCH");
    }

    return {
      file,
      metadata,
      contentType,
      accessReason: decision.reason,
      retentionState: legalHold ? "legal_hold" as const : retainUntil && Date.parse(retainUntil) <= Date.now() ? "expired" as const : "active" as const
    };
  }
};
