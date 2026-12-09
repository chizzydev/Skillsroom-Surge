import type { Request, Response } from "express";
import { profileService } from "../services/profileService.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { sendCachedOk, setCache } from "../utils/httpCache.js";

function requireUser(req: Request) {
  if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  return req.authUser;
}

export const profileController = {
  me: async (req: Request, res: Response) => {
    const actor = requireUser(req);
    if (req.query.view === "summary") {
      sendCachedOk(req, res, await profileService.getMeSummary(actor), "private-summary");
      return;
    }
    setCache(res, "sensitive");
    res.json(ok(await profileService.getMe(actor)));
  },

  meGameAccounts: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok(await profileService.getMeGameAccounts(requireUser(req))));
  },

  mePayoutProfile: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok(await profileService.getMePayoutProfile(requireUser(req))));
  },

  meSettlementHistory: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok(await profileService.getMeSettlementHistory(requireUser(req), {
      limit: req.query.limit ? Number(req.query.limit) : undefined
    })));
  },

  upsertProfile: async (req: Request, res: Response) => {
    const profile = await profileService.upsertProfile({
      actor: requireUser(req),
      username: req.body.username,
      displayName: req.body.display_name,
      region: req.body.region,
      city: req.body.city,
      campus: req.body.campus,
      timezone: req.body.timezone,
      bio: req.body.bio,
      avatarUrl: req.body.avatar_url,
      visibility: req.body.visibility,
      ageConfirmed: req.body.age_confirmed,
      metadata: req.body.metadata
    });

    res.json(ok({ profile }));
  },

  upsertGameAccount: async (req: Request, res: Response) => {
    const account = await profileService.upsertGameAccount({
      actor: requireUser(req),
      gameSlug: req.body.game_slug,
      handle: req.body.handle,
      externalUid: req.body.external_uid,
      region: req.body.region,
      isPrimary: req.body.is_primary,
      metadata: req.body.metadata
    });

    res.status(201).json(ok({ game_account: account }));
  },

  upsertPayoutProfile: async (req: Request, res: Response) => {
    const payoutProfile = await profileService.upsertPayoutProfile({
      actor: requireUser(req),
      recipientName: req.body.recipient_name,
      bankName: req.body.bank_name,
      accountNumber: req.body.account_number,
      bankCode: req.body.bank_code,
      payoutNote: req.body.payout_note,
      currency: req.body.currency,
      metadata: req.body.metadata
    });

    res.json(ok({ payout_profile: payoutProfile }));
  },

  adminShow: async (req: Request, res: Response) => {
    const userId = req.params.userId;
    if (typeof userId !== "string") {
      throw new AppError("User id is required.", 400, "USER_ID_REQUIRED");
    }

    res.json(ok(await profileService.getAdminProfile(userId)));
  },

  adminGameAccounts: async (req: Request, res: Response) => {
    const accounts = await profileService.listAdminGameAccounts(
      requireUser(req),
      req.query.status as "pending" | "verified" | "rejected" | "disabled" | undefined
    );
    res.json(ok({ game_accounts: accounts }));
  },

  reviewGameAccount: async (req: Request, res: Response) => {
    const accountId = req.params.accountId;
    if (typeof accountId !== "string") {
      throw new AppError("Game account id is required.", 400, "GAME_ACCOUNT_ID_REQUIRED");
    }

    const account = await profileService.reviewGameAccount(requireUser(req), {
      accountId,
      status: req.body.status,
      verificationNotes: req.body.verification_notes
    });
    res.json(ok({ game_account: account }));
  },

  trustSummary: async (req: Request, res: Response) => {
    const userId = req.params.userId;
    if (typeof userId !== "string") {
      throw new AppError("User id is required.", 400, "USER_ID_REQUIRED");
    }

    res.json(ok({ trust: await profileService.getTrustSummary(requireUser(req), userId) }));
  }
};
