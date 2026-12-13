import type { Request } from "express";
import type { AuthAttemptContext } from "../types/auth.js";

export function getClientIp(req: Request) {
  // Express resolves only the configured trusted proxy hops. Raw client headers are not authority.
  return req.ip || req.socket.remoteAddress || undefined;
}

export function buildRequestContext(req: Request): AuthAttemptContext {
  return {
    requestId: req.requestId,
    ipAddress: getClientIp(req),
    userAgent: req.header("user-agent") || undefined,
    method: req.method,
    path: req.originalUrl || req.path,
  };
}
