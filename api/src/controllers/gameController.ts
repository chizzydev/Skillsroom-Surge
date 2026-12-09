import type { Request, Response } from "express";
import { gameQueries } from "../db/queries/gameQueries.js";
import { ok } from "../utils/apiResponse.js";

export const gameController = {
  catalog: async (_req: Request, res: Response) => {
    const [games, rulesets] = await Promise.all([
      gameQueries.listActive(),
      gameQueries.listActiveRulesets()
    ]);

    res.json(ok({ games, rulesets }));
  }
};
