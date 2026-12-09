import { Router } from "express";
import { gameController } from "../controllers/gameController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const gamesRouter = Router();

gamesRouter.get("/", requireAuth, asyncHandler(gameController.catalog));
