import type { Request, Response } from "express";
import { ok } from "../utils/apiResponse.js";
import { releaseReadiness } from "../services/releaseOperations.js";

export const healthController = {
  check: async (_req: Request, res: Response) => {
    res.json(ok({ service: "skillsroom-surge", alive: true }));
  },
  ready: async (_req: Request, res: Response) => {
    try {
      res.json(ok(await releaseReadiness()));
    } catch {
      res
        .status(503)
        .json({
          ok: false,
          error: {
            code: "NOT_READY",
            message: "Service is starting or temporarily unavailable.",
          },
        });
    }
  },
};
