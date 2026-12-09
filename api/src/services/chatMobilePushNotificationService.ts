import { communityQueries } from "../db/queries/communityQueries.js";
import { communityMessagingQueries, type ChatChannel } from "../db/queries/communityMessagingQueries.js";
import { logger } from "../utils/logger.js";
import { realtimeEventService } from "./realtimeEventService.js";

export const CHAT_ACTIVE_CHANNEL_PUSH_SUPPRESSION_SECONDS = 75;

function compactText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function chatMobilePushPreview(input: { body: string; hasAttachments: boolean }) {
  const body = compactText(input.body);
  return (body || (input.hasAttachments ? "Shared a photo" : "Sent a message")).slice(0, 180);
}

export function chatMobilePushTitle(input: { channel: Pick<ChatChannel, "channel_type" | "title">; senderLabel: string }) {
  return input.channel.channel_type === "dm" ? input.senderLabel : input.channel.title;
}

export function chatMobilePushBody(input: {
  channel: Pick<ChatChannel, "channel_type">;
  senderLabel: string;
  preview: string;
}) {
  return input.channel.channel_type === "dm"
    ? input.preview
    : `${input.senderLabel}: ${input.preview}`.slice(0, 180);
}

export function chatMobilePushNotificationType(input: { channel: Pick<ChatChannel, "channel_type">; mentioned: boolean }) {
  if (input.channel.channel_type === "dm") return "chat_dm_message";
  return input.mentioned ? "chat_message_mention" : "chat_message";
}

export const chatMobilePushNotificationService = {
  deliverMessage: async (input: {
    channel: ChatChannel;
    messageId: string;
    senderUserId: string;
    senderLabel: string;
    body: string;
    hasAttachments: boolean;
    mentionedUserIds: string[];
  }) => {
    const recipients = await communityMessagingQueries.listMobilePushRecipientsForMessage({
      channelId: input.channel.id,
      channelType: input.channel.channel_type,
      senderUserId: input.senderUserId,
      mentionedUserIds: input.mentionedUserIds,
      activeChannelSuppressionSeconds: CHAT_ACTIVE_CHANNEL_PUSH_SUPPRESSION_SECONDS
    });

    if (!recipients.length) return { delivered: 0 };

    const mentioned = new Set(input.mentionedUserIds);
    const preview = chatMobilePushPreview({ body: input.body, hasAttachments: input.hasAttachments });
    const title = chatMobilePushTitle({ channel: input.channel, senderLabel: input.senderLabel });
    const body = chatMobilePushBody({ channel: input.channel, senderLabel: input.senderLabel, preview });
    const actionUrl = `/chat?channel=${encodeURIComponent(input.channel.slug)}&message=${encodeURIComponent(input.messageId)}`;

    let delivered = 0;
    for (const recipient of recipients) {
      try {
        const notification = await communityQueries.createNotification({
          userId: recipient.user_id,
          actorUserId: input.senderUserId,
          title,
          body,
          actionUrl,
          notificationType: chatMobilePushNotificationType({
            channel: input.channel,
            mentioned: mentioned.has(recipient.user_id)
          }),
          metadata: {
            chat_channel_id: input.channel.id,
            chat_channel_slug: input.channel.slug,
            chat_message_id: input.messageId,
            chat_channel_type: input.channel.channel_type,
            sender_user_id: input.senderUserId
          }
        });
        await realtimeEventService.emitNotificationCreated(notification, input.senderUserId);
        delivered += 1;
      } catch (error) {
        logger.warn(
          { err: error, channelId: input.channel.id, messageId: input.messageId, recipientUserId: recipient.user_id },
          "Chat mobile push notification creation failed."
        );
      }
    }

    return { delivered };
  }
};
