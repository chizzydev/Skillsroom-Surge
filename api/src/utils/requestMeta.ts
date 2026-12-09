import type { Request } from "express";
import type { AuthAttemptContext } from "../types/auth.js";

export function getClientIp(req: Request) {
  const forwardedFor = req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || req.header("x-real-ip") || req.ip || undefined;
}

export function buildRequestContext(req: Request): AuthAttemptContext {
  return {
    requestId: req.requestId,
    ipAddress: getClientIp(req),
    userAgent: req.header("user-agent") || undefined,
    method: req.method,
    path: req.originalUrl || req.path
  };
}
