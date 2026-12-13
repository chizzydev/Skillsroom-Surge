import { dbPool } from "../config/db.js";
import { env } from "../config/env.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import { logger } from "../utils/logger.js";
import {
  deliverMobilePush,
  reconcileMobilePushReceipts,
} from "./network/pushDeliveryService.js";
let processing = false;
let kickTimer: ReturnType<typeof setTimeout> | null = null;
export const mobilePushNotificationService = {
  registerDevice: async (
    actor: AuthenticatedUser,
    input: {
      pushToken: string;
      platform: "android" | "ios";
      deviceId?: string | null;
      installationId?: string | null;
      appVersion?: string | null;
      enabled?: boolean;
    },
  ) => {
    if (
      !/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(
        input.pushToken,
      )
    )
      throw new AppError(
        "Invalid Expo device token.",
        400,
        "PUSH_TOKEN_INVALID",
      );
    const db = await dbPool.connect();
    try {
      await db.query("BEGIN");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('mobile-push-registration',0))",
      );
      // Middleware may have authenticated this request before it waited for the device lock.
      if (actor.sessionId) {
        const live = await db.query(
          "SELECT 1 FROM auth_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.status='active' FOR SHARE OF s,u",
          [actor.sessionId, actor.id],
        );
        if (!live.rowCount)
          throw new AppError(
            "This session has ended. Sign in before registering this phone.",
            403,
            "PUSH_SESSION_ENDED",
          );
      } else if (actor.provider === "skill-rooms") {
        throw new AppError(
          "An active session is required.",
          403,
          "PUSH_SESSION_REQUIRED",
        );
      }
      if (input.installationId)
        await db.query(
          "UPDATE mobile_push_devices SET enabled=false,disabled_at=clock_timestamp(),updated_at=clock_timestamp() WHERE provider='expo' AND installation_id=$1 AND push_token<>$2 AND enabled",
          [input.installationId, input.pushToken],
        );
      const device = await communityQueries.upsertMobilePushDevice(
        actor.id,
        { ...input, metadata: { registered_by: "mobile_app" } },
        db,
      );
      await db.query("COMMIT");
      mobilePushNotificationService.kick();
      return { device };
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
  },
  unregisterDevice: async (actor: AuthenticatedUser, pushToken: string) => ({
    device: await communityQueries.disableMobilePushDevice(actor.id, pushToken),
  }),
  processPending: async (limit = 50) => {
    if (processing) return { processed: 0 };
    processing = true;
    let processed = 0;
    try {
      await reconcileMobilePushReceipts();
      const items = await communityQueries.listDueMobilePushOutbox(limit);
      for (const item of items) {
        try {
          await deliverMobilePush(item);
        } catch (error) {
          await dbPool.query(
            "UPDATE mobile_push_outbox SET status='failed',next_attempt_at=clock_timestamp()+INTERVAL '1 minute',lease_until=NULL,last_error='Delivery worker failed before a durable outcome',updated_at=clock_timestamp() WHERE id=$1 AND lease_id=$2::uuid",
            [item.id, item.lease_id],
          );
          logger.warn(
            { err: error, outboxId: item.id },
            "Mobile push worker failed; durable per-device outcomes are preserved.",
          );
        } finally {
          processed++;
        }
      }
      return { processed };
    } finally {
      processing = false;
    }
  },
  kick: () => {
    if (env.NODE_ENV === "production" && env.SERVICE_ROLE !== "worker") return;
    if (kickTimer) return;
    kickTimer = setTimeout(() => {
      kickTimer = null;
      void mobilePushNotificationService
        .processPending()
        .catch((error) =>
          logger.warn({ err: error }, "Mobile push worker failed."),
        );
    }, 1500);
    kickTimer.unref?.();
  },
};
