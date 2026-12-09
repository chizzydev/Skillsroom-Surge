import type { Request, Response } from "express";
import { analyticsService } from "../services/analyticsService.js";
import { AppError } from "../utils/AppError.js";
import { accepted, ok } from "../utils/apiResponse.js";
import { setCache } from "../utils/httpCache.js";

function requireUser(req: Request) {
  if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  return req.authUser;
}

export const analyticsController = {
  trackEvent: async (req: Request, res: Response) => {
    const event = await analyticsService.track({
      actor: req.authUser ?? null,
      eventName: req.body.event_name,
      platform: req.body.platform,
      sessionId: req.body.session_id,
      appVersion: req.body.app_version,
      screen: req.body.screen,
      path: req.body.path,
      entityType: req.body.entity_type,
      entityId: req.body.entity_id,
      matchRoomId: req.body.match_room_id,
      tournamentId: req.body.tournament_id,
      metadata: req.body.metadata,
      occurredAt: req.body.occurred_at
    });

    res.status(202).json(accepted({ event_id: event.id }));
  },

  adminSummary: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok(await analyticsService.adminSummary(Number(req.query.days ?? 28))));
  },

  searchUsers: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok({
      users: await analyticsService.searchUsers({
        query: String(req.query.q ?? "").trim(),
        limit: Number(req.query.limit ?? 10)
      })
    }));
  },

  updateSettings: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok({
      settings: await analyticsService.updateReportingSettings({
        actor: requireUser(req),
        productionActivityStartsAt: req.body.production_activity_starts_at,
        productionRevenueStartsAt: req.body.production_revenue_starts_at,
        note: req.body.note
      })
    }));
  },

  excludeUser: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.status(201).json(ok({
      excluded_user: await analyticsService.excludeUser({
        actor: requireUser(req),
        userId: req.body.user_id,
        reason: req.body.reason
      })
    }));
  },

  removeExcludedUser: async (req: Request, res: Response) => {
    setCache(res, "sensitive");
    res.json(ok({
      removed_user: await analyticsService.removeExcludedUser({
        userId: String(req.params.userId ?? "")
      })
    }));
  }
};
