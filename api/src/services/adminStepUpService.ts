import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import { securityPolicy } from "../config/securityPolicy.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";

function windowMs() {
  return securityPolicy.adminActions.sensitiveStepUpWindowMinutes * 60 * 1000;
}

function sign(userId: string, sessionId: string, timestampMs: number) {
  return createHmac("sha256", env.ADMIN_STEP_UP_SECRET)
    .update(`${userId}.${sessionId}.${timestampMs}`)
    .digest("base64url");
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createStepUpToken(user: AuthenticatedUser, issuedAtMs = Date.now()) {
  if (!user.sessionId) {
    throw new AppError("Authenticated session is required for admin step-up.", 401, "SESSION_REQUIRED");
  }

  return `${issuedAtMs}.${sign(user.id, user.sessionId, issuedAtMs)}`;
}

export function getStepUpExpiresAt(issuedAtMs: number) {
  return new Date(issuedAtMs + windowMs());
}

export function verifyStepUpToken(user: AuthenticatedUser, token?: string) {
  if (!env.ADMIN_STEP_UP_REQUIRED && !token) return;
  if (!token) {
    throw new AppError("Recent admin step-up is required.", 403, "ADMIN_STEP_UP_REQUIRED");
  }

  const [timestampValue, providedSignature] = token.split(".");
  const timestampMs = Number(timestampValue);
  if (!Number.isFinite(timestampMs) || !providedSignature) {
    throw new AppError("Admin step-up token is invalid.", 403, "ADMIN_STEP_UP_INVALID");
  }
  if (!user.sessionId) {
    throw new AppError("Authenticated session is required for admin step-up.", 401, "SESSION_REQUIRED");
  }

  if (Date.now() - timestampMs > windowMs() || timestampMs > Date.now() + 30_000) {
    throw new AppError("Admin step-up has expired.", 403, "ADMIN_STEP_UP_EXPIRED");
  }

  const expectedSignature = sign(user.id, user.sessionId, timestampMs);
  if (!safeEqual(providedSignature, expectedSignature)) {
    throw new AppError("Admin step-up token is invalid.", 403, "ADMIN_STEP_UP_INVALID");
  }
}
