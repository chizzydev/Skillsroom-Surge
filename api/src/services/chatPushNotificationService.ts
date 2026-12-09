import webPush from "web-push";
import { env } from "../config/env.js";
import { communityMessagingQueries, type ChatChannel, type ChatPushRecipient } from "../db/queries/communityMessagingQueries.js";
import { logger } from "../utils/logger.js";

const configured = Boolean(env.WEB_PUSH_PUBLIC_KEY && env.WEB_PUSH_PRIVATE_KEY);

if (configured) {
  webPush.setVapidDetails(env.WEB_PUSH_SUBJECT, env.WEB_PUSH_PUBLIC_KEY!, env.WEB_PUSH_PRIVATE_KEY!);
}

function subscriptionFor(recipient: ChatPushRecipient): webPush.PushSubscription {
  const p256dh = typeof recipient.keys.p256dh === "string" ? recipient.keys.p256dh : "";
  const auth = typeof recipient.keys.auth === "string" ? recipient.keys.auth : "";
  return { endpoint: recipient.endpoint, keys: { p256dh, auth } };
}

export const chatPushNotificationService = {
  isConfigured: () => configured,

  deliverMessage: async (input: {
    channel: ChatChannel;
    messageId: string;
    senderUserId: string;
    senderLabel: string;
    body: string;
    hasAttachments: boolean;
    mentionedUserIds: string[];
  }): Promise<void> => {
    if (!configured) return;
    const recipients = await communityMessagingQueries.listPushRecipientsForMessage({
      channelId: input.channel.id,
      channelType: input.channel.channel_type,
      senderUserId: input.senderUserId,
      mentionedUserIds: input.mentionedUserIds
    });
    if (!recipients.length) return;

    const preview = input.body.trim() || (input.hasAttachments ? "Shared a photo" : "Sent a message");
    const payload = JSON.stringify({
      title: input.channel.channel_type === "dm" ? input.senderLabel : input.channel.title,
      body: input.channel.channel_type === "dm" ? preview.slice(0, 180) : `${input.senderLabel}: ${preview}`.slice(0, 180),
      tag: `skillsroom-chat-${input.channel.id}`,
      url: `/chat?channel=${encodeURIComponent(input.channel.slug)}&message=${encodeURIComponent(input.messageId)}`
    });

    const results = await Promise.allSettled(recipients.map(async (recipient) => {
      try {
        await webPush.sendNotification(subscriptionFor(recipient), payload, { TTL: 60 * 60, urgency: "high" });
      } catch (error) {
        const statusCode = typeof error === "object" && error !== null && "statusCode" in error
          ? Number((error as { statusCode?: unknown }).statusCode)
          : 0;
        if (statusCode === 404 || statusCode === 410) {
          await communityMessagingQueries.disablePushSubscription(recipient.endpoint);
          return;
        }
        throw error;
      }
    }));

    const rejected = results.filter((result) => result.status === "rejected");
    if (rejected.length) logger.warn({ rejected: rejected.length, recipients: recipients.length }, "Some chat push notifications failed.");
  }
};
