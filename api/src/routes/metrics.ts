import { Router } from "express";
import { metricsController } from "../controllers/metricsController.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const metricsRouter = Router();

metricsRouter.get("/", asyncHandler(metricsController.prometheus));
