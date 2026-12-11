import { z } from "zod";
const skill=z.enum(["beginner","casual","competitive","expert","any"]);
export const createSurgeReadyWindowSchema=z.object({
  game_slug:z.string().trim().min(2).max(80),
  platform:z.string().trim().min(2).max(40),
  region:z.string().trim().min(2).max(80),
  skill_level:skill,
  duration_minutes:z.coerce.number().int().min(5).max(120).default(30)
});
export const surgeChallengeParamsSchema=z.object({challengeId:z.string().uuid()});
export const surgeOfferParamsSchema=z.object({offerId:z.string().uuid()});
export const surgeRewardEntitlementParamsSchema=z.object({entitlementId:z.string().uuid()});
// Compatibility assertion only. The service derives the actual destination from a verified session.
export const surgeRewardPayoutSchema=z.object({wallet_address:z.string().trim().min(32).max(64).optional()}).strict();
