import express, { Router } from "express";
import { communityController } from "../controllers/communityController.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { chatMessageMutationLimiter } from "../middleware/rateLimiter.js";
import { requireRole } from "../middleware/requireRole.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { chatPerformanceMetricsService } from "../services/chatPerformanceMetricsService.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  announcementParamsSchema,
  announcementQuerySchema,
  chatChannelParamsSchema,
  chatMessageParamsSchema,
  chatAttachmentParamsSchema,
  chatMediaQuerySchema,
  chatMessageQuerySchema,
  chatMessageDetailQuerySchema,
  chatThreadQuerySchema,
  chatMessageSearchQuerySchema,
  chatTypingSchema,
  clanParamsSchema,
  clanQuerySchema,
  createChatChannelSchema,
  createAnnouncementSchema,
  createDmRequestSchema,
  createLivestreamSchema,
  createFeedItemSchema,
  createRoomInviteSchema,
  highlightsQuerySchema,
  inviteParamsSchema,
  inviteQuerySchema,
  leaderboardPlayerParamsSchema,
  leaderboardQuerySchema,
  livestreamParamsSchema,
  livestreamQuerySchema,
  markChatReadSchema,
  matchWinnerParamsSchema,
  dmRequestParamsSchema,
  editChatMessageSchema,
  notificationParamsSchema,
  notificationQuerySchema,
  realtimeStreamQuerySchema,
  pinChatMessageSchema,
  reactChatMessageSchema,
  moderateChatMessageSchema,
  muteChatMemberSchema,
  respondInviteSchema,
  respondDmRequestSchema,
  reportChatUserSchema,
  reportChatMessageSchema,
  reportChatAttachmentSchema,
  reserveChatAttachmentSchema,
  completeChatAttachmentSchema,
  sendChatMessageSchema,
  systemChatMessageSchema,
  chatUserTargetSchema,
  createChatPollSchema,
  forwardChatMessageSchema,
  mentionUserQuerySchema,
  scheduleChatAnnouncementSchema,
  scheduledChatAnnouncementParamsSchema,
  voteChatPollSchema,
  tournamentWinnerParamsSchema,
  updateAnnouncementSchema,
  updateLivestreamSchema,
  upsertClanSchema,
  updateNotificationPreferencesSchema,
  updateChatNotificationControlsSchema,
  updateChatChannelControlsSchema,
  chatPushSubscriptionSchema,
  mobilePushDeviceDisableSchema,
  mobilePushDeviceSchema,
  organizerParamsSchema,
  blockedChatUserParamsSchema
} from "../validators/communityValidator.js";

export const communityRouter = Router();

communityRouter.get(
  "/chat/performance-metrics",
  requireAuth,
  requireRole("support"),
  asyncHandler(communityController.chatPerformanceMetrics)
);
communityRouter.use(chatPerformanceMetricsService.observeHttpRequest);
communityRouter.get(
  "/realtime/stream",
  requireAuth,
  validateRequest({ query: realtimeStreamQuerySchema }),
  asyncHandler(communityController.realtimeStream)
);
communityRouter.get("/chat/bootstrap", requireAuth, asyncHandler(communityController.chatBootstrap));
communityRouter.get("/channels", requireAuth, asyncHandler(communityController.chatChannels));
communityRouter.get("/push-subscriptions", requireAuth, asyncHandler(communityController.chatPushSubscriptions));
communityRouter.post(
  "/push-subscriptions",
  requireAuth,
  validateRequest({ body: chatPushSubscriptionSchema }),
  asyncHandler(communityController.registerChatPushSubscription)
);
communityRouter.post(
  "/mobile-push/devices",
  requireAuth,
  validateRequest({ body: mobilePushDeviceSchema }),
  asyncHandler(communityController.registerMobilePushDevice)
);
communityRouter.delete(
  "/mobile-push/devices",
  requireAuth,
  validateRequest({ body: mobilePushDeviceDisableSchema }),
  asyncHandler(communityController.unregisterMobilePushDevice)
);
communityRouter.get("/users/blocked", requireAuth, asyncHandler(communityController.blockedChatUsers));
communityRouter.delete(
  "/users/blocked/:blockedUserId",
  requireAuth,
  validateRequest({ params: blockedChatUserParamsSchema }),
  asyncHandler(communityController.unblockChatUser)
);
communityRouter.get("/bookmarks", requireAuth, asyncHandler(communityController.chatBookmarks));
communityRouter.get("/chat-media/content", asyncHandler(communityController.chatMediaContent));
communityRouter.get(
  "/users/mentions",
  requireAuth,
  validateRequest({ query: mentionUserQuerySchema }),
  asyncHandler(communityController.chatMentionUsers)
);
communityRouter.post(
  "/channels",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ body: createChatChannelSchema }),
  asyncHandler(communityController.createChatChannel)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/media",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema, query: chatMediaQuerySchema }),
  asyncHandler(communityController.chatMedia)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/attachments",
  requireAuth,
  chatMessageMutationLimiter,
  validateRequest({ params: chatChannelParamsSchema, body: reserveChatAttachmentSchema }),
  asyncHandler(communityController.reserveChatAttachment)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/attachments/:attachmentId/complete",
  requireAuth,
  validateRequest({ params: chatAttachmentParamsSchema, body: completeChatAttachmentSchema }),
  asyncHandler(communityController.completeChatAttachment)
);
communityRouter.put(
  "/channels/:channelIdOrSlug/attachments/:attachmentId/content",
  requireAuth,
  express.raw({ type: "application/octet-stream", limit: "12mb" }),
  validateRequest({ params: chatAttachmentParamsSchema }),
  asyncHandler(communityController.uploadChatAttachmentContent)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/attachments/:attachmentId/cancel",
  requireAuth,
  validateRequest({ params: chatAttachmentParamsSchema }),
  asyncHandler(communityController.cancelChatAttachment)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/attachments/:attachmentId/access",
  requireAuth,
  validateRequest({ params: chatAttachmentParamsSchema }),
  asyncHandler(communityController.chatAttachmentAccess)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/attachments/:attachmentId/report",
  requireAuth,
  validateRequest({ params: chatAttachmentParamsSchema, body: reportChatAttachmentSchema }),
  asyncHandler(communityController.reportChatAttachment)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/attachments/:attachmentId/hide",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: chatAttachmentParamsSchema, body: moderateChatMessageSchema }),
  asyncHandler(communityController.hideChatAttachment)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/attachments/:attachmentId/delete",
  requireAuth,
  validateRequest({ params: chatAttachmentParamsSchema, body: moderateChatMessageSchema }),
  asyncHandler(communityController.deleteChatAttachment)
);
communityRouter.get(
  "/chat-moderation",
  requireAuth,
  requireRole("support"),
  asyncHandler(communityController.chatModerationQueue)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/messages/:messageId/edits",
  requireAuth,
  requireRole("support"),
  validateRequest({ params: chatMessageParamsSchema }),
  asyncHandler(communityController.chatMessageEditHistory)
);
communityRouter.get(
  "/dm-abuse",
  requireAuth,
  requireRole("support"),
  asyncHandler(communityController.dmAbuse)
);
communityRouter.get("/dm-requests", requireAuth, asyncHandler(communityController.dmRequests));
communityRouter.post(
  "/dm-requests",
  requireAuth,
  validateRequest({ body: createDmRequestSchema }),
  asyncHandler(communityController.createDmRequest)
);
communityRouter.post(
  "/dm-requests/:requestId/respond",
  requireAuth,
  validateRequest({ params: dmRequestParamsSchema, body: respondDmRequestSchema }),
  asyncHandler(communityController.respondDmRequest)
);
communityRouter.post(
  "/users/block",
  requireAuth,
  validateRequest({ body: chatUserTargetSchema }),
  asyncHandler(communityController.blockChatUser)
);
communityRouter.post(
  "/users/report",
  requireAuth,
  validateRequest({ body: reportChatUserSchema }),
  asyncHandler(communityController.reportChatUser)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/messages/search",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema, query: chatMessageSearchQuerySchema }),
  asyncHandler(communityController.searchChatMessages)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/messages/:messageId",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema, query: chatMessageDetailQuerySchema }),
  asyncHandler(communityController.chatMessageDetail)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/messages/:messageId/context",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema }),
  asyncHandler(communityController.chatMessageContext)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/messages/:messageId/thread",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema, query: chatThreadQuerySchema }),
  asyncHandler(communityController.chatThread)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/messages/:messageId/reactions",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema }),
  asyncHandler(communityController.chatReactionDetails)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/forward",
  requireAuth,
  chatMessageMutationLimiter,
  validateRequest({ params: chatMessageParamsSchema, body: forwardChatMessageSchema }),
  asyncHandler(communityController.forwardChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/bookmark",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema }),
  asyncHandler(communityController.toggleChatBookmark)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/messages",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema, query: chatMessageQuerySchema }),
  asyncHandler(communityController.chatMessages)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/presence",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema }),
  asyncHandler(communityController.chatPresence)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/controls",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema }),
  asyncHandler(communityController.chatChannelControls)
);
communityRouter.patch(
  "/channels/:channelIdOrSlug/controls/notifications",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema, body: updateChatNotificationControlsSchema }),
  asyncHandler(communityController.updateChatNotificationControls)
);
communityRouter.patch(
  "/channels/:channelIdOrSlug/controls/moderation",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: chatChannelParamsSchema, body: updateChatChannelControlsSchema }),
  asyncHandler(communityController.updateChatChannelControls)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/heartbeat",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema }),
  asyncHandler(communityController.chatHeartbeat)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/typing",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema, body: chatTypingSchema }),
  asyncHandler(communityController.chatTyping)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/read",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema, body: markChatReadSchema }),
  asyncHandler(communityController.markChatRead)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages",
  requireAuth,
  chatMessageMutationLimiter,
  validateRequest({ params: chatChannelParamsSchema, body: sendChatMessageSchema }),
  asyncHandler(communityController.sendChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/polls",
  requireAuth,
  chatMessageMutationLimiter,
  validateRequest({ params: chatChannelParamsSchema, body: createChatPollSchema }),
  asyncHandler(communityController.createChatPoll)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/poll-votes",
  requireAuth,
  chatMessageMutationLimiter,
  validateRequest({ params: chatMessageParamsSchema, body: voteChatPollSchema }),
  asyncHandler(communityController.voteChatPoll)
);
communityRouter.get(
  "/channels/:channelIdOrSlug/scheduled-announcements",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema }),
  asyncHandler(communityController.scheduledChatAnnouncements)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/scheduled-announcements",
  requireAuth,
  validateRequest({ params: chatChannelParamsSchema, body: scheduleChatAnnouncementSchema }),
  asyncHandler(communityController.scheduleChatAnnouncement)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/scheduled-announcements/:announcementId/cancel",
  requireAuth,
  validateRequest({ params: scheduledChatAnnouncementParamsSchema }),
  asyncHandler(communityController.cancelScheduledChatAnnouncement)
);
communityRouter.patch(
  "/channels/:channelIdOrSlug/messages/:messageId",
  requireAuth,
  chatMessageMutationLimiter,
  validateRequest({ params: chatMessageParamsSchema, body: editChatMessageSchema }),
  asyncHandler(communityController.editChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/system-messages",
  requireAuth,
  requireRole("support"),
  validateRequest({ params: chatChannelParamsSchema, body: systemChatMessageSchema }),
  asyncHandler(communityController.createSystemChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/reactions",
  requireAuth,
  chatMessageMutationLimiter,
  validateRequest({ params: chatMessageParamsSchema, body: reactChatMessageSchema }),
  asyncHandler(communityController.reactChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/pin",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema, body: pinChatMessageSchema }),
  asyncHandler(communityController.pinChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/unpin",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema }),
  asyncHandler(communityController.unpinChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/report",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema, body: reportChatMessageSchema }),
  asyncHandler(communityController.reportChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/hide",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: chatMessageParamsSchema, body: moderateChatMessageSchema }),
  asyncHandler(communityController.hideChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/messages/:messageId/delete",
  requireAuth,
  validateRequest({ params: chatMessageParamsSchema, body: moderateChatMessageSchema }),
  asyncHandler(communityController.deleteChatMessage)
);
communityRouter.post(
  "/channels/:channelIdOrSlug/members/mute",
  requireAuth,
  requireRole("moderator"),
  validateRequest({ params: chatChannelParamsSchema, body: muteChatMemberSchema }),
  asyncHandler(communityController.muteChatMember)
);
communityRouter.get("/feed", requireAuth, asyncHandler(communityController.feed));
communityRouter.get("/referrals/me", requireAuth, asyncHandler(communityController.myReferrals));
communityRouter.get("/social-proof", asyncHandler(communityController.socialProof));
communityRouter.get(
  "/announcements",
  validateRequest({ query: announcementQuerySchema.omit({ status: true }) }),
  asyncHandler(communityController.announcements)
);
communityRouter.get(
  "/announcements/manage",
  requireAuth,
  validateRequest({ query: announcementQuerySchema }),
  asyncHandler(communityController.manageAnnouncements)
);
communityRouter.get(
  "/announcements/:announcementId",
  validateRequest({ params: announcementParamsSchema }),
  asyncHandler(communityController.announcementDetail)
);
communityRouter.get(
  "/livestreams",
  validateRequest({ query: livestreamQuerySchema }),
  asyncHandler(communityController.livestreams)
);
communityRouter.get(
  "/livestreams/view",
  requireAuth,
  validateRequest({ query: livestreamQuerySchema }),
  asyncHandler(communityController.accessibleLivestreams)
);
communityRouter.get(
  "/livestreams/manage",
  requireAuth,
  validateRequest({ query: livestreamQuerySchema }),
  asyncHandler(communityController.manageLivestreams)
);
communityRouter.post(
  "/livestreams",
  requireAuth,
  validateRequest({ body: createLivestreamSchema }),
  asyncHandler(communityController.createLivestream)
);
communityRouter.patch(
  "/livestreams/:livestreamId",
  requireAuth,
  validateRequest({ params: livestreamParamsSchema, body: updateLivestreamSchema }),
  asyncHandler(communityController.updateLivestream)
);
communityRouter.post(
  "/livestreams/:livestreamId/archive",
  requireAuth,
  validateRequest({ params: livestreamParamsSchema }),
  asyncHandler(communityController.archiveLivestream)
);
communityRouter.post(
  "/announcements",
  requireAuth,
  validateRequest({ body: createAnnouncementSchema }),
  asyncHandler(communityController.createAnnouncement)
);
communityRouter.patch(
  "/announcements/:announcementId",
  requireAuth,
  validateRequest({ params: announcementParamsSchema, body: updateAnnouncementSchema }),
  asyncHandler(communityController.updateAnnouncement)
);
communityRouter.post(
  "/announcements/:announcementId/publish",
  requireAuth,
  validateRequest({ params: announcementParamsSchema }),
  asyncHandler(communityController.publishAnnouncement)
);
communityRouter.post(
  "/announcements/:announcementId/archive",
  requireAuth,
  validateRequest({ params: announcementParamsSchema }),
  asyncHandler(communityController.archiveAnnouncement)
);
communityRouter.get(
  "/leaderboard",
  validateRequest({ query: leaderboardQuerySchema }),
  asyncHandler(communityController.leaderboard)
);
communityRouter.get(
  "/highlights",
  validateRequest({ query: highlightsQuerySchema }),
  asyncHandler(communityController.highlights)
);
communityRouter.get(
  "/clans",
  validateRequest({ query: clanQuerySchema }),
  asyncHandler(communityController.clans)
);
communityRouter.get(
  "/organizers/:organizerIdOrSlug",
  validateRequest({ params: organizerParamsSchema }),
  asyncHandler(communityController.organizerSpace)
);
communityRouter.get("/clans/mine", requireAuth, asyncHandler(communityController.myClan));
communityRouter.put(
  "/clans/mine",
  requireAuth,
  validateRequest({ body: upsertClanSchema }),
  asyncHandler(communityController.upsertClan)
);
communityRouter.get(
  "/clans/:clanIdOrSlug",
  validateRequest({ params: clanParamsSchema }),
  asyncHandler(communityController.clanDetail)
);
communityRouter.get(
  "/winners/tournaments/:tournamentId",
  validateRequest({ params: tournamentWinnerParamsSchema }),
  asyncHandler(communityController.tournamentWinnerPage)
);
communityRouter.get(
  "/winners/matches/:matchRoomId",
  validateRequest({ params: matchWinnerParamsSchema }),
  asyncHandler(communityController.matchWinnerPage)
);
communityRouter.get(
  "/leaderboard/players/:userId",
  validateRequest({ params: leaderboardPlayerParamsSchema, query: leaderboardQuerySchema.omit({ limit: true }) }),
  asyncHandler(communityController.leaderboardPlayer)
);

communityRouter.get(
  "/notifications/bootstrap",
  requireAuth,
  asyncHandler(communityController.notificationBootstrap)
);

communityRouter.get(
  "/notifications",
  requireAuth,
  validateRequest({ query: notificationQuerySchema }),
  asyncHandler(communityController.notifications)
);

communityRouter.post(
  "/notifications/read-all",
  requireAuth,
  asyncHandler(communityController.markAllNotificationsRead)
);

communityRouter.post(
  "/notifications/:id/read",
  requireAuth,
  validateRequest({ params: notificationParamsSchema }),
  asyncHandler(communityController.markNotificationRead)
);

communityRouter.get("/notification-preferences", requireAuth, asyncHandler(communityController.preferences));

communityRouter.put(
  "/notification-preferences",
  requireAuth,
  validateRequest({ body: updateNotificationPreferencesSchema }),
  asyncHandler(communityController.updatePreferences)
);

communityRouter.get(
  "/invites",
  requireAuth,
  validateRequest({ query: inviteQuerySchema }),
  asyncHandler(communityController.invites)
);

communityRouter.post(
  "/invites",
  requireAuth,
  validateRequest({ body: createRoomInviteSchema }),
  asyncHandler(communityController.createInvite)
);

communityRouter.post(
  "/invites/:id/respond",
  requireAuth,
  validateRequest({ params: inviteParamsSchema, body: respondInviteSchema }),
  asyncHandler(communityController.respondInvite)
);

communityRouter.post(
  "/feed",
  requireAuth,
  requireRole("support"),
  validateRequest({ body: createFeedItemSchema }),
  asyncHandler(communityController.createFeedItem)
);




