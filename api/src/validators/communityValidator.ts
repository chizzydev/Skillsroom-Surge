import { z } from "zod";

const chatMessageMaxLength = 5000;

export const notificationQuerySchema = z.object({
  status: z.enum(["unread", "read", "archived"]).optional()
});

export const realtimeStreamQuerySchema = z.object({
  cursor: z
    .string()
    .trim()
    .regex(/^\d+$/, "Cursor must be a numeric event id.")
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

export const chatChannelParamsSchema = z.object({
  channelIdOrSlug: z.string().trim().min(2).max(80).regex(/^[A-Za-z0-9_-]+$/)
});

export const chatMessageQuerySchema = z.object({
  before: z.string().datetime({ offset: true }).optional(),
  after: z.string().datetime({ offset: true }).optional(),
  cursor: z.string().trim().min(8).max(240).regex(/^[A-Za-z0-9_-]+$/).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  view: z.enum(["full", "list"]).optional()
});

export const chatMessageDetailQuerySchema = z.object({
  include: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((value) => value
      ? value.split(",").map((item) => item.trim()).filter(Boolean)
      : ["all"])
    .pipe(z.array(z.enum(["attachments", "poll", "thread", "all"])).min(1).max(4))
});

export const chatThreadQuerySchema = z.object({
  cursor: z.string().trim().min(8).max(240).regex(/^[A-Za-z0-9_-]+$/).optional(),
  limit: z.coerce.number().int().min(1).max(80).optional()
});

export const chatMessageSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(120).optional(),
  user: z.string().trim().min(1).max(160).optional(),
  date_from: z.string().date().optional(),
  date_to: z.string().date().optional(),
  mentions: z.enum(["any", "me"]).optional(),
  links: z.coerce.boolean().optional(),
  pinned: z.coerce.boolean().optional(),
  cursor: z.string().trim().min(8).max(240).regex(/^[A-Za-z0-9_-]+$/).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional()
}).refine((value) => Boolean(
  value.q || value.user || value.date_from || value.date_to || value.mentions || value.links || value.pinned
), { message: "Choose at least one search filter." });

export const sendChatMessageSchema = z.object({
  body: z.string().trim().max(chatMessageMaxLength).default(""),
  client_message_id: z.string().trim().min(8).max(80).regex(/^[A-Za-z0-9:_-]+$/).optional(),
  reply_to_message_id: z.string().uuid().optional(),
  attachment_ids: z.array(z.string().uuid()).max(4).default([])
}).refine((value) => Boolean(value.body || value.attachment_ids.length), { message: "Message text or an attachment is required." });

export const editChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(chatMessageMaxLength)
});

export const createChatChannelSchema = z.object({
  channel_type: z.enum(["game", "tournament", "match_room", "group"]),
  title: z.string().trim().min(2).max(120).optional(),
  slug: z.string().trim().min(2).max(80).regex(/^[A-Za-z0-9_-]+$/).optional(),
  description: z.string().trim().min(2).max(500).optional(),
  visibility: z.enum(["public", "members", "private"]).optional(),
  game_id: z.string().uuid().optional(),
  game_slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
  tournament_id: z.string().uuid().optional(),
  match_room_id: z.string().uuid().optional()
}).superRefine((value, ctx) => {
  if (value.channel_type === "game" && !value.game_id && !value.game_slug) {
    ctx.addIssue({ code: "custom", path: ["game_slug"], message: "Game channels require a game." });
  }
  if (value.channel_type === "tournament" && !value.tournament_id) {
    ctx.addIssue({ code: "custom", path: ["tournament_id"], message: "Tournament channels require a tournament." });
  }
  if (value.channel_type === "match_room" && !value.match_room_id) {
    ctx.addIssue({ code: "custom", path: ["match_room_id"], message: "Room channels require a match room." });
  }
  if (value.channel_type === "group" && !value.title) {
    ctx.addIssue({ code: "custom", path: ["title"], message: "Community channels require a title." });
  }
});

export const chatMessageParamsSchema = chatChannelParamsSchema.extend({
  messageId: z.string().uuid()
});

export const scheduledChatAnnouncementParamsSchema = chatChannelParamsSchema.extend({
  announcementId: z.string().uuid()
});

export const chatAttachmentParamsSchema = chatChannelParamsSchema.extend({
  attachmentId: z.string().uuid()
});

export const reserveChatAttachmentSchema = z.object({
  original_name: z.string().trim().min(1).max(180).optional()
});

const imageAttachmentMimes = ["image/jpeg", "image/png", "image/webp"] as const;
const documentAttachmentMimes = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.oasis.opendocument.text",
  "text/plain"
] as const;

export const completeChatAttachmentSchema = z.object({
  attachment_type: z.enum(["image", "document"]).default("image"),
  storage_key: z.string().trim().regex(/^chat-(?:image|media)-v1_[0-9a-f-]{36}\.(jpg|png|webp|pdf|doc|docx|odt|txt)$/),
  mime_type: z.enum([...imageAttachmentMimes, ...documentAttachmentMimes]),
  byte_size: z.number().int().min(1).max(12 * 1024 * 1024),
  width: z.number().int().min(1).max(12000).optional(),
  height: z.number().int().min(1).max(12000).optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/)
}).superRefine((value, ctx) => {
  const isImage = imageAttachmentMimes.includes(value.mime_type as (typeof imageAttachmentMimes)[number]);
  if (value.attachment_type === "image" && !isImage) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["mime_type"], message: "Image attachments must be JPG, PNG, or WEBP." });
  }
  if (value.attachment_type === "document" && isImage) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["mime_type"], message: "Document attachments must use an approved document type." });
  }
  if (value.attachment_type === "image" && value.byte_size > 8 * 1024 * 1024) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["byte_size"], message: "Images must be 8MB or smaller." });
  }
  if (value.attachment_type === "document" && (value.width || value.height)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["width"], message: "Document attachments cannot include image dimensions." });
  }
});

export const chatMediaQuerySchema = z.object({
  before: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(60).optional()
});

export const reportChatAttachmentSchema = z.object({
  reason: z.string().trim().min(3).max(500)
});

export const reportChatMessageSchema = z.object({
  reason: z.string().trim().min(3).max(500)
});

export const moderateChatMessageSchema = z.object({
  reason: z.string().trim().min(3).max(500).optional()
});

export const reactChatMessageSchema = z.object({
  reaction: z.enum(["like", "gg", "fire", "clap", "trophy", "heart", "laugh", "wow", "sad", "angry", "hundred", "game"])
});

export const forwardChatMessageSchema = z.object({
  destination_channel: z.string().trim().min(2).max(80).regex(/^[A-Za-z0-9_-]+$/)
});

export const mentionUserQuerySchema = z.object({
  q: z.string().trim().min(1).max(40)
});

export const createChatPollSchema = z.object({
  question: z.string().trim().min(3).max(240),
  options: z.array(z.string().trim().min(1).max(120)).min(2).max(10),
  allow_multiple: z.coerce.boolean().default(false),
  closes_at: z.string().datetime({ offset: true }).optional()
}).superRefine((value, ctx) => {
  if (new Set(value.options.map((option) => option.toLowerCase())).size !== value.options.length) {
    ctx.addIssue({ code: "custom", path: ["options"], message: "Poll options must be unique." });
  }
  if (value.closes_at && Date.parse(value.closes_at) <= Date.now() + 60_000) {
    ctx.addIssue({ code: "custom", path: ["closes_at"], message: "Poll closing time must be at least one minute ahead." });
  }
});

export const voteChatPollSchema = z.object({
  option_ids: z.array(z.string().uuid()).min(1).max(10)
});

export const scheduleChatAnnouncementSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  scheduled_for: z.string().datetime({ offset: true })
}).refine((value) => Date.parse(value.scheduled_for) > Date.now() + 60_000, {
  message: "Scheduled time must be at least one minute ahead.",
  path: ["scheduled_for"]
});

export const pinChatMessageSchema = z.object({
  duration_hours: z.union([z.literal(24), z.literal(168), z.literal(720)])
});

export const systemChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(chatMessageMaxLength),
  system_type: z.enum(["tournament_win", "room_completed", "announcement"]),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export const muteChatMemberSchema = z.object({
  user_id: z.string().trim().min(2).max(160),
  duration_minutes: z.coerce.number().int().min(5).max(10080).default(60),
  reason: z.string().trim().min(3).max(500)
});

export const updateChatNotificationControlsSchema = z.object({
  notification_level: z.enum(["all", "mentions", "none"]),
  dm_notification_level: z.enum(["all", "mentions", "none"]).optional(),
  push_enabled: z.coerce.boolean().optional(),
  browser_push_enabled: z.coerce.boolean().optional(),
  mobile_push_enabled: z.coerce.boolean().optional()
});

export const updateChatChannelControlsSchema = z.object({
  slow_mode_seconds: z.coerce.number().int().min(0).max(21600).default(0),
  lockdown_minutes: z.coerce.number().int().min(5).max(10080).optional(),
  lockdown_reason: z.string().trim().min(3).max(500).optional(),
  unlock: z.coerce.boolean().optional()
}).refine((value) => value.unlock || !value.lockdown_minutes || Boolean(value.lockdown_reason), {
  message: "A lockdown reason is required.",
  path: ["lockdown_reason"]
});

export const chatPushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.record(z.string(), z.string()).default({}),
  enabled: z.coerce.boolean().default(true)
});

export const mobilePushDeviceSchema = z.object({
  push_token: z
    .string()
    .trim()
    .min(20)
    .max(512)
    .regex(/^(Expo|Exponent)PushToken\[[^\]]+\]$/, "Use a valid Expo push token."),
  platform: z.enum(["android", "ios"]),
  device_id: z.string().trim().min(2).max(160).optional(),
  installation_id: z.string().trim().min(2).max(160).optional(),
  app_version: z.string().trim().min(1).max(80).optional(),
  enabled: z.coerce.boolean().default(true)
});

export const mobilePushDeviceDisableSchema = z.object({
  push_token: z
    .string()
    .trim()
    .min(20)
    .max(512)
    .regex(/^(Expo|Exponent)PushToken\[[^\]]+\]$/, "Use a valid Expo push token.")
});

export const blockedChatUserParamsSchema = z.object({
  blockedUserId: z.string().trim().min(2).max(160)
});

export const chatTypingSchema = z.object({
  is_typing: z.coerce.boolean().default(true)
});

export const markChatReadSchema = z.object({
  message_id: z.string().uuid().optional()
});

export const createDmRequestSchema = z.object({
  recipient_user_id: z.string().trim().min(2).max(160).optional(),
  recipient_username: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_]+$/).optional(),
  intro_message: z.string().trim().min(1).max(500).optional()
}).refine((value) => value.recipient_user_id || value.recipient_username, {
  message: "Recipient user id or username is required.",
  path: ["recipient_username"]
});

export const dmRequestParamsSchema = z.object({
  requestId: z.string().uuid()
});

export const respondDmRequestSchema = z.object({
  response: z.enum(["accepted", "declined"])
});

export const chatUserTargetSchema = z.object({
  user_id: z.string().trim().min(2).max(160).optional(),
  username: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_]+$/).optional(),
  reason: z.string().trim().min(3).max(500).optional()
}).refine((value) => value.user_id || value.username, {
  message: "User id or username is required.",
  path: ["username"]
});

export const reportChatUserSchema = z.object({
  user_id: z.string().trim().min(2).max(160).optional(),
  username: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_]+$/).optional(),
  reason: z.string().trim().min(3).max(500)
}).refine((value) => value.user_id || value.username, {
  message: "User id or username is required.",
  path: ["username"]
});

export const notificationParamsSchema = z.object({
  id: z.string().uuid()
});

export const updateNotificationPreferencesSchema = z.object({
  in_app_enabled: z.coerce.boolean().default(true),
  in_app_sound_enabled: z.coerce.boolean().default(true),
  email_enabled: z.coerce.boolean().default(false),
  sms_enabled: z.coerce.boolean().default(false),
  room_invites_enabled: z.coerce.boolean().default(true),
  match_updates_enabled: z.coerce.boolean().default(true),
  marketing_enabled: z.coerce.boolean().default(false)
});

export const createRoomInviteSchema = z.object({
  match_room_id: z.string().uuid().optional(),
  match_room_code: z.string().trim().min(4).max(16).regex(/^[A-Za-z0-9]+$/, "Room code may only contain letters and numbers.").optional(),
  invitee_user_id: z.string().trim().min(2).max(160).optional(),
  invitee_username: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9_]+$/, "Username may only contain letters, numbers, and underscores.")
    .optional(),
  message: z.string().trim().min(2).max(240).optional()
})
  .refine((value) => value.match_room_id || value.match_room_code, {
    message: "Match room id or room code is required.",
    path: ["match_room_code"]
  })
  .refine((value) => value.invitee_user_id || value.invitee_username, {
    message: "Invitee user id or username is required.",
    path: ["invitee_username"]
  });

export const inviteQuerySchema = z.object({
  status: z.enum(["pending", "accepted", "declined", "expired", "cancelled"]).optional()
});

export const inviteParamsSchema = z.object({
  id: z.string().uuid()
});

export const respondInviteSchema = z.object({
  response: z.enum(["accepted", "declined"])
});

export const leaderboardQuerySchema = z.object({
  game_slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  campus: z.string().trim().min(2).max(120).optional(),
  region: z.string().trim().min(2).max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

export const announcementQuerySchema = z.object({
  scope: z.enum(["platform", "tournament"]).optional(),
  tournament_id: z.string().uuid().optional(),
  category: z.enum(["announcement", "tournament_update", "winner_post", "maintenance", "incident", "sponsor_note"]).optional(),
  priority: z.enum(["low", "normal", "high", "critical"]).optional(),
  status: z.enum(["draft", "published", "archived"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional()
});

function blankToUndefined(value: unknown) {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

const optionalAnnouncementText = (schema: z.ZodString) => z.preprocess(blankToUndefined, schema.optional());
const announcementUrlSchema = z.preprocess(blankToUndefined, z.string().trim().url().max(500).optional());

const announcementPayloadSchema = z.object({
  scope: z.enum(["platform", "tournament"]),
  tournament_id: z.string().uuid().optional(),
  game_id: z.string().uuid().optional(),
  category: z.enum(["announcement", "tournament_update", "winner_post", "maintenance", "incident", "sponsor_note"]).default("announcement"),
  priority: z.enum(["low", "normal", "high", "critical"]).default("normal"),
  title: z.string().trim().min(3).max(140),
  summary: optionalAnnouncementText(z.string().trim().min(8).max(280)),
  body: z.string().trim().min(12).max(4000),
  cta_label: optionalAnnouncementText(z.string().trim().min(2).max(40)),
  cta_url: announcementUrlSchema,
  publish_now: z.coerce.boolean().default(false)
});

export const createAnnouncementSchema = announcementPayloadSchema.superRefine((value, ctx) => {
  if (value.scope === "tournament" && !value.tournament_id) {
    ctx.addIssue({ code: "custom", path: ["tournament_id"], message: "Tournament announcements require a tournament." });
  }
  if (value.scope === "platform" && value.tournament_id) {
    ctx.addIssue({ code: "custom", path: ["tournament_id"], message: "Platform announcements cannot target a tournament." });
  }
});

export const updateAnnouncementSchema = announcementPayloadSchema.omit({
  scope: true,
  tournament_id: true,
  publish_now: true
});

export const announcementParamsSchema = z.object({
  announcementId: z.string().uuid()
});

const livestreamTargetTypeSchema = z.enum(["tournament", "match_room"]);
const livestreamProviderSchema = z.enum(["youtube", "twitch", "facebook", "tiktok", "kick", "generic"]);
const livestreamVisibilitySchema = z.enum(["public", "participants"]);
const livestreamStreamRoleSchema = z.enum(["official", "player_a", "player_b"]);
const livestreamPlaybackStatusSchema = z.enum(["live", "offline", "replay", "unavailable"]);

export const livestreamQuerySchema = z.object({
  target_type: livestreamTargetTypeSchema,
  tournament_id: z.string().uuid().optional(),
  match_room_id: z.string().uuid().optional()
}).superRefine((value, ctx) => {
  if (value.target_type === "tournament" && !value.tournament_id) {
    ctx.addIssue({ code: "custom", path: ["tournament_id"], message: "Tournament livestreams require a tournament." });
  }
  if (value.target_type === "match_room" && !value.match_room_id) {
    ctx.addIssue({ code: "custom", path: ["match_room_id"], message: "Match livestreams require a match room." });
  }
});

const livestreamPayloadSchema = z.object({
  target_type: livestreamTargetTypeSchema,
  tournament_id: z.string().uuid().optional(),
  match_room_id: z.string().uuid().optional(),
  provider: livestreamProviderSchema.optional(),
  visibility: livestreamVisibilitySchema.default("public"),
  stream_role: livestreamStreamRoleSchema.default("official"),
  playback_status: livestreamPlaybackStatusSchema.default("live"),
  title: z.string().trim().min(3).max(140),
  stream_url: z.string().trim().url().max(500),
  display_order: z.coerce.number().int().min(0).max(100).default(0),
  is_featured: z.coerce.boolean().default(false)
});

export const createLivestreamSchema = livestreamPayloadSchema.superRefine((value, ctx) => {
  if (value.target_type === "tournament" && !value.tournament_id) {
    ctx.addIssue({ code: "custom", path: ["tournament_id"], message: "Tournament livestreams require a tournament." });
  }
  if (value.target_type === "match_room" && !value.match_room_id) {
    ctx.addIssue({ code: "custom", path: ["match_room_id"], message: "Match livestreams require a match room." });
  }
});

export const updateLivestreamSchema = livestreamPayloadSchema.omit({
  target_type: true,
  tournament_id: true,
  match_room_id: true
});

export const livestreamParamsSchema = z.object({
  livestreamId: z.string().uuid()
});

export const clanQuerySchema = leaderboardQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(100).optional()
});

export const clanParamsSchema = z.object({
  clanIdOrSlug: z.string().trim().min(2).max(120).regex(/^[A-Za-z0-9-]+$/)
});

export const organizerParamsSchema = z.object({
  organizerIdOrSlug: z.string().trim().min(2).max(120).regex(/^[A-Za-z0-9-]+$/)
});

const clanImageUrlSchema = z.string().trim().url().max(500).optional();

export const upsertClanSchema = z.object({
  name: z.string().trim().min(2).max(80),
  tag: z.string().trim().min(2).max(12).regex(/^[A-Za-z0-9]+$/, "Clan tag may only contain letters and numbers.").optional(),
  description: z.string().trim().min(2).max(500).optional(),
  region: z.string().trim().min(2).max(40).default("NG"),
  city: z.string().trim().min(2).max(80).optional(),
  campus: z.string().trim().min(2).max(120).optional(),
  avatar_url: clanImageUrlSchema,
  banner_url: clanImageUrlSchema,
  visibility: z.enum(["public", "invite_only", "hidden"]).default("public"),
  game_focus: z.array(z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/)).min(1).max(8)
});

export const leaderboardPlayerParamsSchema = z.object({
  userId: z.string().trim().min(1).max(160)
});

export const highlightsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(24).optional()
});

export const tournamentWinnerParamsSchema = z.object({
  tournamentId: z.string().uuid()
});

export const matchWinnerParamsSchema = z.object({
  matchRoomId: z.string().uuid()
});

export const createFeedItemSchema = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(2).max(500),
  event_type: z.string().trim().min(2).max(80),
  match_room_id: z.string().uuid().optional()
});

