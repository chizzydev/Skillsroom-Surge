import type { Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { env } from "../config/env.js";
import { PostgresRateLimitStore } from "./postgresRateLimitStore.js";

function rateLimitKey(request: Request) {
  const fallbackIp = request.ip || request.socket.remoteAddress || "127.0.0.1";
  return ipKeyGenerator(fallbackIp);
}

const baseLimiterConfig = {
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey,
} as const;

export const apiRateLimiter = rateLimit({
  store:
    env.NODE_ENV === "production"
      ? new PostgresRateLimitStore("api")
      : undefined,
  ...baseLimiterConfig,
  windowMs: 60_000,
  limit: 240,
});

export const sensitiveMutationLimiter = rateLimit({
  store:
    env.NODE_ENV === "production"
      ? new PostgresRateLimitStore("sensitive")
      : undefined,
  ...baseLimiterConfig,
  windowMs: 5 * 60_000,
  limit: 60,
});

export const tournamentPlayerMutationLimiter = rateLimit({
  store:
    env.NODE_ENV === "production"
      ? new PostgresRateLimitStore("tournament-player")
      : undefined,
  ...baseLimiterConfig,
  windowMs: 60_000,
  limit: 20,
  message: {
    ok: false,
    error: {
      code: "TOURNAMENT_PLAYER_RATE_LIMITED",
      message:
        "Too many tournament actions. Please slow down and try again shortly.",
    },
  },
});

export const tournamentMoneyMutationLimiter = rateLimit({
  store:
    env.NODE_ENV === "production"
      ? new PostgresRateLimitStore("tournament-money")
      : undefined,
  ...baseLimiterConfig,
  windowMs: 5 * 60_000,
  limit: 12,
  message: {
    ok: false,
    error: {
      code: "TOURNAMENT_MONEY_RATE_LIMITED",
      message:
        "Too many tournament funding actions. Please wait before submitting again.",
    },
  },
});

export const tournamentAdminMutationLimiter = rateLimit({
  store:
    env.NODE_ENV === "production"
      ? new PostgresRateLimitStore("tournament-admin")
      : undefined,
  ...baseLimiterConfig,
  windowMs: 5 * 60_000,
  limit: 45,
  message: {
    ok: false,
    error: {
      code: "TOURNAMENT_ADMIN_RATE_LIMITED",
      message:
        "Too many tournament admin actions. Please wait before retrying.",
    },
  },
});

export const chatMessageMutationLimiter = rateLimit({
  store:
    env.NODE_ENV === "production"
      ? new PostgresRateLimitStore("chat")
      : undefined,
  ...baseLimiterConfig,
  windowMs: 60_000,
  limit: 30,
  message: {
    ok: false,
    error: {
      code: "CHAT_MESSAGE_RATE_LIMITED",
      message:
        "Too many chat messages. Please slow down and try again shortly.",
    },
  },
});
