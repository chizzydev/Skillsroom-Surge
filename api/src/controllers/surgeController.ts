import type { Request, Response } from "express";
import { surgeService } from "../services/surgeService.js";
import { surgeRewardQuoteService } from "../services/surgeRewardQuoteService.js";
import { surgeRewardPayoutService } from "../services/surgeRewardPayoutService.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { publicSurgeEntitlement } from "../services/surgePublicView.js";

function requireUser(req: Request) {
  if (!req.authUser) {
    throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  }
  return req.authUser;
}

function requiredParam(value: unknown, name: string) {
  if (typeof value !== "string") {
    throw new AppError(`Route parameter ${name} is required.`, 400, "ROUTE_PARAM_REQUIRED");
  }
  return value;
}

export const surgeController = {
  me: async (req: Request, res: Response): Promise<void> => {
    const result = await surgeService.me(requireUser(req));
    res.json(ok({ ...result, reward_entitlements: result.reward_entitlements.map(publicSurgeEntitlement) }));
  },

  setReady: async (req: Request, res: Response): Promise<void> => {
    const result = await surgeService.setReady(requireUser(req), {
      gameSlug: req.body.game_slug,
      platform: req.body.platform,
      region: req.body.region,
      skillLevel: req.body.skill_level,
      durationMinutes: req.body.duration_minutes,
    });
    res.status(201).json(ok(result));
  },

  cancelReady: async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await surgeService.cancelReady(requireUser(req))));
  },

  dispatchChallenge: async (req: Request, res: Response): Promise<void> => {
    const result = await surgeService.dispatchChallenge(
      requiredParam(req.params.challengeId, "challengeId"),
      requireUser(req),
    );
    res.status(201).json(ok(result));
  },

  viewOffer: async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await surgeService.viewOffer(requiredParam(req.params.offerId, "offerId"), requireUser(req))));
  },

  rejectOffer: async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await surgeService.rejectOffer(requiredParam(req.params.offerId, "offerId"), requireUser(req))));
  },

  acceptOffer: async (req: Request, res: Response): Promise<void> => {
    const result = await surgeService.acceptOffer(requiredParam(req.params.offerId, "offerId"), requireUser(req));
    res.status(201).json(ok(result));
  },

  quoteReward: async (req: Request, res: Response): Promise<void> => {
    const result = await surgeRewardQuoteService.quoteEntitlement(
      requiredParam(req.params.entitlementId, "entitlementId"),
      requireUser(req),
    );
    res.json(ok({ ...result, entitlement: publicSurgeEntitlement(result.entitlement) }));
  },

  payoutReward: async (req: Request, res: Response): Promise<void> => {
    const result = await surgeRewardPayoutService.payEntitlement(
      requiredParam(req.params.entitlementId, "entitlementId"),
      req.body.wallet_address,
      requireUser(req),
    );
    res.json(ok({ ...result, entitlement: publicSurgeEntitlement(result.entitlement) }));
  },
};
