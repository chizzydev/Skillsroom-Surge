import type { Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

function parseForwardedFor(header: string | string[] | undefined) {
  const rawValue = Array.isArray(header) ? header.join(",") : header;
  if (!rawValue) return null;

  for (const entry of rawValue.split(",")) {
    for (const part of entry.split(";")) {
      const [key, ...rest] = part.split("=");
      if (!key || rest.length === 0 || key.trim().toLowerCase() !== "for") continue;

      const candidate = rest.join("=").trim().replace(/^"|"$/g, "");
      if (!candidate || candidate.toLowerCase() === "unknown" || candidate.startsWith("_")) continue;

      if (candidate.startsWith("[")) {
        const closingIndex = candidate.indexOf("]");
        if (closingIndex > 1) return candidate.slice(1, closingIndex);
      }

      const ipv4WithPort = candidate.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
      if (ipv4WithPort) return ipv4WithPort[1] ?? null;

      return candidate;
    }
  }

  return null;
}

function rateLimitKey(request: Request) {
  const forwardedIp = parseForwardedFor(request.headers.forwarded);
  const fallbackIp = request.ip || request.socket.remoteAddress || "127.0.0.1";
  return ipKeyGenerator(forwardedIp || fallbackIp);
}

const baseLimiterConfig = {
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: rateLimitKey
} as const;

export const apiRateLimiter = rateLimit({
  ...baseLimiterConfig,
  windowMs: 60_000,
  limit: 240
});

export const sensitiveMutationLimiter = rateLimit({
  ...baseLimiterConfig,
  windowMs: 5 * 60_000,
  limit: 60
});

export const tournamentPlayerMutationLimiter = rateLimit({
  ...baseLimiterConfig,
  windowMs: 60_000,
  limit: 20,
  message: {
    ok: false,
    error: {
      code: "TOURNAMENT_PLAYER_RATE_LIMITED",
      message: "Too many tournament actions. Please slow down and try again shortly."
    }
  }
});

export const tournamentMoneyMutationLimiter = rateLimit({
  ...baseLimiterConfig,
  windowMs: 5 * 60_000,
  limit: 12,
  message: {
    ok: false,
    error: {
      code: "TOURNAMENT_MONEY_RATE_LIMITED",
      message: "Too many tournament funding actions. Please wait before submitting again."
    }
  }
});

export const tournamentAdminMutationLimiter = rateLimit({
  ...baseLimiterConfig,
  windowMs: 5 * 60_000,
  limit: 45,
  message: {
    ok: false,
    error: {
      code: "TOURNAMENT_ADMIN_RATE_LIMITED",
      message: "Too many tournament admin actions. Please wait before retrying."
    }
  }
});

export const chatMessageMutationLimiter = rateLimit({
  ...baseLimiterConfig,
  windowMs: 60_000,
  limit: 30,
  message: {
    ok: false,
    error: {
      code: "CHAT_MESSAGE_RATE_LIMITED",
      message: "Too many chat messages. Please slow down and try again shortly."
    }
  }
});
