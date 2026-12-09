import type { AuthAttemptContext, AuthenticatedUser } from "../types/auth.js";
import { logger } from "../utils/logger.js";

type SecuritySeverity = "info" | "warning" | "critical";

type SecurityEventInput = {
  event: string;
  severity?: SecuritySeverity;
  actor?: AuthenticatedUser;
  targetUserId?: string;
  message: string;
  context?: AuthAttemptContext;
  metadata?: Record<string, unknown>;
};

export const securityEventService = {
  async record(input: SecurityEventInput) {
    logger[input.severity === "critical" ? "warn" : "info"](
      {
        event: input.event,
        severity: input.severity ?? "info",
        actorUserId: input.actor?.id,
        actorRole: input.actor?.role,
        targetUserId: input.targetUserId,
        requestId: input.context?.requestId,
        ipAddress: input.context?.ipAddress,
        userAgent: input.context?.userAgent,
        method: input.context?.method,
        path: input.context?.path,
        metadata: input.metadata ?? {}
      },
      input.message
    );
  }
};
