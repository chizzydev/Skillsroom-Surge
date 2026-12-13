import { Router } from "express";
import { healthController } from "../controllers/healthController.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const healthRouter = Router();

healthRouter.get("/", asyncHandler(healthController.check));
healthRouter.get("/live", asyncHandler(healthController.check));
healthRouter.get("/ready", asyncHandler(healthController.ready));
