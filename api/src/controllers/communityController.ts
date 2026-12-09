import type { Request, Response } from "express";
import { communityMessagingService } from "../services/communityMessagingService.js";
import { communityService } from "../services/communityService.js";
import { chatMediaStorageService } from "../services/chatMediaStorageService.js";
import { chatPerformanceMetricsService, measuredChatMetric } from "../services/chatPerformanceMetricsService.js";
import { mobilePushNotificationService } from "../services/mobilePushNotificationService.js";
import { realtimeEventService } from "../services/realtimeEventService.js";
import type { NotificationStatus, RoomInviteStatus } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { sendCachedOk } from "../utils/httpCache.js";

function requireUser(req: Request) {
  if (!req.authUser) throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  return req.authUser;
}

function requiredParam(value: unknown, name: string) {
  if (typeof value !== "string") throw new AppError(`Route parameter ${name} is required.`, 400, "ROUTE_PARAM_REQUIRED");
  return value;
}

function requireRawBody(req: Request) {
  if (!Buffer.isBuffer(req.body)) {
    throw new AppError("Attachment content must be sent as application/octet-stream.", 415, "CHAT_ATTACHMENT_CONTENT_TYPE");
  }
  return req.body;
}

function decodedHeader(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const realtimeActivePollDelayMs = 250;
const realtimeIdlePollDelayMs = 5_000;
const realtimeHeartbeatIntervalMs = 25_000;

export const communityController = {
  chatPerformanceMetrics: async (_req: Request, res: Response) => {
    res.json(ok(await chatPerformanceMetricsService.snapshot()));
  },

  realtimeStream: async (req: Request, res: Response) => {
    const actor = requireUser(req);
    const requestedCursor = typeof req.query.cursor === "string" ? req.query.cursor : null;
    const lastEventId = typeof req.headers["last-event-id"] === "string" ? req.headers["last-event-id"] : null;
    let cursor = requestedCursor ?? lastEventId ?? null;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    let closed = false;
    let countedClosed = false;
    let lastHeartbeatAt = 0;
    chatPerformanceMetricsService.sseOpened();

    const closeStream = () => {
      closed = true;
      if (!countedClosed) {
        countedClosed = true;
        chatPerformanceMetricsService.sseClosed();
      }
    };

    req.on("close", closeStream);
    req.on("aborted", closeStream);

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    if (!cursor) {
      cursor = await realtimeEventService.latestVisibleId(actor);
    }

    const writeEvent = (event: string, payload: unknown, id?: string) => {
      if (id) res.write(`id: ${id}\n`);
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    writeEvent("ready", { cursor, connected_at: new Date().toISOString() });

    while (!closed) {
      const events = await realtimeEventService.listVisibleSince(actor, cursor, limit);
      if (events.length) {
        for (const event of events) {
          writeEvent("realtime-event", event, event.id);
          cursor = event.id;
        }
      } else {
        const now = Date.now();
        if (now - lastHeartbeatAt >= realtimeHeartbeatIntervalMs) {
          lastHeartbeatAt = now;
          writeEvent("heartbeat", { cursor, at: new Date(now).toISOString() });
        }
      }

      if (closed) break;
      await new Promise((resolve) => setTimeout(resolve, events.length ? realtimeActivePollDelayMs : realtimeIdlePollDelayMs));
    }

    res.end();
  },

  socialProof: async (req: Request, res: Response) => {
    sendCachedOk(req, res, await communityService.socialProof(), "public-short");
  },

  chatChannels: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.listChannels(requireUser(req))));
  },

  chatBootstrap: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.chatBootstrap(requireUser(req), {
      channel: req.query.channel as string | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      view: req.query.view as "full" | "list" | undefined
    })));
  },

  chatChannelControls: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.channelControls(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug")
    )));
  },

  updateChatNotificationControls: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.updateChannelNotificationControls(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        notificationLevel: req.body.notification_level,
        dmNotificationLevel: req.body.dm_notification_level,
        pushEnabled: req.body.push_enabled,
        browserPushEnabled: req.body.browser_push_enabled,
        mobilePushEnabled: req.body.mobile_push_enabled
      }
    )));
  },

  updateChatChannelControls: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.updateChannelControls(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        slowModeSeconds: req.body.slow_mode_seconds,
        lockdownMinutes: req.body.lockdown_minutes,
        lockdownReason: req.body.lockdown_reason,
        unlock: req.body.unlock
      }
    )));
  },

  chatPushSubscriptions: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.pushSubscriptions(requireUser(req))));
  },

  registerChatPushSubscription: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.registerPushSubscription(
      requireUser(req),
      {
        endpoint: req.body.endpoint,
        keys: req.body.keys,
        enabled: req.body.enabled,
        userAgent: req.headers["user-agent"] ?? null
      }
    )));
  },

  registerMobilePushDevice: async (req: Request, res: Response) => {
    res.status(201).json(ok(await mobilePushNotificationService.registerDevice(
      requireUser(req),
      {
        pushToken: req.body.push_token,
        platform: req.body.platform,
        deviceId: req.body.device_id,
        installationId: req.body.installation_id,
        appVersion: req.body.app_version,
        enabled: req.body.enabled
      }
    )));
  },

  unregisterMobilePushDevice: async (req: Request, res: Response) => {
    res.json(ok(await mobilePushNotificationService.unregisterDevice(requireUser(req), req.body.push_token)));
  },

  createChatChannel: async (req: Request, res: Response) => {
    const result = await communityMessagingService.createChannel(requireUser(req), {
      channelType: req.body.channel_type,
      title: req.body.title,
      slug: req.body.slug,
      description: req.body.description,
      visibility: req.body.visibility,
      gameId: req.body.game_id,
      gameSlug: req.body.game_slug,
      tournamentId: req.body.tournament_id,
      matchRoomId: req.body.match_room_id
    });
    res.status(201).json(ok(result));
  },

  chatMessages: async (req: Request, res: Response) => {
    res.json(ok(await measuredChatMetric("message_list_latency", () => communityMessagingService.listMessages(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        before: req.query.before as string | undefined,
        after: req.query.after as string | undefined,
        cursor: req.query.cursor as string | undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        view: req.query.view as "full" | "list" | undefined
      }
    ))));
  },

  searchChatMessages: async (req: Request, res: Response) => {
    res.json(ok(await measuredChatMetric("search_latency", () => communityMessagingService.searchMessages(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        q: req.query.q as string | undefined,
        user: req.query.user as string | undefined,
        dateFrom: req.query.date_from as string | undefined,
        dateTo: req.query.date_to as string | undefined,
        mentions: req.query.mentions as "any" | "me" | undefined,
        links: req.query.links === undefined ? undefined : String(req.query.links) === "true",
        pinned: req.query.pinned === undefined ? undefined : String(req.query.pinned) === "true",
        cursor: req.query.cursor as string | undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined
      }
    ))));
  },

  chatMessageDetail: async (req: Request, res: Response) => {
    const allowedIncludes = new Set(["attachments", "poll", "thread", "all"] as const);
    const include = String(req.query.include ?? "all")
      .split(",")
      .map((item) => item.trim())
      .filter((item): item is "attachments" | "poll" | "thread" | "all" => allowedIncludes.has(item as "attachments" | "poll" | "thread" | "all"));

    res.json(ok(await communityMessagingService.messageDetail(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      include.length ? include : ["all"]
    )));
  },
  chatMessageContext: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.messageContext(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId")
    )));
  },

  chatThread: async (req: Request, res: Response) => {
    res.json(ok(await measuredChatMetric("thread_latency", () => communityMessagingService.thread(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      {
        cursor: req.query.cursor as string | undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        view: req.query.view === "list" ? "list" : undefined
      }
    ))));
  },

  chatReactionDetails: async (req: Request, res: Response) => {
    res.json(ok(await measuredChatMetric("reaction_latency", () => communityMessagingService.reactionDetails(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId")
    ))));
  },

  forwardChatMessage: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.forwardMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      req.body.destination_channel
    )));
  },

  toggleChatBookmark: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.toggleBookmark(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId")
    )));
  },

  chatBookmarks: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.listBookmarks(requireUser(req))));
  },

  chatMentionUsers: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.mentionUsers(requireUser(req), String(req.query.q ?? ""))));
  },

  chatMedia: async (req: Request, res: Response) => {
    res.json(ok(await measuredChatMetric("media_latency", () => communityMessagingService.listMedia(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), {
      before: req.query.before as string | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined
    }))));
  },

  reserveChatAttachment: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.reserveAttachment(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), req.body.original_name)));
  },

  completeChatAttachment: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.completeAttachment(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), requiredParam(req.params.attachmentId, "attachmentId"), {
      attachmentType: req.body.attachment_type, storageKey: req.body.storage_key, mimeType: req.body.mime_type, byteSize: req.body.byte_size,
      width: req.body.width, height: req.body.height, sha256: req.body.sha256
    })));
  },

  uploadChatAttachmentContent: async (req: Request, res: Response) => {
    const result = await communityMessagingService.uploadAttachmentContent(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.attachmentId, "attachmentId"),
      {
        bytes: requireRawBody(req),
        mimeType: typeof req.headers["x-chat-attachment-mime-type"] === "string" ? req.headers["x-chat-attachment-mime-type"] : null,
        originalName: decodedHeader(req.headers["x-chat-attachment-name"])
      }
    );
    res.json(ok(result));
  },

  cancelChatAttachment: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.cancelAttachment(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), requiredParam(req.params.attachmentId, "attachmentId"))));
  },

  chatAttachmentAccess: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.attachmentAccess(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), requiredParam(req.params.attachmentId, "attachmentId"))));
  },

  chatMediaContent: async (req: Request, res: Response) => {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    const media = chatMediaStorageService.verify(token);
    if (!media) throw new AppError("Media link is invalid or expired.", 403, "CHAT_MEDIA_TOKEN_INVALID");
    const bytes = await chatMediaStorageService.read(media.storageKey);
    res.setHeader("cache-control", "private, max-age=300, immutable");
    res.setHeader("content-disposition", "inline");
    res.setHeader("content-length", String(bytes.byteLength));
    res.setHeader("content-type", media.mimeType);
    res.setHeader("x-content-type-options", "nosniff");
    res.end(bytes);
  },

  reportChatAttachment: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.reportAttachment(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), requiredParam(req.params.attachmentId, "attachmentId"), req.body.reason)));
  },

  hideChatAttachment: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.moderateAttachment(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), requiredParam(req.params.attachmentId, "attachmentId"), "hidden", req.body.reason)));
  },

  deleteChatAttachment: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.moderateAttachment(requireUser(req), requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"), requiredParam(req.params.attachmentId, "attachmentId"), "deleted", req.body.reason)));
  },

  chatPresence: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.presence(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug")
    )));
  },

  chatHeartbeat: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.heartbeat(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug")
    )));
  },

  chatTyping: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.setTyping(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      req.body.is_typing
    )));
  },

  markChatRead: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.markRead(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      req.body.message_id
    )));
  },

  createDmRequest: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.createDmRequest(requireUser(req), {
      recipientUserId: req.body.recipient_user_id,
      recipientUsername: req.body.recipient_username,
      introMessage: req.body.intro_message
    })));
  },

  dmRequests: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.listDmRequests(requireUser(req))));
  },

  respondDmRequest: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.respondDmRequest(
      requireUser(req),
      requiredParam(req.params.requestId, "requestId"),
      req.body.response
    )));
  },

  blockChatUser: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.blockUser(requireUser(req), {
      userId: req.body.user_id,
      username: req.body.username,
      reason: req.body.reason
    })));
  },

  blockedChatUsers: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.blockedUsers(requireUser(req))));
  },

  unblockChatUser: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.unblockUser(
      requireUser(req),
      requiredParam(req.params.blockedUserId, "blockedUserId")
    )));
  },

  reportChatUser: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.reportUser(requireUser(req), {
      userId: req.body.user_id,
      username: req.body.username,
      reason: req.body.reason
    })));
  },

  dmAbuse: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.adminDmAbuse(requireUser(req))));
  },

  sendChatMessage: async (req: Request, res: Response) => {
    const result = await measuredChatMetric("send_latency", () => communityMessagingService.sendMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        body: req.body.body,
        clientMessageId: req.body.client_message_id,
        replyToMessageId: req.body.reply_to_message_id,
        attachmentIds: req.body.attachment_ids
      }
    ));
    res.status(201).json(ok(result));
  },

  createChatPoll: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.createPoll(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        question: req.body.question,
        options: req.body.options,
        allowMultiple: req.body.allow_multiple,
        closesAt: req.body.closes_at
      }
    )));
  },

  voteChatPoll: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.votePoll(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      req.body.option_ids
    )));
  },

  scheduledChatAnnouncements: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.scheduledAnnouncements(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug")
    )));
  },

  scheduleChatAnnouncement: async (req: Request, res: Response) => {
    res.status(201).json(ok(await communityMessagingService.scheduleAnnouncement(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      { body: req.body.body, scheduledFor: req.body.scheduled_for }
    )));
  },

  cancelScheduledChatAnnouncement: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.cancelScheduledAnnouncement(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.announcementId, "announcementId")
    )));
  },

  editChatMessage: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.editMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      { body: req.body.body }
    )));
  },

  reactChatMessage: async (req: Request, res: Response) => {
    res.json(ok(await measuredChatMetric("reaction_latency", () => communityMessagingService.reactToMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      { reaction: req.body.reaction }
    ))));
  },

  pinChatMessage: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.pinMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      { durationHours: req.body.duration_hours }
    )));
  },

  unpinChatMessage: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.unpinMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId")
    )));
  },

  createSystemChatMessage: async (req: Request, res: Response) => {
    const result = await communityMessagingService.createSystemMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        body: req.body.body,
        systemType: req.body.system_type,
        metadata: req.body.metadata
      }
    );
    res.status(201).json(ok(result));
  },

  reportChatMessage: async (req: Request, res: Response) => {
    const result = await communityMessagingService.reportMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      { reason: req.body.reason }
    );
    res.status(201).json(ok(result));
  },

  chatModerationQueue: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.listModerationQueue(requireUser(req))));
  },

  chatMessageEditHistory: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.messageEditHistory(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId")
    )));
  },

  hideChatMessage: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.hideMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      req.body.reason
    )));
  },

  deleteChatMessage: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.deleteMessage(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      requiredParam(req.params.messageId, "messageId"),
      req.body.reason
    )));
  },

  muteChatMember: async (req: Request, res: Response) => {
    res.json(ok(await communityMessagingService.muteMember(
      requireUser(req),
      requiredParam(req.params.channelIdOrSlug, "channelIdOrSlug"),
      {
        userId: req.body.user_id,
        durationMinutes: req.body.duration_minutes,
        reason: req.body.reason
      }
    )));
  },

  livestreams: async (req: Request, res: Response) => {
    res.json(ok(await communityService.livestreams({
      targetType: req.query.target_type as "tournament" | "match_room",
      tournamentId: req.query.tournament_id as string | undefined,
      matchRoomId: req.query.match_room_id as string | undefined
    })));
  },

  accessibleLivestreams: async (req: Request, res: Response) => {
    res.json(ok(await communityService.accessibleLivestreams(requireUser(req), {
      targetType: req.query.target_type as "tournament" | "match_room",
      tournamentId: req.query.tournament_id as string | undefined,
      matchRoomId: req.query.match_room_id as string | undefined
    })));
  },

  manageLivestreams: async (req: Request, res: Response) => {
    res.json(ok(await communityService.manageLivestreams(requireUser(req), {
      targetType: req.query.target_type as "tournament" | "match_room",
      tournamentId: req.query.tournament_id as string | undefined,
      matchRoomId: req.query.match_room_id as string | undefined
    })));
  },

  createLivestream: async (req: Request, res: Response) => {
    const livestream = await communityService.createLivestream({
      actor: requireUser(req),
      targetType: req.body.target_type,
      tournamentId: req.body.tournament_id,
      matchRoomId: req.body.match_room_id,
      provider: req.body.provider,
      visibility: req.body.visibility,
      streamRole: req.body.stream_role,
      playbackStatus: req.body.playback_status,
      title: req.body.title,
      streamUrl: req.body.stream_url,
      displayOrder: req.body.display_order,
      isFeatured: req.body.is_featured
    });
    res.status(201).json(ok({ livestream }));
  },

  updateLivestream: async (req: Request, res: Response) => {
    const livestream = await communityService.updateLivestream(requireUser(req), requiredParam(req.params.livestreamId, "livestreamId"), {
      provider: req.body.provider,
      visibility: req.body.visibility,
      streamRole: req.body.stream_role,
      playbackStatus: req.body.playback_status,
      title: req.body.title,
      streamUrl: req.body.stream_url,
      displayOrder: req.body.display_order,
      isFeatured: req.body.is_featured
    });
    res.json(ok({ livestream }));
  },

  archiveLivestream: async (req: Request, res: Response) => {
    const livestream = await communityService.archiveLivestream(requireUser(req), requiredParam(req.params.livestreamId, "livestreamId"));
    res.json(ok({ livestream }));
  },

  announcements: async (req: Request, res: Response) => {
    sendCachedOk(req, res, await communityService.announcements({
      scope: req.query.scope as "platform" | "tournament" | undefined,
      tournamentId: req.query.tournament_id as string | undefined,
      category: req.query.category as
        | "announcement"
        | "tournament_update"
        | "winner_post"
        | "maintenance"
        | "incident"
        | "sponsor_note"
        | undefined,
      priority: req.query.priority as "low" | "normal" | "high" | "critical" | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined
    }), "public-short");
  },

  manageAnnouncements: async (req: Request, res: Response) => {
    res.json(ok(await communityService.manageAnnouncements(requireUser(req), {
      scope: req.query.scope as "platform" | "tournament" | undefined,
      tournamentId: req.query.tournament_id as string | undefined,
      category: req.query.category as
        | "announcement"
        | "tournament_update"
        | "winner_post"
        | "maintenance"
        | "incident"
        | "sponsor_note"
        | undefined,
      priority: req.query.priority as "low" | "normal" | "high" | "critical" | undefined,
      status: req.query.status as "draft" | "published" | "archived" | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined
    })));
  },

  announcementDetail: async (req: Request, res: Response) => {
    sendCachedOk(req, res, { announcement: await communityService.announcementDetail(requiredParam(req.params.announcementId, "announcementId")) }, "public-medium");
  },

  createAnnouncement: async (req: Request, res: Response) => {
    const announcement = await communityService.createAnnouncement({
      actor: requireUser(req),
      scope: req.body.scope,
      tournamentId: req.body.tournament_id,
      gameId: req.body.game_id,
      category: req.body.category,
      priority: req.body.priority,
      title: req.body.title,
      summary: req.body.summary,
      body: req.body.body,
      ctaLabel: req.body.cta_label,
      ctaUrl: req.body.cta_url,
      publishNow: req.body.publish_now
    });
    res.status(201).json(ok({ announcement }));
  },

  updateAnnouncement: async (req: Request, res: Response) => {
    const announcement = await communityService.updateAnnouncement(requireUser(req), requiredParam(req.params.announcementId, "announcementId"), {
      gameId: req.body.game_id,
      category: req.body.category,
      priority: req.body.priority,
      title: req.body.title,
      summary: req.body.summary,
      body: req.body.body,
      ctaLabel: req.body.cta_label,
      ctaUrl: req.body.cta_url
    });
    res.json(ok({ announcement }));
  },

  publishAnnouncement: async (req: Request, res: Response) => {
    const announcement = await communityService.publishAnnouncement(requireUser(req), requiredParam(req.params.announcementId, "announcementId"));
    res.json(ok({ announcement }));
  },

  archiveAnnouncement: async (req: Request, res: Response) => {
    const announcement = await communityService.archiveAnnouncement(requireUser(req), requiredParam(req.params.announcementId, "announcementId"));
    res.json(ok({ announcement }));
  },

  notifications: async (req: Request, res: Response) => {
    const notifications = await communityService.listNotifications(
      requireUser(req),
      req.query.status as NotificationStatus | undefined
    );
    res.json(ok({ notifications }));
  },

  notificationBootstrap: async (req: Request, res: Response) => {
    const actor = requireUser(req);
    const [notifications, invites, dmRequests, preferences] = await Promise.all([
      communityService.listNotifications(actor, "unread"),
      communityService.listInvites(actor, "pending"),
      communityMessagingService.listDmRequests(actor),
      communityService.getPreferences(actor)
    ]);
    res.json(ok({
      notifications,
      invites,
      requests: dmRequests.requests,
      preferences
    }));
  },

  markNotificationRead: async (req: Request, res: Response) => {
    const notification = await communityService.markNotificationRead(requireUser(req), requiredParam(req.params.id, "id"));
    res.json(ok({ notification }));
  },

  markAllNotificationsRead: async (req: Request, res: Response) => {
    res.json(ok(await communityService.markAllNotificationsRead(requireUser(req))));
  },

  preferences: async (req: Request, res: Response) => {
    const preferences = await communityService.getPreferences(requireUser(req));
    res.json(ok({ preferences }));
  },

  updatePreferences: async (req: Request, res: Response) => {
    const preferences = await communityService.updatePreferences(requireUser(req), {
      inAppEnabled: req.body.in_app_enabled,
      inAppSoundEnabled: req.body.in_app_sound_enabled,
      emailEnabled: req.body.email_enabled,
      smsEnabled: req.body.sms_enabled,
      roomInvitesEnabled: req.body.room_invites_enabled,
      matchUpdatesEnabled: req.body.match_updates_enabled,
      marketingEnabled: req.body.marketing_enabled
    });
    res.json(ok({ preferences }));
  },

  createInvite: async (req: Request, res: Response) => {
    const invite = await communityService.createInvite({
      actor: requireUser(req),
      matchRoomId: req.body.match_room_id,
      matchRoomCode: req.body.match_room_code,
      inviteeUserId: req.body.invitee_user_id,
      inviteeUsername: req.body.invitee_username,
      message: req.body.message
    });
    res.status(201).json(ok({ invite }));
  },

  invites: async (req: Request, res: Response) => {
    const invites = await communityService.listInvites(
      requireUser(req),
      req.query.status as RoomInviteStatus | undefined
    );
    res.json(ok({ invites }));
  },

  respondInvite: async (req: Request, res: Response) => {
    const invite = await communityService.respondInvite({
      actor: requireUser(req),
      inviteId: requiredParam(req.params.id, "id"),
      response: req.body.response
    });
    res.json(ok({ invite }));
  },

  feed: async (_req: Request, res: Response) => {
    const feed = await communityService.feed();
    res.json(ok({ feed }));
  },

  myReferrals: async (req: Request, res: Response) => {
    res.json(ok(await communityService.myReferrals(requireUser(req))));
  },

  leaderboard: async (req: Request, res: Response) => {
    res.json(ok(await communityService.leaderboard({
      gameSlug: req.query.game_slug as string | undefined,
      city: req.query.city as string | undefined,
      campus: req.query.campus as string | undefined,
      region: req.query.region as string | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined
    })));
  },

  leaderboardPlayer: async (req: Request, res: Response) => {
    const userId = requiredParam(req.params.userId, "userId");
    const ranking = await communityService.leaderboardPlayer(userId, {
      gameSlug: req.query.game_slug as string | undefined,
      city: req.query.city as string | undefined,
      campus: req.query.campus as string | undefined,
      region: req.query.region as string | undefined
    });
    if (!ranking.player) throw new AppError("Public leaderboard player was not found.", 404, "PUBLIC_PLAYER_NOT_FOUND");
    res.json(ok(ranking));
  },

  highlights: async (req: Request, res: Response) => {
    sendCachedOk(req, res, await communityService.highlights(req.query.limit ? Number(req.query.limit) : undefined), "public-short");
  },

  clans: async (req: Request, res: Response) => {
    sendCachedOk(req, res, await communityService.clans({
      gameSlug: req.query.game_slug as string | undefined,
      city: req.query.city as string | undefined,
      campus: req.query.campus as string | undefined,
      region: req.query.region as string | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined
    }), "public-medium");
  },

  myClan: async (req: Request, res: Response) => {
    res.json(ok(await communityService.myClan(requireUser(req))));
  },

  upsertClan: async (req: Request, res: Response) => {
    const clan = await communityService.upsertClan({
      actor: requireUser(req),
      name: req.body.name,
      tag: req.body.tag,
      description: req.body.description,
      region: req.body.region,
      city: req.body.city,
      campus: req.body.campus,
      avatarUrl: req.body.avatar_url,
      bannerUrl: req.body.banner_url,
      visibility: req.body.visibility,
      gameFocus: req.body.game_focus
    });
    res.json(ok({ clan }));
  },

  clanDetail: async (req: Request, res: Response) => {
    sendCachedOk(req, res, await communityService.clanDetail(requiredParam(req.params.clanIdOrSlug, "clanIdOrSlug")), "public-medium");
  },

  organizerSpace: async (req: Request, res: Response) => {
    sendCachedOk(
      req,
      res,
      await communityService.organizerSpace(requiredParam(req.params.organizerIdOrSlug, "organizerIdOrSlug")),
      "public-medium"
    );
  },

  tournamentWinnerPage: async (req: Request, res: Response) => {
    const winnerPage = await communityService.tournamentWinnerPage(requiredParam(req.params.tournamentId, "tournamentId"));
    sendCachedOk(req, res, winnerPage, "public-medium");
  },

  matchWinnerPage: async (req: Request, res: Response) => {
    const winnerPage = await communityService.matchWinnerPage(requiredParam(req.params.matchRoomId, "matchRoomId"));
    sendCachedOk(req, res, winnerPage, "public-medium");
  },

  createFeedItem: async (req: Request, res: Response) => {
    const item = await communityService.createFeedItem(requireUser(req), {
      title: req.body.title,
      body: req.body.body,
      eventType: req.body.event_type,
      matchRoomId: req.body.match_room_id
    });
    res.status(201).json(ok({ item }));
  }
};


