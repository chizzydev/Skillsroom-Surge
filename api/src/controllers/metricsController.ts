import type { Request, Response } from "express";
import { env } from "../config/env.js";
import { chatPerformanceMetricsService } from "../services/chatPerformanceMetricsService.js";
import { AppError } from "../utils/AppError.js";

function bearerToken(req: Request) {
  const authorization = req.header("authorization");
  if (!authorization) return null;
  const [scheme, token] = authorization.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token;
}

function assertMetricsAccess(req: Request) {
  if (!env.METRICS_EXPORT_ENABLED) {
    throw new AppError("Metrics export is disabled.", 404, "METRICS_DISABLED");
  }

  if (!env.METRICS_BEARER_TOKEN) {
    if (env.NODE_ENV === "production") {
      throw new AppError("Metrics export requires METRICS_BEARER_TOKEN in production.", 503, "METRICS_TOKEN_REQUIRED");
    }
    return;
  }

  if (bearerToken(req) !== env.METRICS_BEARER_TOKEN) {
    throw new AppError("Metrics access denied.", 401, "METRICS_UNAUTHORIZED");
  }
}

export const metricsController = {
  prometheus: async (req: Request, res: Response) => {
    assertMetricsAccess(req);
    res
      .status(200)
      .type("text/plain; version=0.0.4; charset=utf-8")
      .send(await chatPerformanceMetricsService.prometheusExposition());
  }
};
