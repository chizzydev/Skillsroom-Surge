import { z } from "zod";

export const playerEngagementQuerySchema = z.object({
  game_slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
  city: z.string().trim().min(2).max(80).optional()
});
