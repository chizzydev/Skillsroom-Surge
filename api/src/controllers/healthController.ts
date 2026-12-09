import type { Request, Response } from "express";
import { ok } from "../utils/apiResponse.js";

export const healthController = {
  check: async (_req: Request, res: Response) => {
    res.json(
      ok({
        service: "skill-rooms-api",
        status: "healthy",
        phase: "0"
      })
    );
  }
};
