import type { Request, Response } from "express";
import { matchRoomService } from "../services/matchRoomService.js";
import type { MatchRoomStatus } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { sendCachedOk, setCache } from "../utils/httpCache.js";

function requiredParam(value: unknown, name: string) {
  if (typeof value !== "string") {
    throw new AppError(`Route parameter ${name} is required.`, 400, "ROUTE_PARAM_REQUIRED");
  }

  return value;
}

function requireUser(req: Request) {
  if (!req.authUser) {
    throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  }

  return req.authUser;
}

export const matchRoomController = {
  list: async (req: Request, res: Response) => {
    const actor = requireUser(req);
    const status = req.query.status as MatchRoomStatus | undefined;
    if (req.query.view === "list") {
      sendCachedOk(req, res, await matchRoomService.listLobbySummaryPage(
        {
          status,
          cursor: req.query.cursor as string | undefined,
          limit: req.query.limit ? Number(req.query.limit) : undefined
        },
        actor
      ), "private-summary");
      return;
    }

    setCache(res, "sensitive");
    const rooms = await matchRoomService.listLobby(status, actor);
    res.json(ok({ rooms, next_cursor: null }));
  },

  statusCounts: async (req: Request, res: Response) => {
    sendCachedOk(req, res, { counts: await matchRoomService.lobbyStatusCounts(requireUser(req)) }, "private-summary");
  },

  listChallenges: async (req: Request, res: Response) => {
    res.json(ok(await matchRoomService.listChallenges(
      {
        gameSlug: req.query.game_slug as string | undefined,
        platform: req.query.platform as string | undefined,
        region: req.query.region as string | undefined,
        skillLevel: req.query.skill_level as never,
        visibility: req.query.visibility as never,
        scope: req.query.scope as never,
        limit: req.query.limit as number | undefined
      },
      requireUser(req)
    )));
  },

  summary: async (req: Request, res: Response) => {
    const id = requiredParam(req.params.id, "id");
    if (req.query.view === "shell") {
      sendCachedOk(req, res, await matchRoomService.getShell(id), "private-summary");
      return;
    }
    setCache(res, "sensitive");
    res.json(ok(await matchRoomService.getSummary(id)));
  },

  create: async (req: Request, res: Response) => {
    const room = await matchRoomService.createRoom({
      gameSlug: req.body.game_slug as string,
      rulesetSlug: req.body.ruleset_slug as string,
      actor: requireUser(req),
      entryAmountMinor: req.body.entry_amount_minor as number,
      commissionBps: req.body.commission_bps as number,
      title: req.body.title as string | undefined,
      metadata: req.body.metadata as Record<string, unknown> | undefined,
      expiresAt: req.body.expires_at ? new Date(req.body.expires_at as string) : undefined,
      openOnCreate: req.body.open_on_create === true
    });

    res.status(201).json(ok({ room }));
  },

  createChallenge: async (req: Request, res: Response) => {
    const result = await matchRoomService.createChallenge({
      gameSlug: req.body.game_slug as string,
      rulesetSlug: req.body.ruleset_slug as string,
      actor: requireUser(req),
      entryAmountMinor: req.body.entry_amount_minor as number,
      commissionBps: req.body.commission_bps as number,
      title: req.body.title as string | undefined,
      visibility: req.body.visibility,
      platform: req.body.platform,
      region: req.body.region,
      skillLevel: req.body.skill_level,
      expiresAt: req.body.expires_at ? new Date(req.body.expires_at as string) : undefined
    });

    res.status(201).json(ok(result));
  },

  acceptChallenge: async (req: Request, res: Response) => {
    const result = await matchRoomService.acceptChallenge(
      requiredParam(req.params.challengeId, "challengeId"),
      requireUser(req)
    );
    res.status(201).json(ok(result));
  },

  open: async (req: Request, res: Response) => {
    const room = await matchRoomService.openRoom(
      requiredParam(req.params.id, "id"),
      requireUser(req)
    );

    res.json(ok({ room }));
  },

  startPlay: async (req: Request, res: Response) => {
    const room = await matchRoomService.startPlay(
      requiredParam(req.params.id, "id"),
      requireUser(req)
    );

    res.json(ok({ room }));
  },

  join: async (req: Request, res: Response) => {
    const result = await matchRoomService.joinRoomByCode(req.body.room_code, requireUser(req));
    res.status(201).json(ok(result));
  },

  transition: async (req: Request, res: Response) => {
    if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");

    const room = await matchRoomService.transitionRoom({
      matchRoomId: requiredParam(req.params.id, "id"),
      toStatus: req.body.to_status,
      actor: req.authUser,
      reason: req.body.reason,
      metadata: req.body.metadata
    });

    res.json(ok({ room }));
  },

  timeline: async (req: Request, res: Response) => {
    const timeline = await matchRoomService.getTimeline(requiredParam(req.params.id, "id"));
    res.json(ok(timeline));
  },

  tournamentCheckIn: async (req: Request, res: Response) => {
    const result = await matchRoomService.checkInTournamentMatch(
      requiredParam(req.params.id, "id"),
      requireUser(req)
    );

    res.status(201).json(ok(result));
  }
};
