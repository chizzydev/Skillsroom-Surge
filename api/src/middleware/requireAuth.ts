import type { NextFunction, Request, Response } from "express";
import { authAdapter } from "../services/authAdapter.js";
import { AppError } from "../utils/AppError.js";
import { buildRequestContext } from "../utils/requestMeta.js";

function bearerToken(header?: string) {
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  return scheme?.toLowerCase() === "bearer" && token ? token : null;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = bearerToken(req.headers.authorization);
    if (!token) throw new AppError("Bearer access token is required.", 401, "AUTH_REQUIRED");

    const user = await authAdapter.verifyAccessToken(token, buildRequestContext(req));
    req.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = bearerToken(req.headers.authorization);
    if (!token) return next();

    const user = await authAdapter.verifyAccessToken(token, buildRequestContext(req));
    req.authUser = user;
    next();
  } catch (error) {
    next(error);
  }
}
