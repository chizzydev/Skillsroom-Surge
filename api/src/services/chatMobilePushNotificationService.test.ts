import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listMobilePushRecipientsForMessage: vi.fn(),
  createNotification: vi.fn(),
  emitNotificationCreated: vi.fn(),
  loggerWarn: vi.fn()
}));

vi.mock("../db/queries/communityMessagingQueries.js", () => ({
  communityMessagingQueries: {
    listMobilePushRecipientsForMessage: mocks.listMobilePushRecipientsForMessage
  }
}));

vi.mock("../db/queries/communityQueries.js", () => ({
  communityQueries: {
    createNotification: mocks.createNotification
  }
}));

vi.mock("./realtimeEventService.js", () => ({
  realtimeEventService: {
    emitNotificationCreated: mocks.emitNotificationCreated
  }
}));

vi.mock("../utils/logger.js", () => ({
  logger: {
    warn: mocks.loggerWarn
  }
}));

import {
  CHAT_ACTIVE_CHANNEL_PUSH_SUPPRESSION_SECONDS,
  chatMobilePushBody,
  chatMobilePushNotificationService,
  chatMobilePushNotificationType,
  chatMobilePushPreview,
  chatMobilePushTitle
} from "./chatMobilePushNotificationService.js";
import type { ChatChannel } from "../db/queries/communityMessagingQueries.js";

function channel(input: Partial<ChatChannel> = {}): ChatChannel {
  return {
    id: "channel-1",
    slug: "global_lobby",
    channel_type: "group",
    visibility: "public",
    status: "active",
    title: "Global Chat",
    description: null,
    game_id: null,
    tournament_id: null,
    match_room_id: null,
    created_by_user_id: "owner-1",
    metadata: {},
    last_message_id: null,
    last_message_at: null,
    created_at: new Date(0).toISOString(),
    updated_at: new Date(0).toISOString(),
    slow_mode_seconds: 0,
    lockdown_until: null,
    lockdown_reason: null,
    locked_by_user_id: null,
    ...input
  };
}

describe("chatMobilePushNotificationService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listMobilePushRecipientsForMessage.mockResolvedValue([]);
    mocks.createNotification.mockImplementation(async (input: { userId: string; notificationType: string }) => ({
      id: `notification-${input.userId}`,
      user_id: input.userId,
      notification_type: input.notificationType,
      match_room_id: null,
      title: "Global Chat",
      action_url: "/chat",
      created_at: new Date(0).toISOString()
    }));
    mocks.emitNotificationCreated.mockResolvedValue([]);
  });

  it("builds concise chat push copy", () => {
    const group = channel();
    const dm = channel({ channel_type: "dm", title: "Private DM" });

    expect(chatMobilePushPreview({ body: "  GM   GM, house. ", hasAttachments: false })).toBe("GM GM, house.");
    expect(chatMobilePushPreview({ body: "", hasAttachments: true })).toBe("Shared a photo");
    expect(chatMobilePushTitle({ channel: group, senderLabel: "Based Chad" })).toBe("Global Chat");
    expect(chatMobilePushTitle({ channel: dm, senderLabel: "Based Chad" })).toBe("Based Chad");
    expect(chatMobilePushBody({ channel: group, senderLabel: "Based Chad", preview: "GM" })).toBe("Based Chad: GM");
    expect(chatMobilePushBody({ channel: dm, senderLabel: "Based Chad", preview: "GM" })).toBe("GM");
    expect(chatMobilePushNotificationType({ channel: group, mentioned: true })).toBe("chat_message_mention");
    expect(chatMobilePushNotificationType({ channel: dm, mentioned: false })).toBe("chat_dm_message");
  });

  it("creates tappable mobile notifications for eligible chat recipients", async () => {
    mocks.listMobilePushRecipientsForMessage.mockResolvedValue([
      { user_id: "recipient-all" },
      { user_id: "recipient-mentioned" }
    ]);
    const group = channel({ slug: "global room" });

    const result = await chatMobilePushNotificationService.deliverMessage({
      channel: group,
      messageId: "message-1",
      senderUserId: "sender-1",
      senderLabel: "Based Chad",
      body: "GG house",
      hasAttachments: false,
      mentionedUserIds: ["recipient-mentioned"]
    });

    expect(result).toEqual({ delivered: 2 });
    expect(mocks.listMobilePushRecipientsForMessage).toHaveBeenCalledWith({
      channelId: "channel-1",
      channelType: "group",
      senderUserId: "sender-1",
      mentionedUserIds: ["recipient-mentioned"],
      activeChannelSuppressionSeconds: CHAT_ACTIVE_CHANNEL_PUSH_SUPPRESSION_SECONDS
    });
    expect(mocks.createNotification).toHaveBeenCalledTimes(2);
    expect(mocks.createNotification).toHaveBeenNthCalledWith(1, expect.objectContaining({
      userId: "recipient-all",
      actorUserId: "sender-1",
      title: "Global Chat",
      body: "Based Chad: GG house",
      actionUrl: "/chat?channel=global%20room&message=message-1",
      notificationType: "chat_message"
    }));
    expect(mocks.createNotification).toHaveBeenNthCalledWith(2, expect.objectContaining({
      userId: "recipient-mentioned",
      notificationType: "chat_message_mention"
    }));
    expect(mocks.emitNotificationCreated).toHaveBeenCalledTimes(2);
  });

  it("does not create notifications when no mobile recipient is eligible", async () => {
    const result = await chatMobilePushNotificationService.deliverMessage({
      channel: channel(),
      messageId: "message-1",
      senderUserId: "sender-1",
      senderLabel: "Based Chad",
      body: "GG",
      hasAttachments: false,
      mentionedUserIds: []
    });

    expect(result).toEqual({ delivered: 0 });
    expect(mocks.createNotification).not.toHaveBeenCalled();
    expect(mocks.emitNotificationCreated).not.toHaveBeenCalled();
  });
});
