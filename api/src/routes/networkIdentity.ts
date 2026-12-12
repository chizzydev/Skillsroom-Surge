import { Router } from "express";
import { z } from "zod";
import { optionalAuth, requireAuth } from "../middleware/requireAuth.js";
import { sensitiveMutationLimiter } from "../middleware/rateLimiter.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/apiResponse.js";
import { buildRequestContext } from "../utils/requestMeta.js";
import { walletIdentityService } from "../services/network/walletIdentityService.js";
import { seekerService } from "../services/network/seekerService.js";

export const networkIdentityRouter = Router();
networkIdentityRouter.get('/seeker',requireAuth,asyncHandler(async(req,res)=>{res.json(ok(await seekerService.status(req.authUser!)))}));
networkIdentityRouter.post('/seeker',requireAuth,sensitiveMutationLimiter,validateRequest({body:z.object({}).strict()}),asyncHandler(async(req,res)=>{res.json(ok(await seekerService.verify(req.authUser!)))}));
networkIdentityRouter.get(
  "/authorization",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(ok(await walletIdentityService.selected(req.authUser!)));
  }),
);
networkIdentityRouter.post(
  "/disconnect",
  sensitiveMutationLimiter,
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(ok(await walletIdentityService.disconnect(req.authUser!)));
  }),
);
networkIdentityRouter.post(
  "/challenge",
  sensitiveMutationLimiter,
  optionalAuth,
  validateRequest({
    body: z
      .object({
        address: z.string().min(32).max(44),
        chain: z.enum(["solana:devnet", "solana:mainnet"]),
        purpose: z.enum(["link", "login", "payout"]),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(ok(await walletIdentityService.challenge(req.body, req.authUser)));
  }),
);
networkIdentityRouter.post(
  "/verify",
  sensitiveMutationLimiter,
  optionalAuth,
  validateRequest({
    body: z
      .object({
        challengeId: z.string().uuid(),
        signature: z.string().min(1).max(16384),
        recoveryToken: z.string().min(40).max(64),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await walletIdentityService.verify(
          req.body,
          req.authUser,
          buildRequestContext(req),
        ),
      ),
    );
  }),
);
networkIdentityRouter.delete(
  "/:identityId",
  sensitiveMutationLimiter,
  requireAuth,
  validateRequest({ params: z.object({ identityId: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await walletIdentityService.revoke(
          String(req.params.identityId),
          req.authUser!,
        ),
      ),
    );
  }),
);
