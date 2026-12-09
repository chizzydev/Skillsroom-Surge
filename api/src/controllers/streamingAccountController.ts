import type { Request, Response } from "express";
import { streamingAccountService } from "../services/streamingAccountService.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";

function requireUser(req: Request) {
  if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  return req.authUser;
}

function requiredParam(value: unknown, name: string) {
  if (typeof value !== "string") throw new AppError(`Route parameter ${name} is required.`, 400, "ROUTE_PARAM_REQUIRED");
  return value;
}

export const streamingAccountController = {
  mine: async (req: Request, res: Response) => {
    res.json(ok(await streamingAccountService.listMine(requireUser(req))));
  },

  startOauth: async (req: Request, res: Response) => {
    res.status(201).json(ok(await streamingAccountService.startOauth(
      requireUser(req),
      req.body.provider,
      req.body.redirect_path,
      req.body.redirect_uri
    )));
  },

  completeOauth: async (req: Request, res: Response) => {
    res.json(ok(await streamingAccountService.completeOauth(req.body.state, req.body.code)));
  },

  connectManual: async (req: Request, res: Response) => {
    res.status(201).json(ok(await streamingAccountService.connectManual(requireUser(req), {
      provider: req.body.provider,
      channelUrl: req.body.channel_url,
      displayName: req.body.display_name,
      providerAccountId: req.body.provider_account_id,
      providerLogin: req.body.provider_login
    })));
  },

  disconnect: async (req: Request, res: Response) => {
    res.json(ok(await streamingAccountService.disconnect(requireUser(req), requiredParam(req.params.accountId, "accountId"))));
  },

  sync: async (req: Request, res: Response) => {
    res.json(ok(await streamingAccountService.syncLiveStatus(requireUser(req), requiredParam(req.params.accountId, "accountId"))));
  },

  tournamentStreamers: async (req: Request, res: Response) => {
    res.json(ok(await streamingAccountService.listTournamentStreamers(requiredParam(req.params.tournamentId, "tournamentId"))));
  },

  assignTournamentStreamer: async (req: Request, res: Response) => {
    res.status(201).json(ok(await streamingAccountService.assignTournamentStreamer(
      requireUser(req),
      requiredParam(req.params.tournamentId, "tournamentId"),
      {
        streamingAccountId: req.body.streaming_account_id,
        label: req.body.label,
        isPrimary: req.body.is_primary
      }
    )));
  }
};
