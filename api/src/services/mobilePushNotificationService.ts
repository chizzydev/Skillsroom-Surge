import { env } from "../config/env.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type { MobilePushDevice, MobilePushOutboxItem } from "../types/domain.js";
import { logger } from "../utils/logger.js";

const EXPO_PUSH_ENDPOINT = "https://exp.host/--/api/v2/push/send";
const MAX_MESSAGES_PER_REQUEST = 100;

type ExpoPushTicket = {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
};

type ExpoPushResponse = {
  data?: ExpoPushTicket[];
  errors?: Array<{ message?: string; code?: string }>;
};

let processing = false;
let kickTimer: ReturnType<typeof setTimeout> | null = null;

function chunks<T>(items: T[], size: number) {
  const grouped: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    grouped.push(items.slice(index, index + size));
  }
  return grouped;
}

function notificationData(item: MobilePushOutboxItem) {
  return {
    notification_id: item.notification_id,
    notification_type: item.notification_type,
    action_url: item.action_url,
    match_room_id: item.match_room_id,
    metadata: item.notification_metadata ?? {},
    source: "skillsroom"
  };
}

function messageFor(device: MobilePushDevice, item: MobilePushOutboxItem) {
  return {
    to: device.push_token,
    sound: "default",
    title: item.title ?? "Skillsroom update",
    body: item.body ?? "Open Skillsroom for the latest update.",
    data: notificationData(item),
    priority: "high",
    channelId: "skillsroom-updates"
  };
}

async function sendExpoMessages(messages: Array<ReturnType<typeof messageFor>>) {
  const headers: Record<string, string> = {
    accept: "application/json",
    "accept-encoding": "gzip, deflate",
    "content-type": "application/json"
  };
  if (env.EXPO_PUSH_ACCESS_TOKEN) headers.authorization = `Bearer ${env.EXPO_PUSH_ACCESS_TOKEN}`;

  const response = await fetch(EXPO_PUSH_ENDPOINT, {
    method: "POST",
    headers,
    body: JSON.stringify(messages)
  });

  if (!response.ok) {
    throw new Error(`Expo push request failed with HTTP ${response.status}.`);
  }

  return response.json() as Promise<ExpoPushResponse>;
}

async function deliverOutboxItem(item: MobilePushOutboxItem) {
  const devices = await communityQueries.listMobilePushDevicesForUser(item.user_id);
  if (!devices.length) {
    await communityQueries.markMobilePushOutboxCancelled(item.id, "No active mobile push device is registered.");
    return;
  }

  let deliveredCount = 0;
  const messages = devices.map((device) => messageFor(device, item));

  for (const group of chunks(messages, MAX_MESSAGES_PER_REQUEST)) {
    const response = await sendExpoMessages(group);
    if (response.errors?.length) {
      logger.warn({ errors: response.errors, outboxId: item.id }, "Expo push returned request-level errors.");
    }

    const tickets = response.data ?? [];
    await Promise.all(tickets.map(async (ticket, index) => {
      const token = group[index]?.to;
      if (ticket.status === "ok") {
        deliveredCount += 1;
        return;
      }

      if (token && ticket.details?.error === "DeviceNotRegistered") {
        await communityQueries.disableMobilePushToken(token);
      }
      logger.warn({ error: ticket.details?.error, message: ticket.message, outboxId: item.id }, "Expo push ticket failed.");
    }));
  }

  if (deliveredCount > 0) {
    await communityQueries.markMobilePushOutboxDelivered(item.id);
    return;
  }

  await communityQueries.markMobilePushOutboxFailed(item.id, "Expo did not accept any registered device token.", item.attempt_count);
}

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
    }
  ) => {
    const device = await communityQueries.upsertMobilePushDevice(actor.id, {
      ...input,
      metadata: { registered_by: "mobile_app" }
    });
    mobilePushNotificationService.kick();
    return { device };
  },

  unregisterDevice: async (actor: AuthenticatedUser, pushToken: string) => {
    const device = await communityQueries.disableMobilePushDevice(actor.id, pushToken);
    return { device };
  },

  processPending: async (limit = 50) => {
    if (processing) return { processed: 0 };
    processing = true;
    let processed = 0;

    try {
      const items = await communityQueries.listDueMobilePushOutbox(limit);
      for (const item of items) {
        try {
          await deliverOutboxItem(item);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Mobile push delivery failed.";
          await communityQueries.markMobilePushOutboxFailed(item.id, message, item.attempt_count);
          logger.warn({ err: error, outboxId: item.id }, "Mobile push outbox delivery failed.");
        } finally {
          processed += 1;
        }
      }
      return { processed };
    } finally {
      processing = false;
    }
  },

  kick: () => {
    if (kickTimer) return;

    kickTimer = setTimeout(() => {
      kickTimer = null;
      void mobilePushNotificationService.processPending().catch((error) => {
        logger.warn({ err: error }, "Mobile push outbox processing failed.");
      });
    }, 1500);
    kickTimer.unref?.();
  }
};
