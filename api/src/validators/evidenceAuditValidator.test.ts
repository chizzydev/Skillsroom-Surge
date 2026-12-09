import { describe, expect, it } from "vitest";
import { evidenceAccessAuditSchema } from "./evidenceAuditValidator.js";

describe("evidenceAccessAuditSchema", () => {
  it("accepts a hardened match-room evidence access audit event", () => {
    const parsed = evidenceAccessAuditSchema.parse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "allowed",
      reason: "match_room_participant",
      status_code: 200,
      context_type: "match_room",
      context_id: "room123",
      uploaded_by_user_id: "user456",
      evidence_type: "screenshot",
      mime_type: "image/png",
      byte_size: 2048,
      sha256: "a".repeat(64)
    });

    expect(parsed.action).toBe("allowed");
  });

  it("rejects an invalid audit action", () => {
    const result = evidenceAccessAuditSchema.safeParse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "previewed",
      reason: "operator",
      status_code: 200
    });

    expect(result.success).toBe(false);
  });

  it("accepts a retention-expired audit event", () => {
    const parsed = evidenceAccessAuditSchema.parse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "retention_expired",
      reason: "retention_expired",
      status_code: 410,
      context_type: "match_room",
      context_id: "room123",
      uploaded_by_user_id: "user456",
      retention_state: "expired",
      retain_until: "2026-01-01T00:00:00.000Z",
      legal_hold: false
    });

    expect(parsed.action).toBe("retention_expired");
  });

  it("accepts a legal-hold audit event", () => {
    const parsed = evidenceAccessAuditSchema.parse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "legal_hold_applied",
      reason: "dispute_review",
      status_code: 200,
      context_type: "match_room",
      context_id: "room123",
      uploaded_by_user_id: "user456",
      retention_state: "legal_hold",
      retain_until: "2026-01-01T00:00:00.000Z",
      legal_hold: true
    });

    expect(parsed.legal_hold).toBe(true);
  });

  it("accepts an export audit event", () => {
    const parsed = evidenceAccessAuditSchema.parse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "exported",
      reason: "operator_export",
      status_code: 200,
      context_type: "match_room",
      context_id: "room123",
      uploaded_by_user_id: "user456",
      retention_state: "active",
      retain_until: "2026-01-01T00:00:00.000Z",
      legal_hold: false
    });

    expect(parsed.action).toBe("exported");
  });

  it("accepts a chain-of-custody review audit event", () => {
    const parsed = evidenceAccessAuditSchema.parse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "chain_reviewed",
      reason: "chain_of_custody_review",
      status_code: 200,
      context_type: "match_room",
      context_id: "room123",
      uploaded_by_user_id: "user456",
      retention_state: "active",
      retain_until: "2026-01-01T00:00:00.000Z",
      legal_hold: false
    });

    expect(parsed.action).toBe("chain_reviewed");
  });

  it("accepts quarantine and restore audit events", () => {
    const quarantined = evidenceAccessAuditSchema.parse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "quarantined",
      reason: "retention_expired",
      status_code: 200,
      context_type: "match_room",
      context_id: "room123",
      uploaded_by_user_id: "user456",
      retention_state: "expired",
      retain_until: "2026-01-01T00:00:00.000Z",
      legal_hold: false
    });
    const restored = evidenceAccessAuditSchema.parse({
      file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
      storage: "hardened",
      action: "restored",
      reason: "operator_restore",
      status_code: 200,
      context_type: "match_room",
      context_id: "room123",
      uploaded_by_user_id: "user456",
      retention_state: "active",
      retain_until: "2026-01-01T00:00:00.000Z",
      legal_hold: false
    });

    expect(quarantined.action).toBe("quarantined");
    expect(restored.action).toBe("restored");
  });

  it("accepts deletion approval workflow audit events", () => {
    for (const action of ["deletion_requested", "deletion_approved", "deletion_rejected", "deleted"] as const) {
      const parsed = evidenceAccessAuditSchema.parse({
        file_name: "evidence-v1_room123_user456_11111111-1111-4111-8111-111111111111.png",
        storage: "hardened",
        action,
        reason: action,
        status_code: 200,
        context_type: "match_room",
        context_id: "room123",
        uploaded_by_user_id: "user456",
        retention_state: "expired",
        retain_until: "2026-01-01T00:00:00.000Z",
        legal_hold: false
      });

      expect(parsed.action).toBe(action);
    }
  });
});
