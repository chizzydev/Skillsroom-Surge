import { z } from "zod";

export const ladderSnapshotQuerySchema = z.object({
  period: z.enum(["daily", "weekly"]).optional(),
  status: z.enum(["draft", "published", "reset"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const refreshLadderSnapshotSchema = z.object({
  period: z.enum(["daily", "weekly"]),
  game_slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  note: z.string().trim().min(2).max(500).optional()
});

export const ladderSnapshotParamsSchema = z.object({
  id: z.string().uuid()
});

export const ladderSnapshotEntryParamsSchema = z.object({
  entryId: z.string().uuid()
});

export const publishLadderSnapshotSchema = z.object({
  note: z.string().trim().min(2).max(500).optional()
});

export const resetLadderSnapshotSchema = z.object({
  reason: z.string().trim().min(3).max(500)
});

export const reviewLadderEntrySchema = z.object({
  decision: z.enum(["show", "hold", "hide"]),
  note: z.string().trim().min(2).max(500).optional()
}).superRefine((value, ctx) => {
  if ((value.decision === "hold" || value.decision === "hide") && !value.note) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["note"],
      message: "Add a short review note before holding or hiding this player from the ladder."
    });
  }
});
