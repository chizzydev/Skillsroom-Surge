import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

const mutatingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function normalizeOrigin(value?: string) {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function originVariants(value?: string) {
  const normalized = normalizeOrigin(value);
  if (!normalized) return [];
  const variants = new Set([normalized]);
  const parsed = new URL(normalized);
  if (parsed.hostname.startsWith("www.")) {
    parsed.hostname = parsed.hostname.slice(4);
    variants.add(parsed.origin);
  } else {
    parsed.hostname = `www.${parsed.hostname}`;
    variants.add(parsed.origin);
  }
  return Array.from(variants);
}

function hasBearerAccessToken(req: Request) {
  const authorization = req.header("authorization");
  if (!authorization) return false;
  const [scheme, token] = authorization.split(" ");
  return scheme?.toLowerCase() === "bearer" && Boolean(token);
}

function isNativeMobileClient(req: Request) {
  const client =
    req.header("x-skillsroom-client") ??
    req.header("x-skillrooms-client");
  return client?.trim().toLowerCase() === "mobile";
}

export function trustedOrigin(req: Request, _res: Response, next: NextFunction) {
  if (!mutatingMethods.has(req.method)) {
    next();
    return;
  }

  const origin = normalizeOrigin(req.header("origin"));
  const referer = normalizeOrigin(req.header("referer"));
  const source = origin ?? referer;

  // Native mobile clients do not reliably send Origin/Referer headers.
  // Browser CSRF protection still applies, but bearer-token API clients should
  // not be blocked only because they are not running inside a browser.
  if (isNativeMobileClient(req) || (!source && hasBearerAccessToken(req))) {
    next();
    return;
  }

  if (!source && env.NODE_ENV !== "production") {
    next();
    return;
  }

  const allowed = new Set([
    ...originVariants(env.WEB_APP_ORIGIN),
    ...originVariants(env.API_BASE_URL)
  ]);
  if (!source || !allowed.has(source)) {
    next(new AppError("Cross-origin mutation blocked.", 403, "CROSS_ORIGIN_MUTATION_BLOCKED"));
    return;
  }

  next();
}
