import { createHmac, timingSafeEqual } from "node:crypto";
import { importSPKI, jwtVerify } from "jose";
import { z } from "zod";
import { env } from "../config/env.js";
import type { AuthAttemptContext, AuthenticatedUser, UserRole } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import { verifyDevAccessToken } from "./devAuthTokenService.js";
import { securityEventService } from "./securityEventService.js";
import { ownedAuthService } from "./ownedAuthService.js";

const decidePayloadSchema = z.object({
  sub: z.string().min(1),
  sid: z.string().optional(),
  email: z.string().email().optional(),
  role: z.string().optional(),
  provider: z.string().optional(),
  type: z.string().optional(),
  iat: z.number().int().optional(),
  exp: z.number().int().optional()
});

const jwtPayloadSchema = z.object({
  sub: z.string().min(1),
  sid: z.string().optional(),
  email: z.string().email().optional(),
  role: z.string().optional(),
  status: z.enum(["active", "locked", "disabled"]).optional(),
  provider: z.string().optional(),
  iat: z.number().int().optional(),
  exp: z.number().int().optional()
});

const roleRank: Record<UserRole, number> = {
  player: 1,
  support: 2,
  moderator: 3,
  admin: 4,
  owner: 5
};

function normalizeRole(role?: string): UserRole {
  if (
    role === "owner" ||
    role === "admin" ||
    role === "moderator" ||
    role === "support" ||
    role === "player"
  ) {
    return role;
  }

  return "player";
}

function signDecidePayload(encodedPayload: string) {
  if (!env.DECIDE_AUTH_ACCESS_TOKEN_SECRET) {
    throw new AppError(
      "Decide auth token secret is not configured.",
      500,
      "DECIDE_AUTH_SECRET_MISSING"
    );
  }

  return createHmac("sha256", env.DECIDE_AUTH_ACCESS_TOKEN_SECRET)
    .update(encodedPayload)
    .digest("base64url");
}

function safeEqual(provided: string, expected: string) {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function verifyDecideMobileToken(token: string): AuthenticatedUser {
  const [prefix, encodedPayload, providedSignature] = token.split(".");
  if (prefix !== env.DECIDE_AUTH_TOKEN_PREFIX || !encodedPayload || !providedSignature) {
    throw new AppError("Access token is invalid.", 401, "INVALID_ACCESS_TOKEN");
  }

  const expectedSignature = signDecidePayload(encodedPayload);
  if (!safeEqual(providedSignature, expectedSignature)) {
    throw new AppError("Access token is invalid.", 401, "INVALID_ACCESS_TOKEN");
  }

  const payload = decidePayloadSchema.parse(
    JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"))
  );

  if (payload.exp && payload.exp <= Math.floor(Date.now() / 1000)) {
    throw new AppError("Access token has expired.", 401, "ACCESS_TOKEN_EXPIRED");
  }

  return {
    id: payload.sub,
    email: payload.email,
    role: normalizeRole(payload.role),
    status: "active",
    sessionId: payload.sid,
    provider: payload.provider ?? "decide-mobile",
    issuedAt: payload.iat,
    expiresAt: payload.exp
  };
}

async function jwtVerificationKey() {
  if (env.AUTH_JWT_PUBLIC_KEY) {
    return importSPKI(env.AUTH_JWT_PUBLIC_KEY, "RS256");
  }

  if (env.AUTH_JWT_SHARED_SECRET) {
    return new TextEncoder().encode(env.AUTH_JWT_SHARED_SECRET);
  }

  throw new AppError("JWT auth verification key is not configured.", 500, "JWT_KEY_MISSING");
}

async function verifyJwtToken(token: string): Promise<AuthenticatedUser> {
  const { payload } = await jwtVerify(token, await jwtVerificationKey(), {
    audience: env.AUTH_AUDIENCE,
    issuer: env.AUTH_ISSUER
  });

  const parsed = jwtPayloadSchema.parse(payload);
  return {
    id: parsed.sub,
    email: parsed.email,
    role: normalizeRole(parsed.role),
    status: parsed.status ?? "active",
    sessionId: parsed.sid,
    provider: parsed.provider ?? "jwt",
    issuedAt: parsed.iat,
    expiresAt: parsed.exp
  };
}

function assertMinimumRole(user: AuthenticatedUser, minimumRole?: UserRole) {
  if (minimumRole && roleRank[user.role] < roleRank[minimumRole]) {
    throw new AppError("You do not have access to this resource.", 403, "FORBIDDEN");
  }
}

export const authAdapter = {
  async verifyAccessToken(
    token: string,
    context?: AuthAttemptContext,
    options: { minimumRole?: UserRole } = {}
  ): Promise<AuthenticatedUser> {
    try {
      const user = token.startsWith("skillrooms.")
  ? await ownedAuthService.verifyAccessToken(token)
  : token.startsWith(`${env.DECIDE_AUTH_TOKEN_PREFIX}.`)
    ? verifyDecideMobileToken(token)
    : token.startsWith("skillrooms-dev.")
      ? verifyDevAccessToken(token)
      : env.AUTH_PROVIDER === "skill-rooms"
        ? await ownedAuthService.verifyAccessToken(token)
        : env.AUTH_PROVIDER === "decide-mobile"
          ? verifyDecideMobileToken(token)
          : env.AUTH_PROVIDER === "dev"
            ? verifyDevAccessToken(token)
            : await verifyJwtToken(token);

      if (user.status !== "active") {
        throw new AppError("Authenticated account is not active.", 403, "ACCOUNT_NOT_ACTIVE");
      }

      assertMinimumRole(user, options.minimumRole);

      await securityEventService.record({
        event: "auth.access_token.accepted",
        message: "Access token accepted.",
        actor: user,
        context,
        metadata: { provider: user.provider }
      });

      return user;
    } catch (error) {
      await securityEventService.record({
        event: "auth.access_token.rejected",
        severity: "warning",
        message: "Access token rejected.",
        context,
        metadata: {
          reason: error instanceof Error ? error.message : "unknown"
        }
      });

      throw error;
    }
  }
};
