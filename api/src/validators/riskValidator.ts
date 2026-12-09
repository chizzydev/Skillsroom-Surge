import { z } from "zod";

export const createRiskFlagSchema = z.object({
  user_id: z.string().trim().min(2).max(160),
  flag_type: z.string().trim().min(2).max(80),
  severity: z.enum(["low", "medium", "high", "critical"]),
  summary: z.string().trim().min(3).max(500)
});

export const updateRiskFlagStatusSchema = z.object({
  status: z.enum(["open", "reviewing", "resolved", "dismissed"])
});

export const createModerationActionSchema = z.object({
  target_user_id: z.string().trim().min(2).max(160).optional(),
  match_room_id: z.string().uuid().optional(),
  risk_flag_id: z.string().uuid().optional(),
  action_type: z.enum(["note", "warn", "restrict", "suspend", "ban", "release_hold", "room_hold"]),
  severity: z.enum(["low", "medium", "high", "critical"]),
  summary: z.string().trim().min(3).max(500),
  expires_at: z.string().datetime().optional()
}).refine((value) => value.target_user_id || value.match_room_id, {
  message: "A target user or match room is required."
});

export const createRoomHoldSchema = z.object({
  match_room_id: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
  severity: z.enum(["low", "medium", "high", "critical"])
});

export const releaseRoomHoldSchema = z.object({
  release_note: z.string().trim().min(3).max(500).optional()
});

export const riskFlagParamsSchema = z.object({
  id: z.string().uuid()
});

export const roomHoldParamsSchema = z.object({
  id: z.string().uuid()
});

export const riskQueueQuerySchema = z.object({
  status: z.enum(["open", "reviewing", "resolved", "dismissed"]).optional()
});

export const roomHoldQueueQuerySchema = z.object({
  status: z.enum(["active", "released", "expired"]).optional()
});
