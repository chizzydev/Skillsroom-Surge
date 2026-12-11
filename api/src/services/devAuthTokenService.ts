import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import type { AuthenticatedUser, UserRole } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";

const prefix = "skillrooms-dev";

const payloadSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email().optional(),
  role: z.enum(["player", "support", "moderator", "admin", "owner"]),
  status: z.enum(["active", "locked", "disabled"]).default("active"),
  sid: z.string().optional(),
  iat: z.number().int().positive(),
  exp: z.number().int().positive()
});

function sign(value: string) {
  return createHmac("sha256", env.DEV_AUTH_SECRET).update(value).digest("base64url");
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createDevAccessToken(input: {
  id: string;
  email?: string;
  role: UserRole;
  status?: AuthenticatedUser["status"];
  ttlSeconds?: number;
  sessionId?: string;
}) {
  if (env.NODE_ENV === "production") {
    throw new AppError("Development tokens are disabled in production.", 403, "DEV_AUTH_DISABLED");
  }

  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = {
    sub: input.id,
    sid: input.sessionId,
    email: input.email,
    role: input.role,
    status: input.status ?? "active",
    iat: issuedAt,
    exp: issuedAt + (input.ttlSeconds ?? 60 * 60 * 8)
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${prefix}.${encoded}.${sign(encoded)}`;
}

export function verifyDevAccessToken(token: string): AuthenticatedUser {
  const [providedPrefix, encoded, providedSignature] = token.split(".");
  if (providedPrefix !== prefix || !encoded || !providedSignature) {
    throw new AppError("Access token is invalid.", 401, "INVALID_ACCESS_TOKEN");
  }

  const expectedSignature = sign(encoded);
  if (!safeEqual(providedSignature, expectedSignature)) {
    throw new AppError("Access token is invalid.", 401, "INVALID_ACCESS_TOKEN");
  }

  const payload = payloadSchema.parse(JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")));
  if (payload.exp <= Math.floor(Date.now() / 1000)) {
    throw new AppError("Access token has expired.", 401, "ACCESS_TOKEN_EXPIRED");
  }

  return {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
    status: payload.status,
    sessionId: payload.sid,
    provider: "dev",
    issuedAt: payload.iat,
    expiresAt: payload.exp
  };
}
