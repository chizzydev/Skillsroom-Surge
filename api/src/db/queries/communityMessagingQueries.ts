import { dbPool } from "../../config/db.js";
import type { JsonRecord } from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type ChatChannelType = "lobby" | "game" | "tournament" | "match_room" | "group" | "dm";
export type ChatChannelVisibility = "public" | "members" | "private";
export type ChatChannelStatus = "active" | "archived" | "locked";
export type ChatMembershipStatus = "active" | "muted" | "left" | "removed" | "blocked";
export type ChatNotificationLevel = "all" | "mentions" | "none";
export type ChatMessageStatus = "visible" | "hidden" | "deleted" | "flagged";
export type ChatModerationEventType =
  | "message_hidden"
  | "message_deleted"
  | "message_reported"
  | "member_muted"
  | "member_unmuted"
  | "channel_locked"
  | "channel_unlocked"
  | "attachment_reported"
  | "attachment_hidden"
  | "attachment_deleted";

export type ChatAttachmentStatus = "pending" | "ready" | "attached" | "hidden" | "deleted" | "failed";

export type ChatMessageListSummary = {
  message_id: string;
  attachment_count: number;
  attachment_preview: JsonRecord | null;
  thread_reply_count: number;
  bookmarked_by_me: boolean;
  reactions: ChatMessageReactionSummary[];
  poll_summary: JsonRecord | null;
};

export type ChatLightweightMessage = ChatMessage & Omit<ChatMessageListSummary, "message_id">;

export type ChatMessageSendPressure = {
  duplicate_exists: boolean;
  recent_count: number;
  recent_url_count: number;
};

export type ChatMessageSendPreflight = ChatChannel & {
  membership_id: string | null;
  membership_status: ChatMembershipStatus | null;
  membership_role: ChatMembership["role"] | null;
  membership_muted_until: string | null;
  sender_account_status: "active" | "locked" | "disabled" | null;
  sender_account_created_at: string | null;
  sender_email: string | null;
  sender_display_name: string | null;
  sender_username: string | null;
  sender_profile_display_name: string | null;
  last_user_message_id: string | null;
  last_user_message_created_at: string | null;
  duplicate_exists: boolean;
  recent_count: number;
  recent_url_count: number;
};

export type ChatChannelAccess = ChatChannel & {
  membership_id: string | null;
  membership_muted_until: string | null;
};

export type ChatAttachment = {
  id: string;
  channel_id: string;
  message_id: string | null;
  uploader_user_id: string | null;
  attachment_type: "image" | "document";
  status: ChatAttachmentStatus;
  storage_key: string | null;
  mime_type:
    | "image/jpeg"
    | "image/png"
    | "image/webp"
    | "application/pdf"
    | "application/msword"
    | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    | "application/vnd.oasis.opendocument.text"
    | "text/plain"
    | null;
  byte_size: number | null;
  width: number | null;
  height: number | null;
  sha256: string | null;
  original_name: string | null;
  alt_text: string | null;
  metadata: JsonRecord;
  ready_at: string | null;
  attached_at: string | null;
  hidden_at: string | null;
  hidden_by_user_id: string | null;
  deleted_at: string | null;
  deleted_by_user_id: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
  uploader_username?: string | null;
  uploader_display_name?: string | null;
};

export type ChatChannel = {
  id: string;
  slug: string;
  channel_type: ChatChannelType;
  visibility: ChatChannelVisibility;
  status: ChatChannelStatus;
  title: string;
  description: string | null;
  game_id: string | null;
  tournament_id: string | null;
  match_room_id: string | null;
  created_by_user_id: string | null;
  metadata: JsonRecord;
  last_message_id: string | null;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
  membership_status?: ChatMembershipStatus | null;
  membership_role?: "member" | "moderator" | "admin" | "owner" | null;
  membership_last_read_at?: string | null;
  membership_last_seen_at?: string | null;
  unread_count?: number;
  online_count?: number;
  last_message_body?: string | null;
  last_message_sender_label?: string | null;
  last_message_sender_user_id?: string | null;
  slow_mode_seconds: number;
  lockdown_until: string | null;
  lockdown_reason: string | null;
  locked_by_user_id: string | null;
  membership_notification_level?: ChatNotificationLevel | null;
  membership_dm_notification_level?: ChatNotificationLevel | null;
  membership_push_enabled?: boolean | null;
  membership_browser_push_enabled?: boolean | null;
  membership_mobile_push_enabled?: boolean | null;
  dm_peer_user_id?: string | null;
  dm_peer_username?: string | null;
  dm_peer_display_name?: string | null;
  dm_peer_label?: string | null;
};

export type ChatMembership = {
  id: string;
  channel_id: string;
  user_id: string;
  role: "member" | "moderator" | "admin" | "owner";
  status: ChatMembershipStatus;
  muted_until: string | null;
  last_read_message_id: string | null;
  last_read_at: string | null;
  last_seen_at: string | null;
  notification_level: ChatNotificationLevel;
  dm_notification_level: ChatNotificationLevel;
  push_enabled: boolean;
  browser_push_enabled: boolean;
  mobile_push_enabled: boolean;
  metadata: JsonRecord;
  joined_at: string;
  left_at: string | null;
  updated_at: string;
};

export type ChatMessage = {
  id: string;
  channel_id: string;
  sender_user_id: string | null;
  message_kind: "user" | "system";
  status: ChatMessageStatus;
  body: string;
  body_hash: string;
  client_message_id: string | null;
  reply_to_message_id: string | null;
  thread_root_message_id: string | null;
  forwarded_from_message_id: string | null;
  forwarded_from_channel_id: string | null;
  mentions: JsonRecord[];
  link_preview: JsonRecord;
  metadata: JsonRecord;
  hidden_by_user_id: string | null;
  hidden_at: string | null;
  deleted_by_user_id: string | null;
  deleted_at: string | null;
  edited_at: string | null;
  edit_count: number;
  created_at: string;
  updated_at: string;
  sender_username?: string | null;
  sender_display_name?: string | null;
  reply_to_body?: string | null;
  reply_to_sender_user_id?: string | null;
  reply_to_sender_label?: string | null;
  reply_to_status?: ChatMessageStatus | null;
  reactions?: ChatMessageReactionSummary[];
  pinned_at?: string | null;
  pinned_by_user_id?: string | null;
};

export type ChatPollOption = {
  id: string;
  poll_id: string;
  option_order: number;
  label: string;
  vote_count: number;
  voted_by_me: boolean;
};

export type ChatPoll = {
  id: string;
  channel_id: string;
  message_id: string;
  created_by_user_id: string | null;
  question: string;
  allow_multiple: boolean;
  status: "open" | "closed" | "cancelled";
  closes_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  options: ChatPollOption[];
  total_votes: number;
};

export type ChatReactionMember = {
  user_id: string;
  reaction: string;
  created_at: string;
  username: string | null;
  display_name: string | null;
};

export type ScheduledChatAnnouncement = {
  id: string;
  channel_id: string;
  created_by_user_id: string | null;
  body: string;
  scheduled_for: string;
  status: "scheduled" | "publishing" | "published" | "cancelled" | "failed";
  published_message_id: string | null;
  claimed_at: string | null;
  published_at: string | null;
  cancelled_at: string | null;
  failure_reason: string | null;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type ChatMessageReactionSummary = {
  reaction: string;
  count: number;
  reacted_by_me?: boolean;
};

export type ChatMessageEdit = {
  id: string;
  message_id: string;
  channel_id: string;
  editor_user_id: string | null;
  previous_body: string;
  metadata: JsonRecord;
  edited_at: string;
  editor_username?: string | null;
  editor_display_name?: string | null;
};

export type ChatPinnedMessage = {
  id: string;
  channel_id: string;
  message_id: string;
  pinned_by_user_id: string | null;
  reason: string | null;
  metadata: JsonRecord;
  pinned_at: string;
  expires_at: string | null;
  unpinned_at: string | null;
  unpinned_by_user_id: string | null;
  body?: string;
  sender_user_id?: string | null;
  sender_username?: string | null;
  sender_display_name?: string | null;
};

const safeAccountLabelSql = (alias: string) => `
  NULLIF(
    regexp_replace(split_part(COALESCE(${alias}.email, ''), '@', 1), '\\+.*$', ''),
    ''
  )
`;

export type ChatModerationEvent = {
  id: string;
  channel_id: string;
  message_id: string | null;
  target_user_id: string | null;
  actor_user_id: string | null;
  event_type: ChatModerationEventType;
  reason: string | null;
  metadata: JsonRecord;
  created_at: string;
  channel_slug?: string;
  channel_title?: string;
  message_body?: string | null;
  message_status?: ChatMessageStatus | null;
  sender_username?: string | null;
  sender_display_name?: string | null;
  actor_username?: string | null;
  actor_display_name?: string | null;
};

export type ChatPresence = {
  channel_id: string;
  user_id: string;
  last_seen_at: string;
  typing_until: string | null;
  metadata: JsonRecord;
  updated_at: string;
  username?: string | null;
  display_name?: string | null;
};

export type ChatDmRequestStatus = "pending" | "accepted" | "declined" | "cancelled";

export type ChatDmRequest = {
  id: string;
  requester_user_id: string;
  recipient_user_id: string;
  channel_id: string | null;
  status: ChatDmRequestStatus;
  intro_message: string | null;
  metadata: JsonRecord;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
  requester_username?: string | null;
  requester_display_name?: string | null;
  recipient_username?: string | null;
  recipient_display_name?: string | null;
  channel_slug?: string | null;
  channel_title?: string | null;
};

export type ChatUserBlock = {
  blocker_user_id: string;
  blocked_user_id: string;
  reason: string | null;
  metadata: JsonRecord;
  created_at: string;
  blocker_username?: string | null;
  blocker_display_name?: string | null;
  blocked_username?: string | null;
  blocked_display_name?: string | null;
};

export type ChatPushSubscription = {
  id: string;
  user_id: string;
  endpoint: string;
  keys: JsonRecord;
  user_agent: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
};

export type ChatPushRecipient = ChatPushSubscription & {
  notification_user_id: string;
};

export type ChatMobilePushRecipient = {
  user_id: string;
};

export const communityMessagingQueries = {
  findChannelBySlug: async (slug: string, db: Queryable = dbPool): Promise<ChatChannel | null> => {
    const result = await db.query<ChatChannel>(
      `SELECT *
       FROM chat_channels
       WHERE slug = $1
       LIMIT 1`,
      [slug]
    );
    return result.rows[0] ?? null;
  },

  findChannelById: async (channelId: string, db: Queryable = dbPool): Promise<ChatChannel | null> => {
    const result = await db.query<ChatChannel>(
      `SELECT *
       FROM chat_channels
       WHERE id = $1
       LIMIT 1`,
      [channelId]
    );
    return result.rows[0] ?? null;
  },

  findChannelAccess: async (
    input: { channelId?: string | null; slug?: string | null; userId: string },
    db: Queryable = dbPool
  ): Promise<ChatChannelAccess | null> => {
    const byId = Boolean(input.channelId);
    const result = await db.query<ChatChannelAccess>(
      `SELECT
         c.*,
         m.id AS membership_id,
         m.status AS membership_status,
         m.role AS membership_role,
         m.muted_until AS membership_muted_until,
         m.last_read_at AS membership_last_read_at,
         m.last_seen_at AS membership_last_seen_at,
         m.notification_level AS membership_notification_level,
         m.dm_notification_level AS membership_dm_notification_level,
         (m.push_enabled OR m.browser_push_enabled OR m.mobile_push_enabled) AS membership_push_enabled,
         m.browser_push_enabled AS membership_browser_push_enabled,
         m.mobile_push_enabled AS membership_mobile_push_enabled
       FROM chat_channels c
       LEFT JOIN chat_memberships m
         ON m.channel_id = c.id
        AND m.user_id = $2
       WHERE ${byId ? "c.id = $1::uuid" : "c.slug = $1"}
       LIMIT 1`,
      [byId ? input.channelId : input.slug, input.userId]
    );
    return result.rows[0] ?? null;
  },

  findChannelByTarget: async (
    input: { channelType: ChatChannelType; gameId?: string | null; tournamentId?: string | null; matchRoomId?: string | null },
    db: Queryable = dbPool
  ): Promise<ChatChannel | null> => {
    const result = await db.query<ChatChannel>(
      `SELECT *
       FROM chat_channels
       WHERE channel_type = $1
         AND ($2::uuid IS NULL OR game_id = $2)
         AND ($3::uuid IS NULL OR tournament_id = $3)
         AND ($4::uuid IS NULL OR match_room_id = $4)
       ORDER BY created_at ASC
       LIMIT 1`,
      [input.channelType, input.gameId ?? null, input.tournamentId ?? null, input.matchRoomId ?? null]
    );
    return result.rows[0] ?? null;
  },

  createChannel: async (
    input: {
      slug: string;
      channelType: ChatChannelType;
      visibility: ChatChannelVisibility;
      status?: ChatChannelStatus;
      title: string;
      description?: string | null;
      gameId?: string | null;
      tournamentId?: string | null;
      matchRoomId?: string | null;
      createdByUserId?: string | null;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<ChatChannel> => {
    const result = await db.query<ChatChannel>(
      `INSERT INTO chat_channels (
         slug,
         channel_type,
         visibility,
         status,
         title,
         description,
         game_id,
         tournament_id,
         match_room_id,
         created_by_user_id,
         metadata
       )
       VALUES ($1, $2, $3, COALESCE($4, 'active'::chat_channel_status), $5, $6, $7, $8, $9, $10, $11::jsonb)
       ON CONFLICT (slug) DO UPDATE
         SET title = EXCLUDED.title,
             description = EXCLUDED.description,
             visibility = EXCLUDED.visibility,
             status = EXCLUDED.status,
             game_id = EXCLUDED.game_id,
             tournament_id = EXCLUDED.tournament_id,
             match_room_id = EXCLUDED.match_room_id,
             metadata = chat_channels.metadata || EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [
        input.slug,
        input.channelType,
        input.visibility,
        input.status ?? null,
        input.title,
        input.description ?? null,
        input.gameId ?? null,
        input.tournamentId ?? null,
        input.matchRoomId ?? null,
        input.createdByUserId ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat channel creation failed.");
    return row;
  },

  listChannelsForUser: async (userId: string, db: Queryable = dbPool): Promise<ChatChannel[]> => {
    const result = await db.query<ChatChannel>(
      `WITH visible_channels AS (
         SELECT
           c.*,
           m.status AS membership_status,
           m.role AS membership_role,
           m.last_read_at AS membership_last_read_at,
           m.last_seen_at AS membership_last_seen_at,
           m.notification_level AS membership_notification_level,
           m.dm_notification_level AS membership_dm_notification_level,
           (m.push_enabled OR m.browser_push_enabled OR m.mobile_push_enabled) AS membership_push_enabled,
           m.browser_push_enabled AS membership_browser_push_enabled,
           m.mobile_push_enabled AS membership_mobile_push_enabled
         FROM chat_channels c
         LEFT JOIN chat_memberships m
           ON m.channel_id = c.id
          AND m.user_id = $1
         WHERE c.status <> 'archived'
           AND (
             c.visibility = 'public'
             OR c.channel_type = 'lobby'
             OR m.status IN ('active', 'muted')
           )
       ),
       unread_counts AS (
         SELECT msg.channel_id, COUNT(*)::int AS count
         FROM chat_messages msg
         INNER JOIN visible_channels vc ON vc.id = msg.channel_id
         WHERE msg.status = 'visible'
           AND msg.sender_user_id IS DISTINCT FROM $1
           AND (
             vc.membership_last_read_at IS NULL
             OR msg.created_at > vc.membership_last_read_at
           )
         GROUP BY msg.channel_id
       ),
       online_counts AS (
         SELECT cp.channel_id, COUNT(*)::int AS count
         FROM chat_presence cp
         INNER JOIN visible_channels vc ON vc.id = cp.channel_id
         WHERE cp.last_seen_at >= NOW() - INTERVAL '90 seconds'
         GROUP BY cp.channel_id
       )
       SELECT
         vc.*,
         last_msg.body AS last_message_body,
         last_msg.sender_user_id AS last_message_sender_user_id,
         COALESCE(last_sender_profile.display_name, last_sender_profile.username, last_sender.display_name, INITCAP(${safeAccountLabelSql("last_sender")}), CASE WHEN last_msg.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS last_message_sender_label,
         dm_peer_membership.user_id AS dm_peer_user_id,
         dm_peer_profile.username AS dm_peer_username,
         COALESCE(dm_peer_profile.display_name, dm_peer_user.display_name, INITCAP(${safeAccountLabelSql("dm_peer_user")})) AS dm_peer_display_name,
         COALESCE(dm_peer_profile.display_name, dm_peer_profile.username, dm_peer_user.display_name, INITCAP(${safeAccountLabelSql("dm_peer_user")})) AS dm_peer_label,
         COALESCE(unread.count, 0)::int AS unread_count,
         COALESCE(online.count, 0)::int AS online_count
       FROM visible_channels vc
       LEFT JOIN chat_messages last_msg
         ON last_msg.id = vc.last_message_id
        AND last_msg.status = 'visible'
       LEFT JOIN app_users last_sender
         ON last_sender.id = last_msg.sender_user_id
       LEFT JOIN player_profiles last_sender_profile
         ON last_sender_profile.user_id = last_msg.sender_user_id
        AND last_sender.status = 'active'
        AND COALESCE(last_sender.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN chat_memberships dm_peer_membership
         ON dm_peer_membership.channel_id = vc.id
        AND vc.channel_type = 'dm'
        AND dm_peer_membership.user_id <> $1
        AND dm_peer_membership.status IN ('active', 'muted')
       LEFT JOIN app_users dm_peer_user
         ON dm_peer_user.id = dm_peer_membership.user_id
        AND dm_peer_user.status = 'active'
        AND COALESCE(dm_peer_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN player_profiles dm_peer_profile
         ON dm_peer_profile.user_id = dm_peer_membership.user_id
       LEFT JOIN unread_counts unread ON unread.channel_id = vc.id
       LEFT JOIN online_counts online ON online.channel_id = vc.id
       ORDER BY
         CASE vc.slug WHEN 'global_lobby' THEN 0 WHEN 'feedback' THEN 1 ELSE 2 END,
         CASE vc.channel_type WHEN 'game' THEN 0 WHEN 'group' THEN 1 WHEN 'tournament' THEN 2 WHEN 'match_room' THEN 3 ELSE 4 END,
         vc.last_message_at DESC NULLS LAST,
         vc.created_at DESC`,
      [userId]
    );
    return result.rows;
  },

  findPublicUserByUsername: async (
    username: string,
    db: Queryable = dbPool
  ): Promise<{ user_id: string; username: string | null; display_name: string | null } | null> => {
    const result = await db.query<{ user_id: string; username: string | null; display_name: string | null }>(
      `SELECT pp.user_id, pp.username, pp.display_name
       FROM player_profiles pp
       INNER JOIN app_users au ON au.id = pp.user_id
       WHERE pp.username_normalized = LOWER($1)
         AND au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LIMIT 1`,
      [username.trim()]
    );
    return result.rows[0] ?? null;
  },

  findPublicUsersByUsernames: async (
    usernames: string[],
    db: Queryable = dbPool
  ): Promise<Array<{ user_id: string; username: string | null; display_name: string | null }>> => {
    const normalized = [...new Set(usernames.map((username) => username.trim().toLowerCase()).filter(Boolean))];
    if (!normalized.length) return [];
    const result = await db.query<{ user_id: string; username: string | null; display_name: string | null }>(
      `SELECT pp.user_id, pp.username, pp.display_name
       FROM player_profiles pp
       INNER JOIN app_users au ON au.id = pp.user_id
       WHERE pp.username_normalized = ANY($1::text[])
         AND au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')`,
      [normalized]
    );
    return result.rows;
  },

  upsertMembership: async (
    input: { channelId: string; userId: string; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<ChatMembership> => {
    const result = await db.query<ChatMembership>(
      `INSERT INTO chat_memberships (channel_id, user_id, metadata)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (channel_id, user_id) DO UPDATE
         SET status = CASE
               WHEN chat_memberships.status IN ('left', 'removed') THEN 'active'::chat_membership_status
               ELSE chat_memberships.status
             END,
             left_at = CASE
               WHEN chat_memberships.status IN ('left', 'removed') THEN NULL
               ELSE chat_memberships.left_at
             END,
             metadata = chat_memberships.metadata || EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [input.channelId, input.userId, JSON.stringify(input.metadata ?? {})]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat membership upsert failed.");
    return row;
  },

  findMembership: async (channelId: string, userId: string, db: Queryable = dbPool): Promise<ChatMembership | null> => {
    const result = await db.query<ChatMembership>(
      `SELECT *
       FROM chat_memberships
       WHERE channel_id = $1 AND user_id = $2
       LIMIT 1`,
      [channelId, userId]
    );
    return result.rows[0] ?? null;
  },

  updateMembershipControls: async (
    input: {
      channelId: string;
      userId: string;
      notificationLevel: ChatNotificationLevel;
      dmNotificationLevel?: ChatNotificationLevel;
      pushEnabled: boolean;
      browserPushEnabled?: boolean;
      mobilePushEnabled?: boolean;
    },
    db: Queryable = dbPool
  ): Promise<ChatMembership> => {
    const result = await db.query<ChatMembership>(
      `INSERT INTO chat_memberships (
         channel_id,
         user_id,
         notification_level,
         dm_notification_level,
         push_enabled,
         browser_push_enabled,
         mobile_push_enabled
       )
       VALUES ($1, $2, $3, COALESCE($4, $3), $5, COALESCE($6, false), COALESCE($7, false))
       ON CONFLICT (channel_id, user_id) DO UPDATE
         SET notification_level = EXCLUDED.notification_level,
             dm_notification_level = EXCLUDED.dm_notification_level,
             push_enabled = EXCLUDED.push_enabled,
             browser_push_enabled = COALESCE($6, chat_memberships.browser_push_enabled),
             mobile_push_enabled = COALESCE($7, chat_memberships.mobile_push_enabled),
             updated_at = NOW()
       RETURNING *`,
      [
        input.channelId,
        input.userId,
        input.notificationLevel,
        input.dmNotificationLevel ?? null,
        input.pushEnabled,
        input.browserPushEnabled ?? null,
        input.mobilePushEnabled ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat membership controls update failed.");
    return row;
  },

  updateChannelControls: async (
    input: {
      channelId: string;
      slowModeSeconds: number;
      lockdownUntil?: Date | null;
      lockdownReason?: string | null;
      lockedByUserId?: string | null;
    },
    db: Queryable = dbPool
  ): Promise<ChatChannel> => {
    const result = await db.query<ChatChannel>(
      `UPDATE chat_channels
       SET slow_mode_seconds = $2,
           lockdown_until = $3,
           lockdown_reason = $4,
           locked_by_user_id = $5,
           status = CASE WHEN $3::timestamptz IS NOT NULL AND $3::timestamptz > NOW() THEN 'locked'::chat_channel_status ELSE 'active'::chat_channel_status END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.channelId, input.slowModeSeconds, input.lockdownUntil ?? null, input.lockdownReason ?? null, input.lockedByUserId ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat channel controls update failed.");
    return row;
  },

  findLastVisibleMessageByUser: async (
    input: { channelId: string; senderUserId: string },
    db: Queryable = dbPool
  ): Promise<Pick<ChatMessage, "id" | "created_at"> | null> => {
    const result = await db.query<Pick<ChatMessage, "id" | "created_at">>(
      `SELECT id, created_at
       FROM chat_messages
       WHERE channel_id = $1
         AND sender_user_id = $2
         AND status = 'visible'
       ORDER BY created_at DESC
       LIMIT 1`,
      [input.channelId, input.senderUserId]
    );
    return result.rows[0] ?? null;
  },

  listChannelMemberUserIds: async (channelId: string, db: Queryable = dbPool): Promise<string[]> => {
    const result = await db.query<{ user_id: string }>(
      `SELECT user_id
       FROM chat_memberships
       WHERE channel_id = $1
         AND status IN ('active', 'muted')`,
      [channelId]
    );
    return result.rows.map((row) => row.user_id);
  },

  listMessages: async (
    input: {
      channelId: string;
      before?: string | null;
      after?: string | null;
      cursorCreatedAt?: string | null;
      cursorId?: string | null;
      limit: number;
      viewerUserId?: string | null;
      lightweight?: boolean;
    },
    db: Queryable = dbPool
  ): Promise<ChatMessage[]> => {
    const ascending = Boolean(input.after) && !input.before && !input.cursorCreatedAt;
    const orderDirection = ascending ? "ASC" : "DESC";
    if (input.lightweight) {
      const result = await db.query<ChatLightweightMessage>(
        `WITH page AS (
           SELECT msg.*
           FROM chat_messages msg
           WHERE msg.channel_id = $1
             AND msg.status IN ('visible', 'deleted')
             AND ($2::timestamptz IS NULL OR msg.created_at < $2)
             AND ($3::timestamptz IS NULL OR msg.created_at > $3)
             AND ($5::timestamptz IS NULL OR (msg.created_at, msg.id) < ($5::timestamptz, $6::uuid))
           ORDER BY msg.created_at ${orderDirection}, msg.id ${orderDirection}
           LIMIT $4
         ),
         attachments AS (
           SELECT
             attachment.message_id,
             COUNT(*)::int AS attachment_count,
             (jsonb_agg(
               jsonb_build_object(
                 'id', attachment.id,
                 'attachment_type', attachment.attachment_type,
                 'status', attachment.status,
                 'mime_type', attachment.mime_type,
                 'byte_size', attachment.byte_size,
                 'width', attachment.width,
                 'height', attachment.height,
                 'original_name', attachment.original_name,
                 'alt_text', attachment.alt_text,
                 'created_at', attachment.created_at
               )
               ORDER BY attachment.created_at ASC, attachment.id ASC
             )->0) AS attachment_preview
           FROM chat_attachments attachment
           WHERE attachment.message_id IN (SELECT id FROM page)
             AND attachment.status IN ('ready', 'attached')
           GROUP BY attachment.message_id
         ),
         thread_counts AS (
           SELECT thread_root_message_id AS message_id, COUNT(*)::int AS thread_reply_count
           FROM chat_messages
           WHERE thread_root_message_id IN (SELECT id FROM page)
             AND status IN ('visible', 'deleted')
           GROUP BY thread_root_message_id
         ),
         reaction_summary AS (
           SELECT
             grouped.message_id,
             jsonb_agg(
               jsonb_build_object(
                 'reaction', grouped.reaction,
                 'count', grouped.count,
                 'reacted_by_me', grouped.reacted_by_me
               )
               ORDER BY grouped.count DESC, grouped.reaction ASC
             ) AS reactions
           FROM (
             SELECT
               message_id,
               reaction,
               COUNT(*)::int AS count,
               BOOL_OR(user_id = $7) AS reacted_by_me
             FROM chat_message_reactions
             WHERE message_id IN (SELECT id FROM page)
             GROUP BY message_id, reaction
           ) grouped
           GROUP BY grouped.message_id
         ),
         latest_polls AS (
           SELECT DISTINCT ON (p.message_id)
             p.message_id,
             jsonb_build_object(
               'message_id', p.message_id,
               'id', p.id,
               'channel_id', p.channel_id,
               'question', p.question,
               'allow_multiple', p.allow_multiple,
               'status', p.status,
               'closes_at', p.closes_at,
               'closed_at', p.closed_at,
               'created_at', p.created_at,
               'updated_at', p.updated_at,
               'total_votes', COALESCE(v.total_votes, 0)::int
             ) AS poll_summary
           FROM chat_polls p
           LEFT JOIN LATERAL (
             SELECT COUNT(*)::int AS total_votes
             FROM chat_poll_votes pv
             WHERE pv.poll_id = p.id
           ) v ON TRUE
           WHERE p.message_id IN (SELECT id FROM page)
           ORDER BY p.message_id, p.created_at DESC
         )
         SELECT
           msg.*,
           CASE
             WHEN au.status = 'active'
               AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
             THEN pp.username
             ELSE NULL
           END AS sender_username,
           CASE
             WHEN au.status = 'active'
               AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
             THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
             ELSE NULL
           END AS sender_display_name,
           CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
           reply.status AS reply_to_status,
           reply.sender_user_id AS reply_to_sender_user_id,
           COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
           COALESCE(attachments.attachment_count, 0)::int AS attachment_count,
           attachments.attachment_preview,
           COALESCE(thread_counts.thread_reply_count, 0)::int AS thread_reply_count,
           (bookmark.message_id IS NOT NULL) AS bookmarked_by_me,
           COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
           latest_polls.poll_summary
         FROM page msg
         LEFT JOIN app_users au ON au.id = msg.sender_user_id
         LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
         LEFT JOIN chat_messages reply
           ON reply.id = msg.reply_to_message_id
         LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
         LEFT JOIN player_profiles reply_profile
           ON reply_profile.user_id = reply.sender_user_id
          AND reply_user.status = 'active'
          AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
         LEFT JOIN attachments ON attachments.message_id = msg.id
         LEFT JOIN thread_counts ON thread_counts.message_id = msg.id
         LEFT JOIN chat_message_bookmarks bookmark
           ON bookmark.user_id = $7
          AND bookmark.message_id = msg.id
         LEFT JOIN reaction_summary ON reaction_summary.message_id = msg.id
         LEFT JOIN latest_polls ON latest_polls.message_id = msg.id
         ORDER BY msg.created_at ${orderDirection}, msg.id ${orderDirection}
        `,
        [
          input.channelId,
          input.before ?? null,
          input.after ?? null,
          input.limit,
          input.cursorCreatedAt ?? null,
          input.cursorId ?? null,
          input.viewerUserId ?? null
        ]
      );
      return ascending ? result.rows : result.rows.reverse();
    }

    const result = await db.query<ChatMessage>(
      `SELECT
         msg.*,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS sender_display_name,
         CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
         reply.status AS reply_to_status,
         reply.sender_user_id AS reply_to_sender_user_id,
         COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
         COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
         pin.pinned_at,
         pin.pinned_by_user_id
       FROM chat_messages msg
       LEFT JOIN app_users au ON au.id = msg.sender_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
       LEFT JOIN chat_messages reply
         ON reply.id = msg.reply_to_message_id
       LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
       LEFT JOIN player_profiles reply_profile
         ON reply_profile.user_id = reply.sender_user_id
        AND reply_user.status = 'active'
        AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(
           jsonb_build_object(
             'reaction', grouped.reaction,
             'count', grouped.count,
             'reacted_by_me', grouped.reacted_by_me
           )
           ORDER BY grouped.count DESC, grouped.reaction ASC
         ) AS reactions
         FROM (
           SELECT
             reaction,
             COUNT(*)::int AS count,
             BOOL_OR(user_id = $5) AS reacted_by_me
           FROM chat_message_reactions
           WHERE message_id = msg.id
           GROUP BY reaction
         ) grouped
       ) reaction_summary ON TRUE
       LEFT JOIN chat_pinned_messages pin
         ON pin.message_id = msg.id
        AND pin.channel_id = msg.channel_id
        AND pin.unpinned_at IS NULL
        AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
       WHERE msg.channel_id = $1
         AND msg.status IN ('visible', 'deleted')
         AND ($2::timestamptz IS NULL OR msg.created_at < $2)
         AND ($3::timestamptz IS NULL OR msg.created_at > $3)
         AND ($6::timestamptz IS NULL OR (msg.created_at, msg.id) < ($6::timestamptz, $7::uuid))
       ORDER BY msg.created_at ${orderDirection}, msg.id ${orderDirection}
       LIMIT $4`,
      [
        input.channelId,
        input.before ?? null,
        input.after ?? null,
        input.limit,
        input.viewerUserId ?? null,
        input.cursorCreatedAt ?? null,
        input.cursorId ?? null
      ]
    );
    return ascending ? result.rows : result.rows.reverse();
  },

  searchMessages: async (
    input: {
      channelId: string;
      viewerUserId: string;
      query?: string | null;
      sender?: string | null;
      dateFrom?: string | null;
      dateToExclusive?: string | null;
      mentions?: "any" | "me" | null;
      links?: boolean | null;
      pinned?: boolean | null;
      cursorCreatedAt?: string | null;
      cursorId?: string | null;
      limit: number;
    },
    db: Queryable = dbPool
  ): Promise<ChatMessage[]> => {
    const plainTextSearchOnly = Boolean(
      input.query?.trim() &&
      !input.sender &&
      !input.dateFrom &&
      !input.dateToExclusive &&
      !input.mentions &&
      !input.links &&
      !input.pinned
    );
    if (plainTextSearchOnly) {
      const result = await db.query<ChatLightweightMessage>(
        `WITH page AS (
           SELECT msg.*
           FROM chat_messages msg
           WHERE msg.channel_id = $1
             AND msg.status = 'visible'
             AND msg.search_vector @@ websearch_to_tsquery('simple', $2)
             AND ($4::timestamptz IS NULL OR (msg.created_at, msg.id) < ($4::timestamptz, $5::uuid))
           ORDER BY msg.created_at DESC, msg.id DESC
           LIMIT $6
         ),
         attachments AS (
           SELECT
             attachment.message_id,
             COUNT(*)::int AS attachment_count,
             (jsonb_agg(
               jsonb_build_object(
                 'id', attachment.id,
                 'attachment_type', attachment.attachment_type,
                 'status', attachment.status,
                 'mime_type', attachment.mime_type,
                 'byte_size', attachment.byte_size,
                 'width', attachment.width,
                 'height', attachment.height,
                 'original_name', attachment.original_name,
                 'alt_text', attachment.alt_text,
                 'created_at', attachment.created_at
               )
               ORDER BY attachment.created_at ASC, attachment.id ASC
             )->0) AS attachment_preview
           FROM chat_attachments attachment
           WHERE attachment.message_id IN (SELECT id FROM page)
             AND attachment.status IN ('ready', 'attached')
           GROUP BY attachment.message_id
         ),
         thread_counts AS (
           SELECT thread_root_message_id AS message_id, COUNT(*)::int AS thread_reply_count
           FROM chat_messages
           WHERE thread_root_message_id IN (SELECT id FROM page)
             AND status IN ('visible', 'deleted')
           GROUP BY thread_root_message_id
         ),
         bookmarks AS (
           SELECT message_id
           FROM chat_message_bookmarks
           WHERE user_id = $3
             AND message_id IN (SELECT id FROM page)
         ),
         reaction_summary AS (
           SELECT
             grouped.message_id,
             jsonb_agg(
               jsonb_build_object(
                 'reaction', grouped.reaction,
                 'count', grouped.count,
                 'reacted_by_me', grouped.reacted_by_me
               )
               ORDER BY grouped.count DESC, grouped.reaction ASC
             ) AS reactions
           FROM (
             SELECT
               message_id,
               reaction,
               COUNT(*)::int AS count,
               BOOL_OR(user_id = $3) AS reacted_by_me
             FROM chat_message_reactions
             WHERE message_id IN (SELECT id FROM page)
             GROUP BY message_id, reaction
           ) grouped
           GROUP BY grouped.message_id
         ),
         latest_polls AS (
           SELECT DISTINCT ON (p.message_id)
             p.message_id,
             jsonb_build_object(
               'message_id', p.message_id,
               'id', p.id,
               'channel_id', p.channel_id,
               'question', p.question,
               'allow_multiple', p.allow_multiple,
               'status', p.status,
               'closes_at', p.closes_at,
               'closed_at', p.closed_at,
               'created_at', p.created_at,
               'updated_at', p.updated_at,
               'total_votes', COALESCE(v.total_votes, 0)::int
             ) AS poll_summary
           FROM chat_polls p
           LEFT JOIN LATERAL (
             SELECT COUNT(*)::int AS total_votes
             FROM chat_poll_votes pv
             WHERE pv.poll_id = p.id
           ) v ON TRUE
           WHERE p.message_id IN (SELECT id FROM page)
           ORDER BY p.message_id, p.created_at DESC
         )
         SELECT
           msg.*,
           CASE
             WHEN au.status = 'active'
               AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
             THEN pp.username
             ELSE NULL
           END AS sender_username,
           CASE
             WHEN au.status = 'active'
               AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
             THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
             ELSE NULL
           END AS sender_display_name,
           CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
           reply.status AS reply_to_status,
           reply.sender_user_id AS reply_to_sender_user_id,
           COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
           COALESCE(attachments.attachment_count, 0)::int AS attachment_count,
           attachments.attachment_preview,
           COALESCE(thread_counts.thread_reply_count, 0)::int AS thread_reply_count,
           (bookmarks.message_id IS NOT NULL) AS bookmarked_by_me,
           COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
           latest_polls.poll_summary,
           pin.pinned_at,
           pin.pinned_by_user_id
         FROM page msg
         LEFT JOIN app_users au ON au.id = msg.sender_user_id
         LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
         LEFT JOIN chat_messages reply ON reply.id = msg.reply_to_message_id
         LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
         LEFT JOIN player_profiles reply_profile
           ON reply_profile.user_id = reply.sender_user_id
          AND reply_user.status = 'active'
          AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
         LEFT JOIN chat_pinned_messages pin
           ON pin.message_id = msg.id
          AND pin.channel_id = msg.channel_id
          AND pin.unpinned_at IS NULL
          AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
         LEFT JOIN attachments ON attachments.message_id = msg.id
         LEFT JOIN thread_counts ON thread_counts.message_id = msg.id
         LEFT JOIN bookmarks ON bookmarks.message_id = msg.id
         LEFT JOIN reaction_summary ON reaction_summary.message_id = msg.id
         LEFT JOIN latest_polls ON latest_polls.message_id = msg.id
         ORDER BY msg.created_at DESC, msg.id DESC`,
        [
          input.channelId,
          input.query?.trim() ?? null,
          input.viewerUserId,
          input.cursorCreatedAt ?? null,
          input.cursorId ?? null,
          input.limit
        ]
      );
      return result.rows;
    }

    const result = await db.query<ChatLightweightMessage>(
      `WITH page AS (
         SELECT
           msg.*,
           pin.pinned_at,
           pin.pinned_by_user_id
         FROM chat_messages msg
         LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
         LEFT JOIN chat_pinned_messages pin
           ON pin.message_id = msg.id
          AND pin.channel_id = msg.channel_id
          AND pin.unpinned_at IS NULL
          AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
         WHERE msg.channel_id = $1
           AND msg.status = 'visible'
           AND ($2::text IS NULL OR msg.search_vector @@ websearch_to_tsquery('simple', $2))
           AND ($3::text IS NULL OR msg.sender_user_id = $3 OR LOWER(pp.username) = LOWER($3))
           AND ($4::timestamptz IS NULL OR msg.created_at >= $4)
           AND ($5::timestamptz IS NULL OR msg.created_at < $5)
           AND ($6::text IS NULL
             OR ($6 = 'any' AND EXISTS (SELECT 1 FROM chat_message_mentions mention WHERE mention.message_id = msg.id))
             OR ($6 = 'me' AND EXISTS (
               SELECT 1 FROM chat_message_mentions mention
               WHERE mention.message_id = msg.id AND mention.mentioned_user_id = $7
             )))
           AND ($8::boolean IS NULL OR $8 = FALSE OR msg.link_preview ? 'url')
           AND ($9::boolean IS NULL OR $9 = FALSE OR pin.pinned_at IS NOT NULL)
           AND ($10::timestamptz IS NULL OR (msg.created_at, msg.id) < ($10::timestamptz, $11::uuid))
         ORDER BY msg.created_at DESC, msg.id DESC
         LIMIT $12
       ),
       attachments AS (
         SELECT
           attachment.message_id,
           COUNT(*)::int AS attachment_count,
           (jsonb_agg(
             jsonb_build_object(
               'id', attachment.id,
               'attachment_type', attachment.attachment_type,
               'status', attachment.status,
               'mime_type', attachment.mime_type,
               'byte_size', attachment.byte_size,
               'width', attachment.width,
               'height', attachment.height,
               'original_name', attachment.original_name,
               'alt_text', attachment.alt_text,
               'created_at', attachment.created_at
             )
             ORDER BY attachment.created_at ASC, attachment.id ASC
           )->0) AS attachment_preview
         FROM chat_attachments attachment
         WHERE attachment.message_id IN (SELECT id FROM page)
           AND attachment.status IN ('ready', 'attached')
         GROUP BY attachment.message_id
       ),
       thread_counts AS (
         SELECT thread_root_message_id AS message_id, COUNT(*)::int AS thread_reply_count
         FROM chat_messages
         WHERE thread_root_message_id IN (SELECT id FROM page)
           AND status IN ('visible', 'deleted')
         GROUP BY thread_root_message_id
       ),
       bookmarks AS (
         SELECT message_id
         FROM chat_message_bookmarks
         WHERE user_id = $7
           AND message_id IN (SELECT id FROM page)
       ),
       reaction_summary AS (
         SELECT
           grouped.message_id,
           jsonb_agg(
             jsonb_build_object(
               'reaction', grouped.reaction,
               'count', grouped.count,
               'reacted_by_me', grouped.reacted_by_me
             )
             ORDER BY grouped.count DESC, grouped.reaction ASC
           ) AS reactions
         FROM (
           SELECT
             message_id,
             reaction,
             COUNT(*)::int AS count,
             BOOL_OR(user_id = $7) AS reacted_by_me
           FROM chat_message_reactions
           WHERE message_id IN (SELECT id FROM page)
           GROUP BY message_id, reaction
         ) grouped
         GROUP BY grouped.message_id
       ),
       latest_polls AS (
         SELECT DISTINCT ON (p.message_id)
           p.message_id,
           jsonb_build_object(
             'message_id', p.message_id,
             'id', p.id,
             'channel_id', p.channel_id,
             'question', p.question,
             'allow_multiple', p.allow_multiple,
             'status', p.status,
             'closes_at', p.closes_at,
             'closed_at', p.closed_at,
             'created_at', p.created_at,
             'updated_at', p.updated_at,
             'total_votes', COALESCE(v.total_votes, 0)::int
           ) AS poll_summary
         FROM chat_polls p
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS total_votes
           FROM chat_poll_votes pv
           WHERE pv.poll_id = p.id
         ) v ON TRUE
         WHERE p.message_id IN (SELECT id FROM page)
         ORDER BY p.message_id, p.created_at DESC
       )
       SELECT
         msg.*,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS sender_display_name,
         CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
         reply.status AS reply_to_status,
         reply.sender_user_id AS reply_to_sender_user_id,
         COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
         COALESCE(attachments.attachment_count, 0)::int AS attachment_count,
         attachments.attachment_preview,
         COALESCE(thread_counts.thread_reply_count, 0)::int AS thread_reply_count,
         (bookmarks.message_id IS NOT NULL) AS bookmarked_by_me,
         COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
         latest_polls.poll_summary,
         msg.pinned_at,
         msg.pinned_by_user_id
       FROM page msg
       LEFT JOIN app_users au ON au.id = msg.sender_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
       LEFT JOIN chat_messages reply ON reply.id = msg.reply_to_message_id
       LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
       LEFT JOIN player_profiles reply_profile
         ON reply_profile.user_id = reply.sender_user_id
        AND reply_user.status = 'active'
        AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN attachments ON attachments.message_id = msg.id
       LEFT JOIN thread_counts ON thread_counts.message_id = msg.id
       LEFT JOIN bookmarks ON bookmarks.message_id = msg.id
       LEFT JOIN reaction_summary ON reaction_summary.message_id = msg.id
       LEFT JOIN latest_polls ON latest_polls.message_id = msg.id
       ORDER BY msg.created_at DESC, msg.id DESC`,
      [
        input.channelId,
        input.query ?? null,
        input.sender ?? null,
        input.dateFrom ?? null,
        input.dateToExclusive ?? null,
        input.mentions ?? null,
        input.viewerUserId,
        input.links ?? null,
        input.pinned ?? null,
        input.cursorCreatedAt ?? null,
        input.cursorId ?? null,
        input.limit
      ]
    );
    return result.rows;
  },

  findMessageById: async (messageId: string, db: Queryable = dbPool): Promise<ChatMessage | null> => {
    const result = await db.query<ChatMessage>(
      `SELECT
         msg.*,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS sender_display_name,
         CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
         reply.status AS reply_to_status,
         reply.sender_user_id AS reply_to_sender_user_id,
         COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
         COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
         pin.pinned_at,
         pin.pinned_by_user_id
       FROM chat_messages msg
       LEFT JOIN app_users au ON au.id = msg.sender_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
       LEFT JOIN chat_messages reply
         ON reply.id = msg.reply_to_message_id
       LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
       LEFT JOIN player_profiles reply_profile
         ON reply_profile.user_id = reply.sender_user_id
        AND reply_user.status = 'active'
        AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(
           jsonb_build_object('reaction', grouped.reaction, 'count', grouped.count, 'reacted_by_me', false)
           ORDER BY grouped.count DESC, grouped.reaction ASC
         ) AS reactions
         FROM (
           SELECT reaction, COUNT(*)::int AS count
           FROM chat_message_reactions
           WHERE message_id = msg.id
           GROUP BY reaction
         ) grouped
       ) reaction_summary ON TRUE
       LEFT JOIN chat_pinned_messages pin
         ON pin.message_id = msg.id
        AND pin.channel_id = msg.channel_id
        AND pin.unpinned_at IS NULL
        AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
       WHERE msg.id = $1
       LIMIT 1`,
      [messageId]
    );
    return result.rows[0] ?? null;
  },

  findMessageForReaction: async (input: { channelId: string; messageId: string }, db: Queryable = dbPool): Promise<ChatMessage | null> => {
    const result = await db.query<ChatMessage>(
      `SELECT
         msg.*,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS sender_display_name,
         CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
         reply.status AS reply_to_status,
         reply.sender_user_id AS reply_to_sender_user_id,
         COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
         '[]'::jsonb AS reactions,
         pin.pinned_at,
         pin.pinned_by_user_id
       FROM chat_messages msg
       LEFT JOIN app_users au ON au.id = msg.sender_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
       LEFT JOIN chat_messages reply
         ON reply.id = msg.reply_to_message_id
       LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
       LEFT JOIN player_profiles reply_profile
         ON reply_profile.user_id = reply.sender_user_id
        AND reply_user.status = 'active'
        AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN chat_pinned_messages pin
         ON pin.message_id = msg.id
        AND pin.channel_id = msg.channel_id
        AND pin.unpinned_at IS NULL
        AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
       WHERE msg.channel_id = $1
         AND msg.id = $2
       LIMIT 1`,
      [input.channelId, input.messageId]
    );
    return result.rows[0] ?? null;
  },

  findThreadRootIdForMessage: async (
    input: { channelId: string; messageId: string },
    db: Queryable = dbPool
  ): Promise<string | null> => {
    const result = await db.query<{ root_id: string }>(
      `SELECT COALESCE(thread_root_message_id, id) AS root_id
       FROM chat_messages
       WHERE channel_id = $1
         AND id = $2
         AND status IN ('visible', 'deleted')
       LIMIT 1`,
      [input.channelId, input.messageId]
    );
    return result.rows[0]?.root_id ?? null;
  },

  findMessageByClientId: async (
    input: { channelId: string; senderUserId: string; clientMessageId: string },
    db: Queryable = dbPool
  ): Promise<ChatMessage | null> => {
    const result = await db.query<{ id: string }>(
      `SELECT id
       FROM chat_messages
       WHERE channel_id = $1
         AND sender_user_id = $2
         AND client_message_id = $3
       LIMIT 1`,
      [input.channelId, input.senderUserId, input.clientMessageId]
    );
    const messageId = result.rows[0]?.id;
    return messageId ? communityMessagingQueries.findMessageById(messageId, db) : null;
  },

  findRecentDuplicate: async (
    input: { channelId: string; senderUserId: string; bodyHash: string; since: Date },
    db: Queryable = dbPool
  ): Promise<ChatMessage | null> => {
    const result = await db.query<ChatMessage>(
      `SELECT *
       FROM chat_messages
       WHERE channel_id = $1
         AND sender_user_id = $2
         AND body_hash = $3
         AND status = 'visible'
         AND created_at >= $4
       ORDER BY created_at DESC
       LIMIT 1`,
      [input.channelId, input.senderUserId, input.bodyHash, input.since]
    );
    return result.rows[0] ?? null;
  },

  countRecentMessagesForUser: async (
    input: { channelId: string; senderUserId: string; since: Date },
    db: Queryable = dbPool
  ): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM chat_messages
       WHERE channel_id = $1
         AND sender_user_id = $2
         AND created_at >= $3`,
      [input.channelId, input.senderUserId, input.since]
    );
    return Number(result.rows[0]?.count ?? 0);
  },

  countRecentUrlMessagesForUser: async (
    input: { channelId: string; senderUserId: string; since: Date },
    db: Queryable = dbPool
  ): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM chat_messages
       WHERE channel_id = $1
         AND sender_user_id = $2
         AND created_at >= $3
         AND body ~* '(https?://|www\\.|\\.com|\\.gg|\\.io|\\.xyz)'`,
      [input.channelId, input.senderUserId, input.since]
    );
    return Number(result.rows[0]?.count ?? 0);
  },

  messageSendPressure: async (
    input: {
      channelId: string;
      senderUserId: string;
      bodyHash?: string | null;
      duplicateSince: Date;
      burstSince: Date;
      hasUrl: boolean;
      urlSince: Date;
    },
    db: Queryable = dbPool
  ): Promise<ChatMessageSendPressure> => {
    const result = await db.query<{
      duplicate_exists: boolean;
      recent_count: number;
      recent_url_count: number;
    }>(
      `SELECT
         EXISTS (
           SELECT 1
           FROM chat_messages
           WHERE channel_id = $1
             AND sender_user_id = $2
             AND status = 'visible'
             AND created_at >= $4
             AND $3::text IS NOT NULL
             AND body_hash = $3
           LIMIT 1
         ) AS duplicate_exists,
         (
           SELECT COUNT(*)::int
           FROM chat_messages
           WHERE channel_id = $1
             AND sender_user_id = $2
             AND status = 'visible'
             AND created_at >= $5
         ) AS recent_count,
         CASE WHEN $6::boolean THEN (
           SELECT COUNT(*)::int
           FROM chat_messages
           WHERE channel_id = $1
             AND sender_user_id = $2
             AND status = 'visible'
             AND created_at >= $7
             AND body ~* '(https?://|www\\.|\\.com|\\.gg|\\.io|\\.xyz)'
         ) ELSE 0 END AS recent_url_count`,
      [
        input.channelId,
        input.senderUserId,
        input.bodyHash ?? null,
        input.duplicateSince,
        input.burstSince,
        input.hasUrl,
        input.urlSince
      ]
    );
    return result.rows[0] ?? { duplicate_exists: false, recent_count: 0, recent_url_count: 0 };
  },

  messageSendPreflight: async (
    input: {
      channelIdOrSlug: string;
      senderUserId: string;
      bodyHash?: string | null;
      duplicateSince: Date;
      burstSince: Date;
      hasUrl: boolean;
      urlSince: Date;
    },
    db: Queryable = dbPool
  ): Promise<ChatMessageSendPreflight | null> => {
    const result = await db.query<ChatMessageSendPreflight>(
      `SELECT
         c.*,
         m.id AS membership_id,
         m.status AS membership_status,
         m.role AS membership_role,
         m.muted_until AS membership_muted_until,
         u.status AS sender_account_status,
         u.created_at AS sender_account_created_at,
         u.email AS sender_email,
         u.display_name AS sender_display_name,
         pp.username AS sender_username,
         pp.display_name AS sender_profile_display_name,
         last_user_message.id AS last_user_message_id,
         last_user_message.created_at AS last_user_message_created_at,
         COALESCE(duplicate_check.exists, FALSE) AS duplicate_exists,
         COALESCE(recent_count.count, 0)::int AS recent_count,
         COALESCE(url_count.count, 0)::int AS recent_url_count
       FROM chat_channels c
       LEFT JOIN chat_memberships m
         ON m.channel_id = c.id
        AND m.user_id = $2
       LEFT JOIN app_users u
         ON u.id = $2
       LEFT JOIN player_profiles pp
         ON pp.user_id = $2
       LEFT JOIN LATERAL (
         SELECT msg.id, msg.created_at
         FROM chat_messages msg
         WHERE msg.channel_id = c.id
           AND msg.sender_user_id = $2
           AND msg.status = 'visible'
         ORDER BY msg.created_at DESC
         LIMIT 1
       ) last_user_message ON TRUE
       LEFT JOIN LATERAL (
         SELECT TRUE AS exists
         FROM chat_messages msg
         WHERE msg.channel_id = c.id
           AND msg.sender_user_id = $2
           AND msg.status = 'visible'
           AND msg.created_at >= $4
           AND $3::text IS NOT NULL
           AND msg.body_hash = $3
         LIMIT 1
       ) duplicate_check ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM chat_messages msg
         WHERE msg.channel_id = c.id
           AND msg.sender_user_id = $2
           AND msg.status = 'visible'
           AND msg.created_at >= $5
       ) recent_count ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM chat_messages msg
         WHERE $6::boolean
           AND msg.channel_id = c.id
           AND msg.sender_user_id = $2
           AND msg.status = 'visible'
           AND msg.created_at >= $7
           AND msg.body ~* '(https?://|www\\.|\\.com|\\.gg|\\.io|\\.xyz)'
       ) url_count ON TRUE
       WHERE (c.id::text = $1 OR c.slug = $1)
         AND c.channel_type IN ('lobby', 'game', 'group')
       LIMIT 1`,
      [
        input.channelIdOrSlug,
        input.senderUserId,
        input.bodyHash ?? null,
        input.duplicateSince,
        input.burstSince,
        input.hasUrl,
        input.urlSince
      ]
    );
    return result.rows[0] ?? null;
  },

  createMessage: async (
    input: {
      channelId: string;
      senderUserId: string | null;
      body: string;
      bodyHash: string;
      clientMessageId?: string | null;
      replyToMessageId?: string | null;
      threadRootMessageId?: string | null;
      forwardedFromMessageId?: string | null;
      forwardedFromChannelId?: string | null;
      mentions?: JsonRecord[];
      linkPreview?: JsonRecord;
      metadata?: JsonRecord;
      messageKind?: "user" | "system";
    },
    db: Queryable = dbPool
  ): Promise<ChatMessage> => {
    const result = await db.query<ChatMessage>(
      `INSERT INTO chat_messages (
         channel_id,
         sender_user_id,
         message_kind,
         body,
         body_hash,
         client_message_id,
         reply_to_message_id,
         thread_root_message_id,
         forwarded_from_message_id,
         forwarded_from_channel_id,
         mentions,
         link_preview,
         metadata
       )
       VALUES ($1, $2, COALESCE($3::chat_message_kind, 'user'::chat_message_kind), $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb)
       RETURNING *`,
      [
        input.channelId,
        input.senderUserId,
        input.messageKind ?? null,
        input.body,
        input.bodyHash,
        input.clientMessageId ?? null,
        input.replyToMessageId ?? null,
        input.threadRootMessageId ?? null,
        input.forwardedFromMessageId ?? null,
        input.forwardedFromChannelId ?? null,
        JSON.stringify(input.mentions ?? []),
        JSON.stringify(input.linkPreview ?? {}),
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat message creation failed.");
    return row;
  },

  updateChannelLastMessage: async (
    input: { channelId: string; messageId: string; messageCreatedAt: string },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `UPDATE chat_channels
       SET last_message_id = $2,
           last_message_at = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [input.channelId, input.messageId, input.messageCreatedAt]
    );
  },

  insertMentions: async (
    input: { messageId: string; mentions: Array<{ userId: string; text: string }> },
    db: Queryable = dbPool
  ): Promise<void> => {
    if (!input.mentions.length) return;
    await db.query(
      `INSERT INTO chat_message_mentions (message_id, mentioned_user_id, mention_text)
       SELECT $1, mention.user_id, mention.text
       FROM jsonb_to_recordset($2::jsonb) AS mention(user_id text, text text)
       ON CONFLICT (message_id, mentioned_user_id) DO NOTHING`,
      [input.messageId, JSON.stringify(input.mentions)]
    );
  },

  replaceMentions: async (
    input: { messageId: string; mentions: Array<{ userId: string; text: string }> },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query("DELETE FROM chat_message_mentions WHERE message_id = $1", [input.messageId]);
    await communityMessagingQueries.insertMentions(input, db);
  },

  recordMessageEdit: async (
    input: {
      messageId: string;
      channelId: string;
      editorUserId: string;
      previousBody: string;
      previousBodyHash: string;
      replacementBodyHash: string;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `INSERT INTO chat_message_edits (
         message_id,
         channel_id,
         editor_user_id,
         previous_body,
         previous_body_hash,
         replacement_body_hash,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        input.messageId,
        input.channelId,
        input.editorUserId,
        input.previousBody,
        input.previousBodyHash,
        input.replacementBodyHash,
        JSON.stringify(input.metadata ?? {})
      ]
    );
  },

  listMessageEdits: async (messageId: string, db: Queryable = dbPool): Promise<ChatMessageEdit[]> => {
    const result = await db.query<ChatMessageEdit>(
      `SELECT
         edit.id,
         edit.message_id,
         edit.channel_id,
         edit.editor_user_id,
         edit.previous_body,
         edit.metadata,
         edit.edited_at,
         profile.username AS editor_username,
         COALESCE(profile.display_name, app_user.display_name, INITCAP(${safeAccountLabelSql("app_user")})) AS editor_display_name
       FROM chat_message_edits edit
       LEFT JOIN app_users app_user ON app_user.id = edit.editor_user_id
       LEFT JOIN player_profiles profile ON profile.user_id = edit.editor_user_id
       WHERE edit.message_id = $1
       ORDER BY edit.edited_at DESC`,
      [messageId]
    );
    return result.rows;
  },

  updateMessageContent: async (
    input: {
      messageId: string;
      body: string;
      bodyHash: string;
      mentions: JsonRecord[];
      linkPreview: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<ChatMessage> => {
    const result = await db.query<ChatMessage>(
      `UPDATE chat_messages
       SET body = $2,
           body_hash = $3,
           mentions = $4::jsonb,
           link_preview = $5::jsonb,
           edited_at = NOW(),
           edit_count = edit_count + 1,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.messageId, input.body, input.bodyHash, JSON.stringify(input.mentions), JSON.stringify(input.linkPreview)]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Chat message edit failed.");
    return row;
  },

  toggleReaction: async (
    input: { messageId: string; userId: string; reaction: string; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<{ action: "added" | "removed" }> => {
    const deleted = await db.query(
      `DELETE FROM chat_message_reactions
       WHERE message_id = $1 AND user_id = $2 AND reaction = $3`,
      [input.messageId, input.userId, input.reaction]
    );
    if ((deleted.rowCount ?? 0) > 0) return { action: "removed" };

    await db.query(
      `INSERT INTO chat_message_reactions (message_id, user_id, reaction, metadata)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (message_id, user_id, reaction) DO NOTHING`,
      [input.messageId, input.userId, input.reaction, JSON.stringify(input.metadata ?? {})]
    );
    return { action: "added" };
  },

  toggleReactionWithSummary: async (
    input: { messageId: string; userId: string; reaction: string; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<{ action: "added" | "removed"; reactions: ChatMessageReactionSummary[] }> => {
    const result = await db.query<{ action: "added" | "removed"; reactions: ChatMessageReactionSummary[] }>(
      `WITH deleted AS (
         DELETE FROM chat_message_reactions
         WHERE message_id = $1 AND user_id = $2 AND reaction = $3
         RETURNING 1
       ),
       inserted AS (
         INSERT INTO chat_message_reactions (message_id, user_id, reaction, metadata)
         SELECT $1, $2, $3, $4::jsonb
         WHERE NOT EXISTS (SELECT 1 FROM deleted)
         ON CONFLICT (message_id, user_id, reaction) DO NOTHING
         RETURNING 1
       ),
       grouped AS (
         SELECT
           reaction,
           COUNT(*)::int AS count,
           BOOL_OR(user_id = $2) AS reacted_by_me
         FROM chat_message_reactions
         WHERE message_id = $1
         GROUP BY reaction
       )
       SELECT
         CASE
           WHEN EXISTS (SELECT 1 FROM deleted) THEN 'removed'
           WHEN EXISTS (SELECT 1 FROM inserted) THEN 'added'
           ELSE 'added'
         END AS action,
         COALESCE(
           jsonb_agg(
             jsonb_build_object('reaction', reaction, 'count', count, 'reacted_by_me', reacted_by_me)
             ORDER BY count DESC, reaction ASC
           ) FILTER (WHERE reaction IS NOT NULL),
           '[]'::jsonb
         ) AS reactions
       FROM grouped`,
      [input.messageId, input.userId, input.reaction, JSON.stringify(input.metadata ?? {})]
    );
    return result.rows[0] ?? { action: "added", reactions: [] };
  },

  reactToMessageFast: async (
    input: { channelId?: string | null; slug?: string | null; messageId: string; userId: string; reaction: string; metadata?: JsonRecord; operator?: boolean },
    db: Queryable = dbPool
  ): Promise<{ channel: ChatChannelAccess; message: ChatMessage; action: "added" | "removed"; reactions: ChatMessageReactionSummary[] } | null> => {
    const byId = Boolean(input.channelId);
    const result = await db.query<{
      channel: ChatChannelAccess;
      message: ChatMessage;
      action: "added" | "removed";
      reactions: ChatMessageReactionSummary[];
    }>(
      `WITH channel_access AS (
         SELECT
           c.*,
           m.id AS membership_id,
           m.status AS membership_status,
           m.role AS membership_role,
           m.muted_until AS membership_muted_until,
           m.last_read_at AS membership_last_read_at,
         m.last_seen_at AS membership_last_seen_at,
         m.notification_level AS membership_notification_level,
         m.dm_notification_level AS membership_dm_notification_level,
           (m.push_enabled OR m.browser_push_enabled OR m.mobile_push_enabled) AS membership_push_enabled,
           m.browser_push_enabled AS membership_browser_push_enabled,
           m.mobile_push_enabled AS membership_mobile_push_enabled
         FROM chat_channels c
         LEFT JOIN chat_memberships m
           ON m.channel_id = c.id
          AND m.user_id = $2
         WHERE ${byId ? "c.id = $1::uuid" : "c.slug = $1"}
           AND c.status <> 'archived'
           AND (
             $6::boolean
             OR c.visibility = 'public'
             OR c.channel_type IN ('lobby', 'game', 'group')
             OR m.status IN ('active', 'muted')
           )
         LIMIT 1
       ),
       target_message AS (
         SELECT
           msg.*,
           CASE
             WHEN au.status = 'active'
               AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
             THEN pp.username
             ELSE NULL
           END AS sender_username,
           CASE
             WHEN au.status = 'active'
               AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
             THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
             ELSE NULL
           END AS sender_display_name,
           CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
           reply.status AS reply_to_status,
           reply.sender_user_id AS reply_to_sender_user_id,
           COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
           '[]'::jsonb AS reactions,
           pin.pinned_at,
           pin.pinned_by_user_id
         FROM chat_messages msg
         INNER JOIN channel_access channel ON channel.id = msg.channel_id
         LEFT JOIN app_users au ON au.id = msg.sender_user_id
         LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
         LEFT JOIN chat_messages reply
           ON reply.id = msg.reply_to_message_id
         LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
         LEFT JOIN player_profiles reply_profile
           ON reply_profile.user_id = reply.sender_user_id
          AND reply_user.status = 'active'
          AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
         LEFT JOIN chat_pinned_messages pin
           ON pin.message_id = msg.id
          AND pin.channel_id = msg.channel_id
          AND pin.unpinned_at IS NULL
          AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
         WHERE msg.id = $3
           AND msg.status = 'visible'
         LIMIT 1
       ),
       deleted AS (
         DELETE FROM chat_message_reactions
         WHERE message_id = (SELECT id FROM target_message) AND user_id = $2 AND reaction = $4
         RETURNING 1
       ),
       inserted AS (
         INSERT INTO chat_message_reactions (message_id, user_id, reaction, metadata)
         SELECT id, $2, $4, $5::jsonb
         FROM target_message
         WHERE NOT EXISTS (SELECT 1 FROM deleted)
         ON CONFLICT (message_id, user_id, reaction) DO NOTHING
         RETURNING 1
       ),
       grouped AS (
         SELECT
           reaction,
           COUNT(*)::int AS count,
           BOOL_OR(user_id = $2) AS reacted_by_me
         FROM chat_message_reactions
         WHERE message_id = (SELECT id FROM target_message)
         GROUP BY reaction
       )
       SELECT
         (SELECT to_jsonb(channel_access) FROM channel_access) AS channel,
         (SELECT to_jsonb(target_message) FROM target_message) AS message,
         CASE
           WHEN EXISTS (SELECT 1 FROM deleted) THEN 'removed'
           WHEN EXISTS (SELECT 1 FROM inserted) THEN 'added'
           ELSE 'added'
         END AS action,
         COALESCE(
           jsonb_agg(
             jsonb_build_object('reaction', reaction, 'count', count, 'reacted_by_me', reacted_by_me)
             ORDER BY count DESC, reaction ASC
           ) FILTER (WHERE reaction IS NOT NULL),
           '[]'::jsonb
         ) AS reactions
       FROM grouped`,
      [
        byId ? input.channelId : input.slug,
        input.userId,
        input.messageId,
        input.reaction,
        JSON.stringify(input.metadata ?? {}),
        Boolean(input.operator)
      ]
    );
    const row = result.rows[0];
    if (!row?.channel || !row.message) return null;
    return row;
  },

  reactionSummaryForMessage: async (
    messageId: string,
    viewerUserId: string,
    db: Queryable = dbPool
  ): Promise<ChatMessageReactionSummary[]> => {
    const result = await db.query<ChatMessageReactionSummary>(
      `SELECT
         reaction,
         COUNT(*)::int AS count,
         BOOL_OR(user_id = $2) AS reacted_by_me
       FROM chat_message_reactions
       WHERE message_id = $1
       GROUP BY reaction
       ORDER BY count DESC, reaction ASC`,
      [messageId, viewerUserId]
    );
    return result.rows;
  },

  pinMessage: async (
    input: { channelId: string; messageId: string; actorUserId: string; expiresAt: Date; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<ChatPinnedMessage> => {
    const result = await db.query<ChatPinnedMessage>(
      `INSERT INTO chat_pinned_messages (channel_id, message_id, pinned_by_user_id, expires_at, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (channel_id, message_id) WHERE unpinned_at IS NULL DO UPDATE
         SET pinned_by_user_id = EXCLUDED.pinned_by_user_id,
             pinned_at = NOW(),
             expires_at = EXCLUDED.expires_at,
             metadata = chat_pinned_messages.metadata || EXCLUDED.metadata
       RETURNING *`,
      [input.channelId, input.messageId, input.actorUserId, input.expiresAt, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Chat message pin failed.");
    return row;
  },

  unpinMessage: async (
    input: { channelId: string; messageId: string; actorUserId: string },
    db: Queryable = dbPool
  ): Promise<ChatPinnedMessage | null> => {
    const result = await db.query<ChatPinnedMessage>(
      `UPDATE chat_pinned_messages
       SET unpinned_at = NOW(),
           unpinned_by_user_id = $3
       WHERE channel_id = $1
         AND message_id = $2
         AND unpinned_at IS NULL
       RETURNING *`,
      [input.channelId, input.messageId, input.actorUserId]
    );
    return result.rows[0] ?? null;
  },

  findActivePin: async (channelId: string, messageId: string, db: Queryable = dbPool): Promise<ChatPinnedMessage | null> => {
    const result = await db.query<ChatPinnedMessage>(
      `SELECT *
       FROM chat_pinned_messages
       WHERE channel_id = $1
         AND message_id = $2
         AND unpinned_at IS NULL
         AND (expires_at IS NULL OR expires_at > NOW())
       LIMIT 1`,
      [channelId, messageId]
    );
    return result.rows[0] ?? null;
  },

  listPinnedMessages: async (channelId: string, db: Queryable = dbPool): Promise<ChatPinnedMessage[]> => {
    const result = await db.query<ChatPinnedMessage>(
      `SELECT
         pin.*,
         msg.body,
         msg.sender_user_id,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS sender_display_name
       FROM chat_pinned_messages pin
       INNER JOIN chat_messages msg ON msg.id = pin.message_id AND msg.status = 'visible'
       LEFT JOIN app_users au ON au.id = msg.sender_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
       WHERE pin.channel_id = $1
         AND pin.unpinned_at IS NULL
         AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
       ORDER BY pin.pinned_at DESC
       LIMIT 5`,
      [channelId]
    );
    return result.rows;
  },

  markRead: async (
    input: { channelId: string; userId: string; messageId?: string | null },
    db: Queryable = dbPool
  ): Promise<ChatMembership> => {
    const result = await db.query<ChatMembership>(
      `UPDATE chat_memberships
       SET last_read_message_id = COALESCE($3::uuid, last_read_message_id),
           last_read_at = NOW(),
           last_seen_at = NOW(),
           updated_at = NOW()
       WHERE channel_id = $1 AND user_id = $2
       RETURNING *`,
      [input.channelId, input.userId, input.messageId ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat read marker update failed.");
    return row;
  },

  upsertPresence: async (
    input: { channelId: string; userId: string; typingUntil?: Date | null; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<ChatPresence> => {
    const result = await db.query<ChatPresence>(
      `INSERT INTO chat_presence (
         channel_id,
         user_id,
         last_seen_at,
         typing_until,
         metadata
       )
       VALUES ($1, $2, NOW(), $3, $4::jsonb)
       ON CONFLICT (channel_id, user_id) DO UPDATE
         SET last_seen_at = NOW(),
             typing_until = COALESCE(EXCLUDED.typing_until, chat_presence.typing_until),
             metadata = chat_presence.metadata || EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [input.channelId, input.userId, input.typingUntil ?? null, JSON.stringify(input.metadata ?? {})]
    );

    await db.query(
      `UPDATE chat_memberships
       SET last_seen_at = NOW(),
           updated_at = NOW()
       WHERE channel_id = $1 AND user_id = $2`,
      [input.channelId, input.userId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat presence update failed.");
    return row;
  },

  setTyping: async (
    input: { channelId: string; userId: string; typingUntil: Date | null },
    db: Queryable = dbPool
  ): Promise<ChatPresence> => {
    const result = await db.query<ChatPresence>(
      `INSERT INTO chat_presence (
         channel_id,
         user_id,
         last_seen_at,
         typing_until
       )
       VALUES ($1, $2, NOW(), $3)
       ON CONFLICT (channel_id, user_id) DO UPDATE
         SET last_seen_at = NOW(),
             typing_until = EXCLUDED.typing_until,
             updated_at = NOW()
       RETURNING *`,
      [input.channelId, input.userId, input.typingUntil]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat typing update failed.");
    return row;
  },

  listPresence: async (channelId: string, db: Queryable = dbPool): Promise<ChatPresence[]> => {
    const result = await db.query<ChatPresence>(
      `SELECT
         cp.*,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS display_name
       FROM chat_presence cp
       INNER JOIN app_users au ON au.id = cp.user_id
       LEFT JOIN player_profiles pp ON pp.user_id = cp.user_id
       WHERE cp.channel_id = $1
         AND cp.last_seen_at >= NOW() - INTERVAL '5 minutes'
       ORDER BY cp.last_seen_at DESC
       LIMIT 60`,
      [channelId]
    );
    return result.rows;
  },

  presenceCounts: async (
    channelId: string,
    db: Queryable = dbPool
  ): Promise<{ online_count: number; online_user_ids: string[] }> => {
    const result = await db.query<{ online_count: number; online_user_ids: string[] }>(
      `SELECT
         COUNT(*)::int AS online_count,
         COALESCE(array_agg(user_id::text), ARRAY[]::text[]) AS online_user_ids
       FROM chat_presence
       WHERE channel_id = $1
         AND last_seen_at >= NOW() - INTERVAL '90 seconds'`,
      [channelId]
    );
    return result.rows[0] ?? { online_count: 0, online_user_ids: [] };
  },

  updateMessageStatus: async (
    input: { messageId: string; status: Extract<ChatMessageStatus, "hidden" | "deleted">; actorUserId: string },
    db: Queryable = dbPool
  ): Promise<ChatMessage> => {
    const result = await db.query<ChatMessage>(
      `UPDATE chat_messages
       SET status = $2::chat_message_status,
           hidden_by_user_id = CASE WHEN $2::chat_message_status = 'hidden' THEN $3 ELSE hidden_by_user_id END,
           hidden_at = CASE WHEN $2::chat_message_status = 'hidden' THEN NOW() ELSE hidden_at END,
           deleted_by_user_id = CASE WHEN $2::chat_message_status = 'deleted' THEN $3 ELSE deleted_by_user_id END,
           deleted_at = CASE WHEN $2::chat_message_status = 'deleted' THEN NOW() ELSE deleted_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.messageId, input.status, input.actorUserId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat message status update failed.");
    return row;
  },

  unpinMessageForDeletion: async (
    input: { channelId: string; messageId: string; actorUserId: string },
    db: Queryable = dbPool
  ): Promise<void> => {
    await db.query(
      `UPDATE chat_pinned_messages
       SET unpinned_at = NOW(),
           unpinned_by_user_id = $3
       WHERE channel_id = $1
         AND message_id = $2
         AND unpinned_at IS NULL`,
      [input.channelId, input.messageId, input.actorUserId]
    );
  },

  refreshChannelLastMessage: async (channelId: string, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE chat_channels
       SET last_message_id = (
             SELECT msg.id
             FROM chat_messages msg
             WHERE msg.channel_id = $1 AND msg.status = 'visible'
             ORDER BY msg.created_at DESC, msg.id DESC
             LIMIT 1
           ),
           last_message_at = (
             SELECT msg.created_at
             FROM chat_messages msg
             WHERE msg.channel_id = $1 AND msg.status = 'visible'
             ORDER BY msg.created_at DESC, msg.id DESC
             LIMIT 1
           ),
           updated_at = NOW()
       WHERE id = $1`,
      [channelId]
    );
  },

  muteMember: async (
    input: { channelId: string; userId: string; mutedUntil: Date; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<ChatMembership> => {
    const result = await db.query<ChatMembership>(
      `INSERT INTO chat_memberships (channel_id, user_id, status, muted_until, metadata)
       VALUES ($1, $2, 'muted', $3, $4::jsonb)
       ON CONFLICT (channel_id, user_id) DO UPDATE
         SET status = 'muted',
             muted_until = EXCLUDED.muted_until,
             metadata = chat_memberships.metadata || EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [input.channelId, input.userId, input.mutedUntil, JSON.stringify(input.metadata ?? {})]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat member mute failed.");
    return row;
  },

  createModerationEvent: async (
    input: {
      channelId: string;
      messageId?: string | null;
      targetUserId?: string | null;
      actorUserId?: string | null;
      eventType: ChatModerationEventType;
      reason?: string | null;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<ChatModerationEvent> => {
    const result = await db.query<ChatModerationEvent>(
      `INSERT INTO chat_moderation_events (
         channel_id,
         message_id,
         target_user_id,
         actor_user_id,
         event_type,
         reason,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
       RETURNING *`,
      [
        input.channelId,
        input.messageId ?? null,
        input.targetUserId ?? null,
        input.actorUserId ?? null,
        input.eventType,
        input.reason ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat moderation event creation failed.");
    return row;
  },

  isBlockedBetween: async (leftUserId: string, rightUserId: string, db: Queryable = dbPool): Promise<boolean> => {
    const result = await db.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM chat_user_blocks
         WHERE (blocker_user_id = $1 AND blocked_user_id = $2)
            OR (blocker_user_id = $2 AND blocked_user_id = $1)
       )`,
      [leftUserId, rightUserId]
    );
    return Boolean(result.rows[0]?.exists);
  },

  findDmRequestById: async (requestId: string, db: Queryable = dbPool): Promise<ChatDmRequest | null> => {
    const result = await db.query<ChatDmRequest>(
      `SELECT *
       FROM chat_dm_requests
       WHERE id = $1
       LIMIT 1`,
      [requestId]
    );
    return result.rows[0] ?? null;
  },

  createDmRequest: async (
    input: { requesterUserId: string; recipientUserId: string; introMessage?: string | null; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<ChatDmRequest> => {
    const result = await db.query<ChatDmRequest>(
      `INSERT INTO chat_dm_requests (
         requester_user_id,
         recipient_user_id,
         intro_message,
         metadata
       )
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING *`,
      [input.requesterUserId, input.recipientUserId, input.introMessage ?? null, JSON.stringify(input.metadata ?? {})]
    );

    const row = result.rows[0];
    if (!row) throw new Error("DM request creation failed.");
    return row;
  },

  updateDmRequestStatus: async (
    input: { requestId: string; status: Extract<ChatDmRequestStatus, "accepted" | "declined" | "cancelled">; channelId?: string | null },
    db: Queryable = dbPool
  ): Promise<ChatDmRequest> => {
    const result = await db.query<ChatDmRequest>(
      `UPDATE chat_dm_requests
       SET status = $2::chat_dm_request_status,
           channel_id = COALESCE($3::uuid, channel_id),
           responded_at = CASE WHEN $2::chat_dm_request_status IN ('accepted'::chat_dm_request_status, 'declined'::chat_dm_request_status) THEN NOW() ELSE responded_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.requestId, input.status, input.channelId ?? null]
    );

    const row = result.rows[0];
    if (!row) throw new Error("DM request status update failed.");
    return row;
  },

  listDmRequestsForUser: async (userId: string, db: Queryable = dbPool): Promise<ChatDmRequest[]> => {
    const result = await db.query<ChatDmRequest>(
      `SELECT
         r.*,
         requester_profile.username AS requester_username,
         requester_profile.display_name AS requester_display_name,
         recipient_profile.username AS recipient_username,
         recipient_profile.display_name AS recipient_display_name,
         c.slug AS channel_slug,
         c.title AS channel_title
       FROM chat_dm_requests r
       LEFT JOIN player_profiles requester_profile ON requester_profile.user_id = r.requester_user_id
       LEFT JOIN player_profiles recipient_profile ON recipient_profile.user_id = r.recipient_user_id
       LEFT JOIN chat_channels c ON c.id = r.channel_id
       WHERE r.requester_user_id = $1 OR r.recipient_user_id = $1
       ORDER BY
         CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
         r.created_at DESC
       LIMIT 50`,
      [userId]
    );
    return result.rows;
  },

  listDmRequestsForAdmin: async (db: Queryable = dbPool): Promise<ChatDmRequest[]> => {
    const result = await db.query<ChatDmRequest>(
      `SELECT
         r.*,
         requester_profile.username AS requester_username,
         requester_profile.display_name AS requester_display_name,
         recipient_profile.username AS recipient_username,
         recipient_profile.display_name AS recipient_display_name,
         c.slug AS channel_slug,
         c.title AS channel_title
       FROM chat_dm_requests r
       LEFT JOIN player_profiles requester_profile ON requester_profile.user_id = r.requester_user_id
       LEFT JOIN player_profiles recipient_profile ON recipient_profile.user_id = r.recipient_user_id
       LEFT JOIN chat_channels c ON c.id = r.channel_id
       ORDER BY
         CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,
         r.created_at DESC
       LIMIT 50`
    );
    return result.rows;
  },

  blockUser: async (
    input: { blockerUserId: string; blockedUserId: string; reason?: string | null; metadata?: JsonRecord },
    db: Queryable = dbPool
  ): Promise<ChatUserBlock> => {
    const result = await db.query<ChatUserBlock>(
      `INSERT INTO chat_user_blocks (
         blocker_user_id,
         blocked_user_id,
         reason,
         metadata
       )
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (blocker_user_id, blocked_user_id) DO UPDATE
         SET reason = EXCLUDED.reason,
             metadata = chat_user_blocks.metadata || EXCLUDED.metadata,
             created_at = NOW()
       RETURNING *`,
      [input.blockerUserId, input.blockedUserId, input.reason ?? null, JSON.stringify(input.metadata ?? {})]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Chat user block failed.");
    return row;
  },

  unblockUser: async (
    input: { blockerUserId: string; blockedUserId: string },
    db: Queryable = dbPool
  ): Promise<boolean> => {
    const result = await db.query(
      `DELETE FROM chat_user_blocks
       WHERE blocker_user_id = $1
         AND blocked_user_id = $2`,
      [input.blockerUserId, input.blockedUserId]
    );
    return (result.rowCount ?? 0) > 0;
  },

  listBlocksForUser: async (userId: string, db: Queryable = dbPool): Promise<ChatUserBlock[]> => {
    const result = await db.query<ChatUserBlock>(
      `SELECT
         b.*,
         blocker_profile.username AS blocker_username,
         blocker_profile.display_name AS blocker_display_name,
         blocked_profile.username AS blocked_username,
         blocked_profile.display_name AS blocked_display_name
       FROM chat_user_blocks b
       LEFT JOIN player_profiles blocker_profile ON blocker_profile.user_id = b.blocker_user_id
       LEFT JOIN player_profiles blocked_profile ON blocked_profile.user_id = b.blocked_user_id
       WHERE b.blocker_user_id = $1
       ORDER BY b.created_at DESC
       LIMIT 50`,
      [userId]
    );
    return result.rows;
  },

  upsertPushSubscription: async (
    input: { userId: string; endpoint: string; keys: JsonRecord; userAgent?: string | null; enabled?: boolean },
    db: Queryable = dbPool
  ): Promise<ChatPushSubscription> => {
    const result = await db.query<ChatPushSubscription>(
      `INSERT INTO chat_push_subscriptions (user_id, endpoint, keys, user_agent, enabled)
       VALUES ($1, $2, $3::jsonb, $4, COALESCE($5, true))
       ON CONFLICT (user_id, endpoint) DO UPDATE
         SET keys = EXCLUDED.keys,
             user_agent = EXCLUDED.user_agent,
             enabled = EXCLUDED.enabled,
             updated_at = NOW()
       RETURNING *`,
      [input.userId, input.endpoint, JSON.stringify(input.keys), input.userAgent ?? null, input.enabled ?? true]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Chat push subscription upsert failed.");
    return row;
  },

  listPushSubscriptionsForUser: async (userId: string, db: Queryable = dbPool): Promise<ChatPushSubscription[]> => {
    const result = await db.query<ChatPushSubscription>(
      `SELECT *
       FROM chat_push_subscriptions
       WHERE user_id = $1
       ORDER BY enabled DESC, updated_at DESC
       LIMIT 20`,
      [userId]
    );
    return result.rows;
  },

  listPushRecipientsForMessage: async (
    input: { channelId: string; channelType: ChatChannelType; senderUserId: string; mentionedUserIds: string[] },
    db: Queryable = dbPool
  ): Promise<ChatPushRecipient[]> => {
    const result = await db.query<ChatPushRecipient>(
      `SELECT ps.*, membership.user_id AS notification_user_id
       FROM chat_memberships membership
       INNER JOIN chat_push_subscriptions ps
         ON ps.user_id = membership.user_id
        AND ps.enabled = true
       WHERE membership.channel_id = $1
         AND membership.status = 'active'
         AND membership.browser_push_enabled = true
         AND membership.user_id <> $2
         AND (
           CASE WHEN $3 = 'dm'
             THEN membership.dm_notification_level
             ELSE membership.notification_level
           END
         ) <> 'none'
         AND (
           (
             CASE WHEN $3 = 'dm'
               THEN membership.dm_notification_level
               ELSE membership.notification_level
             END
           ) = 'all'
           OR membership.user_id = ANY($4::text[])
         )
       ORDER BY ps.updated_at DESC`,
      [input.channelId, input.senderUserId, input.channelType, input.mentionedUserIds]
    );
    return result.rows;
  },

  listMobilePushRecipientsForMessage: async (
    input: {
      channelId: string;
      channelType: ChatChannelType;
      senderUserId: string;
      mentionedUserIds: string[];
      activeChannelSuppressionSeconds: number;
    },
    db: Queryable = dbPool
  ): Promise<ChatMobilePushRecipient[]> => {
    const result = await db.query<ChatMobilePushRecipient>(
      `SELECT DISTINCT membership.user_id
       FROM chat_memberships membership
       INNER JOIN mobile_push_devices device
         ON device.user_id = membership.user_id
        AND device.enabled = true
       LEFT JOIN chat_presence active_presence
         ON active_presence.channel_id = membership.channel_id
        AND active_presence.user_id = membership.user_id
        AND active_presence.last_seen_at >= NOW() - ($5::int * INTERVAL '1 second')
       WHERE membership.channel_id = $1
         AND membership.status = 'active'
         AND membership.mobile_push_enabled = true
         AND membership.user_id <> $2
         AND active_presence.user_id IS NULL
         AND (
           membership.last_seen_at IS NULL
           OR membership.last_seen_at < NOW() - ($5::int * INTERVAL '1 second')
         )
         AND (
           CASE WHEN $3 = 'dm'
             THEN membership.dm_notification_level
             ELSE membership.notification_level
           END
         ) <> 'none'
         AND (
           (
             CASE WHEN $3 = 'dm'
               THEN membership.dm_notification_level
               ELSE membership.notification_level
             END
           ) = 'all'
           OR membership.user_id = ANY($4::text[])
         )
       ORDER BY membership.user_id`,
      [
        input.channelId,
        input.senderUserId,
        input.channelType,
        input.mentionedUserIds,
        Math.max(0, Math.floor(input.activeChannelSuppressionSeconds))
      ]
    );
    return result.rows;
  },

  disablePushSubscription: async (endpoint: string, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE chat_push_subscriptions
       SET enabled = false,
           updated_at = NOW()
       WHERE endpoint = $1`,
      [endpoint]
    );
  },

  listBlocksForAdmin: async (db: Queryable = dbPool): Promise<ChatUserBlock[]> => {
    const result = await db.query<ChatUserBlock>(
      `SELECT
         b.*,
         blocker_profile.username AS blocker_username,
         blocker_profile.display_name AS blocker_display_name,
         blocked_profile.username AS blocked_username,
         blocked_profile.display_name AS blocked_display_name
       FROM chat_user_blocks b
       LEFT JOIN player_profiles blocker_profile ON blocker_profile.user_id = b.blocker_user_id
       LEFT JOIN player_profiles blocked_profile ON blocked_profile.user_id = b.blocked_user_id
       ORDER BY b.created_at DESC
       LIMIT 50`
    );
    return result.rows;
  },

  listModerationQueue: async (db: Queryable = dbPool): Promise<ChatModerationEvent[]> => {
    const result = await db.query<ChatModerationEvent>(
      `SELECT
         e.*,
         c.slug AS channel_slug,
         c.title AS channel_title,
         msg.body AS message_body,
         msg.status AS message_status,
         CASE
           WHEN sender.status = 'active'
             AND COALESCE(sender.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN sender_profile.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN sender.status = 'active'
             AND COALESCE(sender.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(sender_profile.display_name, sender.display_name, INITCAP(${safeAccountLabelSql("sender")}))
           ELSE NULL
         END AS sender_display_name,
         actor_profile.username AS actor_username,
         actor_profile.display_name AS actor_display_name
       FROM chat_moderation_events e
       INNER JOIN chat_channels c ON c.id = e.channel_id
       LEFT JOIN chat_messages msg ON msg.id = e.message_id
       LEFT JOIN app_users sender ON sender.id = msg.sender_user_id
       LEFT JOIN player_profiles sender_profile ON sender_profile.user_id = msg.sender_user_id
       LEFT JOIN player_profiles actor_profile ON actor_profile.user_id = e.actor_user_id
       WHERE e.event_type = 'message_reported'
          OR e.created_at >= NOW() - INTERVAL '7 days'
       ORDER BY
         CASE e.event_type WHEN 'message_reported' THEN 0 ELSE 1 END,
         e.created_at DESC
       LIMIT 50`
    );
    return result.rows;
  },

  reserveAttachment: async (
    input: { channelId: string; uploaderUserId: string; originalName?: string | null },
    db: Queryable = dbPool
  ): Promise<ChatAttachment> => {
    const result = await db.query<ChatAttachment>(
      `INSERT INTO chat_attachments (channel_id, uploader_user_id, original_name)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [input.channelId, input.uploaderUserId, input.originalName ?? null]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Chat attachment reservation failed.");
    return row;
  },

  completeAttachment: async (
    input: { id: string; channelId: string; uploaderUserId: string; attachmentType: ChatAttachment["attachment_type"]; storageKey: string; mimeType: ChatAttachment["mime_type"]; byteSize: number; width?: number | null; height?: number | null; sha256: string },
    db: Queryable = dbPool
  ): Promise<ChatAttachment | null> => {
    const result = await db.query<ChatAttachment>(
      `UPDATE chat_attachments
       SET status = 'ready',
           attachment_type = $4,
           storage_key = $5,
           mime_type = $6,
           byte_size = $7,
           width = $8,
           height = $9,
           sha256 = $10,
           metadata = metadata || jsonb_build_object(
             'security_scan',
             jsonb_build_object(
               'status', 'pending',
               'provider', 'deferred',
               'required', ($4 = 'document'),
               'checked_at', NULL
             )
           ),
           ready_at = NOW(),
           updated_at = NOW()
       WHERE id = $1 AND channel_id = $2 AND uploader_user_id = $3
         AND status = 'pending' AND expires_at > NOW()
       RETURNING *`,
      [input.id, input.channelId, input.uploaderUserId, input.attachmentType, input.storageKey, input.mimeType, input.byteSize, input.width ?? null, input.height ?? null, input.sha256]
    );
    return result.rows[0] ?? null;
  },

  cancelAttachment: async (id: string, channelId: string, uploaderUserId: string, db: Queryable = dbPool) => {
    const result = await db.query<ChatAttachment>(
      `UPDATE chat_attachments SET status = 'failed', updated_at = NOW()
       WHERE id = $1 AND channel_id = $2 AND uploader_user_id = $3
         AND status IN ('pending', 'ready') AND message_id IS NULL
       RETURNING *`,
      [id, channelId, uploaderUserId]
    );
    return result.rows[0] ?? null;
  },

  findAttachmentById: async (id: string, db: Queryable = dbPool): Promise<ChatAttachment | null> => {
    const result = await db.query<ChatAttachment>(
      `SELECT a.*, pp.username AS uploader_username, COALESCE(pp.display_name, au.display_name) AS uploader_display_name
       FROM chat_attachments a
       LEFT JOIN app_users au ON au.id = a.uploader_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = a.uploader_user_id
       WHERE a.id = $1 LIMIT 1`,
      [id]
    );
    return result.rows[0] ?? null;
  },

  listAttachmentsForMessages: async (messageIds: string[], db: Queryable = dbPool): Promise<ChatAttachment[]> => {
    if (!messageIds.length) return [];
    const result = await db.query<ChatAttachment>(
      `SELECT a.*, pp.username AS uploader_username, COALESCE(pp.display_name, au.display_name) AS uploader_display_name
       FROM chat_attachments a
       LEFT JOIN app_users au ON au.id = a.uploader_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = a.uploader_user_id
       WHERE a.message_id = ANY($1::uuid[]) AND a.status IN ('attached', 'hidden')
       ORDER BY a.created_at ASC`,
      [messageIds]
    );
    return result.rows;
  },

  claimAttachments: async (input: { ids: string[]; channelId: string; uploaderUserId: string; messageId: string }, db: Queryable = dbPool) => {
    if (!input.ids.length) return [];
    const result = await db.query<ChatAttachment>(
      `UPDATE chat_attachments
       SET status = 'attached', message_id = $4, attached_at = NOW(), updated_at = NOW()
       WHERE id = ANY($1::uuid[]) AND channel_id = $2 AND uploader_user_id = $3
         AND status = 'ready' AND message_id IS NULL AND expires_at > NOW()
       RETURNING *`,
      [input.ids, input.channelId, input.uploaderUserId, input.messageId]
    );
    return result.rows;
  },

  listChannelMedia: async (channelId: string, before: string | null, limit: number, db: Queryable = dbPool) => {
    const result = await db.query<ChatAttachment>(
      `SELECT a.*, pp.username AS uploader_username, COALESCE(pp.display_name, au.display_name) AS uploader_display_name
       FROM chat_attachments a
       LEFT JOIN app_users au ON au.id = a.uploader_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = a.uploader_user_id
       WHERE a.channel_id = $1 AND a.status = 'attached'
         AND ($2::timestamptz IS NULL OR a.created_at < $2)
       ORDER BY a.created_at DESC, a.id DESC LIMIT $3`,
      [channelId, before, limit]
    );
    return result.rows;
  },

  moderateAttachment: async (input: { id: string; status: "hidden" | "deleted"; actorUserId: string }, db: Queryable = dbPool) => {
    const result = await db.query<ChatAttachment>(
      `UPDATE chat_attachments
       SET status = $2::chat_attachment_status,
           hidden_at = CASE WHEN $2 = 'hidden' THEN NOW() ELSE hidden_at END,
           hidden_by_user_id = CASE WHEN $2 = 'hidden' THEN $3 ELSE hidden_by_user_id END,
           deleted_at = CASE WHEN $2 = 'deleted' THEN NOW() ELSE deleted_at END,
           deleted_by_user_id = CASE WHEN $2 = 'deleted' THEN $3 ELSE deleted_by_user_id END,
           updated_at = NOW()
       WHERE id = $1 AND status IN ('attached', 'hidden') RETURNING *`,
      [input.id, input.status, input.actorUserId]
    );
    return result.rows[0] ?? null;
  },

  listThreadMessagesForMessage: async (
    channelId: string,
    messageId: string,
    viewerUserId: string,
    db: Queryable = dbPool,
    options?: { cursorCreatedAt?: string | null; cursorId?: string | null; limit?: number | null }
  ): Promise<{ rootId: string | null; messages: ChatMessage[]; hasOlder?: boolean }> => {
    const replyLimit = options?.limit ? options.limit + 2 : null;
    const result = await db.query<ChatMessage & { thread_query_root_id: string }>(
      `WITH target AS (
         SELECT COALESCE(thread_root_message_id, id) AS root_id
         FROM chat_messages
         WHERE channel_id = $1
           AND id = $2
           AND status IN ('visible', 'deleted')
         LIMIT 1
       ),
       selected_messages AS (
         SELECT msg.*
         FROM chat_messages msg
         INNER JOIN target ON TRUE
         WHERE msg.channel_id = $1
           AND msg.status IN ('visible', 'deleted')
           AND (
             $4::int IS NULL
             OR msg.id = target.root_id
             OR (
               msg.thread_root_message_id = target.root_id
               AND (
                 $5::timestamptz IS NULL
                 OR (msg.created_at, msg.id) < ($5::timestamptz, $6::uuid)
               )
             )
           )
         ORDER BY
           CASE WHEN msg.id = target.root_id THEN 0 ELSE 1 END ASC,
           CASE WHEN $4::int IS NULL THEN msg.created_at END ASC,
           CASE WHEN $4::int IS NULL THEN msg.id END ASC,
           CASE WHEN $4::int IS NOT NULL AND msg.id <> target.root_id THEN msg.created_at END DESC,
           CASE WHEN $4::int IS NOT NULL AND msg.id <> target.root_id THEN msg.id END DESC
         LIMIT COALESCE($4::int, 2147483647)
       ),
       reaction_summary AS (
         SELECT
           grouped.message_id,
           jsonb_agg(
             jsonb_build_object(
               'reaction', grouped.reaction,
               'count', grouped.count,
               'reacted_by_me', grouped.reacted_by_me
             )
             ORDER BY grouped.count DESC, grouped.reaction ASC
           ) AS reactions
         FROM (
           SELECT
             message_id,
             reaction,
             COUNT(*)::int AS count,
             BOOL_OR(user_id = $3) AS reacted_by_me
           FROM chat_message_reactions
           WHERE message_id IN (SELECT id FROM selected_messages)
           GROUP BY message_id, reaction
         ) grouped
         GROUP BY grouped.message_id
       ),
       attachments AS (
         SELECT
           attachment.message_id,
           COUNT(*)::int AS attachment_count,
           (jsonb_agg(
             jsonb_build_object(
               'id', attachment.id,
               'attachment_type', attachment.attachment_type,
               'status', attachment.status,
               'mime_type', attachment.mime_type,
               'byte_size', attachment.byte_size,
               'width', attachment.width,
               'height', attachment.height,
               'original_name', attachment.original_name,
               'alt_text', attachment.alt_text,
               'created_at', attachment.created_at
             )
             ORDER BY attachment.created_at ASC, attachment.id ASC
           )->0) AS attachment_preview
         FROM chat_attachments attachment
         WHERE attachment.message_id IN (SELECT id FROM selected_messages)
           AND attachment.status IN ('ready', 'attached')
         GROUP BY attachment.message_id
       ),
       thread_counts AS (
         SELECT thread_root_message_id AS message_id, COUNT(*)::int AS thread_reply_count
         FROM chat_messages
         WHERE thread_root_message_id IN (SELECT id FROM selected_messages)
           AND status IN ('visible', 'deleted')
         GROUP BY thread_root_message_id
       ),
       bookmarks AS (
         SELECT message_id
         FROM chat_message_bookmarks
         WHERE user_id = $3
           AND message_id IN (SELECT id FROM selected_messages)
       ),
       latest_polls AS (
         SELECT DISTINCT ON (p.message_id)
           p.message_id,
           jsonb_build_object(
             'message_id', p.message_id,
             'id', p.id,
             'channel_id', p.channel_id,
             'question', p.question,
             'allow_multiple', p.allow_multiple,
             'status', p.status,
             'closes_at', p.closes_at,
             'closed_at', p.closed_at,
             'created_at', p.created_at,
             'updated_at', p.updated_at,
             'total_votes', COALESCE(v.total_votes, 0)::int
           ) AS poll_summary
         FROM chat_polls p
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS total_votes
           FROM chat_poll_votes pv
           WHERE pv.poll_id = p.id
         ) v ON TRUE
         WHERE p.message_id IN (SELECT id FROM selected_messages)
         ORDER BY p.message_id, p.created_at DESC
       )
       SELECT
         target.root_id AS thread_query_root_id,
         msg.*,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS sender_display_name,
         CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
         reply.status AS reply_to_status,
         reply.sender_user_id AS reply_to_sender_user_id,
         COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
         COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
         COALESCE(attachments.attachment_count, 0)::int AS attachment_count,
         attachments.attachment_preview,
         COALESCE(thread_counts.thread_reply_count, 0)::int AS thread_reply_count,
         (bookmarks.message_id IS NOT NULL) AS bookmarked_by_me,
         latest_polls.poll_summary,
         pin.pinned_at,
         pin.pinned_by_user_id
       FROM selected_messages msg
       LEFT JOIN app_users au ON au.id = msg.sender_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
       LEFT JOIN chat_messages reply
         ON reply.id = msg.reply_to_message_id
       LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
       LEFT JOIN player_profiles reply_profile
         ON reply_profile.user_id = reply.sender_user_id
        AND reply_user.status = 'active'
        AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN reaction_summary ON reaction_summary.message_id = msg.id
       LEFT JOIN attachments ON attachments.message_id = msg.id
       LEFT JOIN thread_counts ON thread_counts.message_id = msg.id
       LEFT JOIN bookmarks ON bookmarks.message_id = msg.id
       LEFT JOIN latest_polls ON latest_polls.message_id = msg.id
       LEFT JOIN chat_pinned_messages pin
         ON pin.message_id = msg.id
        AND pin.channel_id = msg.channel_id
        AND pin.unpinned_at IS NULL
        AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
       INNER JOIN target ON TRUE
       ORDER BY msg.created_at ASC, msg.id ASC`,
      [channelId, messageId, viewerUserId, replyLimit, options?.cursorCreatedAt ?? null, options?.cursorId ?? null]
    );
    const rootId = result.rows[0]?.thread_query_root_id ?? null;
    const messages = result.rows.map(({ thread_query_root_id: _rootId, ...message }) => message);
    if (!options?.limit) return { rootId, messages };
    const replyMessages = messages.filter((message) => message.thread_root_message_id === rootId);
    const hasOlder = replyMessages.length > options.limit;
    if (!hasOlder) return { rootId, messages, hasOlder };
    const visibleReplyIds = new Set(replyMessages.slice(-options.limit).map((message) => message.id));
    return {
      rootId,
      messages: messages.filter((message) => message.id === rootId || visibleReplyIds.has(message.id)),
      hasOlder
    };
  },

  listThreadMessages: async (channelId: string, rootMessageId: string, viewerUserId: string, db: Queryable = dbPool) => {
    const result = await db.query<ChatMessage>(
      `SELECT
         msg.*,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN pp.username
           ELSE NULL
         END AS sender_username,
         CASE
           WHEN au.status = 'active'
             AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")}))
           ELSE NULL
         END AS sender_display_name,
         CASE WHEN reply.status = 'deleted' THEN 'This message was deleted.' ELSE reply.body END AS reply_to_body,
         reply.status AS reply_to_status,
         reply.sender_user_id AS reply_to_sender_user_id,
         COALESCE(reply_profile.display_name, reply_profile.username, reply_user.display_name, INITCAP(${safeAccountLabelSql("reply_user")}), CASE WHEN reply.id IS NULL THEN NULL ELSE 'Skillsroom player' END) AS reply_to_sender_label,
         COALESCE(reaction_summary.reactions, '[]'::jsonb) AS reactions,
         pin.pinned_at,
         pin.pinned_by_user_id
       FROM chat_messages msg
       LEFT JOIN app_users au ON au.id = msg.sender_user_id
       LEFT JOIN player_profiles pp ON pp.user_id = msg.sender_user_id
       LEFT JOIN chat_messages reply
         ON reply.id = msg.reply_to_message_id
       LEFT JOIN app_users reply_user ON reply_user.id = reply.sender_user_id
       LEFT JOIN player_profiles reply_profile
         ON reply_profile.user_id = reply.sender_user_id
        AND reply_user.status = 'active'
        AND COALESCE(reply_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(
           jsonb_build_object(
             'reaction', grouped.reaction,
             'count', grouped.count,
             'reacted_by_me', grouped.reacted_by_me
           )
           ORDER BY grouped.count DESC, grouped.reaction ASC
         ) AS reactions
         FROM (
           SELECT
             reaction,
             COUNT(*)::int AS count,
             BOOL_OR(user_id = $3) AS reacted_by_me
           FROM chat_message_reactions
           WHERE message_id = msg.id
           GROUP BY reaction
         ) grouped
       ) reaction_summary ON TRUE
       LEFT JOIN chat_pinned_messages pin
         ON pin.message_id = msg.id
        AND pin.channel_id = msg.channel_id
        AND pin.unpinned_at IS NULL
        AND (pin.expires_at IS NULL OR pin.expires_at > NOW())
       WHERE msg.channel_id = $1
         AND msg.status IN ('visible', 'deleted')
         AND (msg.id = $2 OR msg.thread_root_message_id = $2)
       ORDER BY msg.created_at ASC, msg.id ASC`,
      [channelId, rootMessageId, viewerUserId]
    );
    return result.rows;
  },

  threadReplyCounts: async (messageIds: string[], db: Queryable = dbPool) => {
    if (!messageIds.length) return new Map<string, number>();
    const result = await db.query<{ root_id: string; count: number }>(
      `SELECT thread_root_message_id AS root_id, COUNT(*)::int AS count
       FROM chat_messages
       WHERE thread_root_message_id = ANY($1::uuid[]) AND status IN ('visible', 'deleted')
       GROUP BY thread_root_message_id`,
      [messageIds]
    );
    return new Map(result.rows.map((row) => [row.root_id, row.count]));
  },

  messageListSummariesForMessages: async (messageIds: string[], viewerUserId?: string | null, db: Queryable = dbPool) => {
    if (!messageIds.length) return new Map<string, ChatMessageListSummary>();
    const result = await db.query<ChatMessageListSummary>(
      `WITH ids AS (
         SELECT unnest($1::uuid[]) AS id
       )
       SELECT
         ids.id AS message_id,
         COALESCE(attachments.attachment_count, 0)::int AS attachment_count,
         attachments.attachment_preview,
         COALESCE(thread_counts.thread_reply_count, 0)::int AS thread_reply_count,
         (bookmark.message_id IS NOT NULL) AS bookmarked_by_me,
         COALESCE(reactions.reactions, '[]'::jsonb) AS reactions,
         poll.poll_summary
       FROM ids
       LEFT JOIN LATERAL (
         SELECT
           COUNT(*)::int AS attachment_count,
           (jsonb_agg(
             jsonb_build_object(
               'id', attachment.id,
               'attachment_type', attachment.attachment_type,
               'status', attachment.status,
               'mime_type', attachment.mime_type,
               'byte_size', attachment.byte_size,
               'width', attachment.width,
               'height', attachment.height,
               'original_name', attachment.original_name,
               'alt_text', attachment.alt_text,
               'created_at', attachment.created_at
             )
             ORDER BY attachment.created_at ASC, attachment.id ASC
           )->0) AS attachment_preview
         FROM chat_attachments attachment
         WHERE attachment.message_id = ids.id
           AND attachment.status IN ('ready', 'attached')
       ) attachments ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS thread_reply_count
         FROM chat_messages reply
         WHERE reply.thread_root_message_id = ids.id
           AND reply.status IN ('visible', 'deleted')
       ) thread_counts ON TRUE
       LEFT JOIN chat_message_bookmarks bookmark
         ON bookmark.user_id = $2
        AND bookmark.message_id = ids.id
       LEFT JOIN LATERAL (
         SELECT jsonb_agg(
           jsonb_build_object(
             'reaction', grouped.reaction,
             'count', grouped.count,
             'reacted_by_me', grouped.reacted_by_me
           )
           ORDER BY grouped.count DESC, grouped.reaction ASC
         ) AS reactions
         FROM (
           SELECT
             reaction,
             COUNT(*)::int AS count,
             BOOL_OR(user_id = $2) AS reacted_by_me
           FROM chat_message_reactions
           WHERE message_id = ids.id
           GROUP BY reaction
         ) grouped
       ) reactions ON TRUE
       LEFT JOIN LATERAL (
         SELECT jsonb_build_object(
           'message_id', p.message_id,
           'id', p.id,
           'channel_id', p.channel_id,
           'question', p.question,
           'allow_multiple', p.allow_multiple,
           'status', p.status,
           'closes_at', p.closes_at,
           'closed_at', p.closed_at,
           'created_at', p.created_at,
           'updated_at', p.updated_at,
           'total_votes', COALESCE(v.total_votes, 0)::int
         ) AS poll_summary
         FROM chat_polls p
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS total_votes
           FROM chat_poll_votes pv
           WHERE pv.poll_id = p.id
         ) v ON TRUE
         WHERE p.message_id = ids.id
         ORDER BY p.created_at DESC
         LIMIT 1
       ) poll ON TRUE`,
      [messageIds, viewerUserId ?? null]
    );
    return new Map(result.rows.map((row) => [row.message_id, row]));
  },

  attachmentSummariesForMessages: async (messageIds: string[], db: Queryable = dbPool) => {
    if (!messageIds.length) return new Map<string, { attachment_count: number; attachment_preview: JsonRecord | null }>();
    const result = await db.query<{ message_id: string; attachment_count: number; attachment_preview: JsonRecord | null }>(
      `SELECT
         message_id,
         COUNT(*)::int AS attachment_count,
         (jsonb_agg(
           jsonb_build_object(
             'id', id,
             'attachment_type', attachment_type,
             'status', status,
             'mime_type', mime_type,
             'byte_size', byte_size,
             'width', width,
             'height', height,
             'original_name', original_name,
             'alt_text', alt_text,
             'created_at', created_at
           )
           ORDER BY created_at ASC, id ASC
         )->0) AS attachment_preview
       FROM chat_attachments
       WHERE message_id = ANY($1::uuid[])
         AND status IN ('ready', 'attached')
       GROUP BY message_id`,
      [messageIds]
    );
    return new Map(result.rows.map((row) => [row.message_id, row]));
  },

  pollSummariesForMessages: async (messageIds: string[], db: Queryable = dbPool) => {
    if (!messageIds.length) return new Map<string, JsonRecord>();
    const result = await db.query<JsonRecord & { message_id: string }>(
      `SELECT
         p.message_id,
         p.id,
         p.channel_id,
         p.question,
         p.allow_multiple,
         p.status,
         p.closes_at,
         p.closed_at,
         p.created_at,
         p.updated_at,
         COALESCE(v.total_votes, 0)::int AS total_votes
       FROM chat_polls p
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS total_votes
         FROM chat_poll_votes pv
         WHERE pv.poll_id = p.id
       ) v ON TRUE
       WHERE p.message_id = ANY($1::uuid[])`,
      [messageIds]
    );
    return new Map(result.rows.map((row) => [row.message_id, row]));
  },
  toggleBookmark: async (input: { userId: string; messageId: string; channelId: string }, db: Queryable = dbPool) => {
    const deleted = await db.query(`DELETE FROM chat_message_bookmarks WHERE user_id = $1 AND message_id = $2`, [input.userId, input.messageId]);
    if ((deleted.rowCount ?? 0) > 0) return { bookmarked: false };
    await db.query(
      `INSERT INTO chat_message_bookmarks (user_id, message_id, channel_id)
       VALUES ($1, $2, $3) ON CONFLICT (user_id, message_id) DO NOTHING`,
      [input.userId, input.messageId, input.channelId]
    );
    return { bookmarked: true };
  },

  bookmarkedMessageIds: async (userId: string, messageIds: string[], db: Queryable = dbPool) => {
    if (!messageIds.length) return new Set<string>();
    const result = await db.query<{ message_id: string }>(
      `SELECT message_id FROM chat_message_bookmarks WHERE user_id = $1 AND message_id = ANY($2::uuid[])`,
      [userId, messageIds]
    );
    return new Set(result.rows.map((row) => row.message_id));
  },

  reactionMembershipForMessages: async (userId: string, messageIds: string[], db: Queryable = dbPool) => {
    if (!messageIds.length) return new Map<string, Set<string>>();
    const result = await db.query<{ message_id: string; reaction: string }>(
      `SELECT message_id, reaction
       FROM chat_message_reactions
       WHERE user_id = $1
         AND message_id = ANY($2::uuid[])`,
      [userId, messageIds]
    );
    const byMessage = new Map<string, Set<string>>();
    for (const row of result.rows) {
      const reactions = byMessage.get(row.message_id) ?? new Set<string>();
      reactions.add(row.reaction);
      byMessage.set(row.message_id, reactions);
    }
    return byMessage;
  },

  listBookmarks: async (userId: string, limit: number, db: Queryable = dbPool) => {
    const result = await db.query<{ message_id: string; channel_slug: string; channel_title: string; bookmarked_at: string }>(
      `SELECT b.message_id, c.slug AS channel_slug, c.title AS channel_title, b.created_at AS bookmarked_at
       FROM chat_message_bookmarks b
       INNER JOIN chat_channels c ON c.id = b.channel_id
       INNER JOIN chat_messages m ON m.id = b.message_id
       WHERE b.user_id = $1 AND m.status IN ('visible', 'deleted')
       ORDER BY b.created_at DESC LIMIT $2`,
      [userId, limit]
    );
    return result.rows;
  },

  listReactionMembers: async (messageId: string, db: Queryable = dbPool): Promise<ChatReactionMember[]> => {
    const result = await db.query<ChatReactionMember>(
      `SELECT r.user_id, r.reaction, r.created_at,
              CASE WHEN au.status = 'active' THEN pp.username ELSE NULL END AS username,
              CASE WHEN au.status = 'active' THEN COALESCE(pp.display_name, au.display_name, INITCAP(${safeAccountLabelSql("au")})) ELSE NULL END AS display_name
       FROM chat_message_reactions r
       INNER JOIN app_users au ON au.id = r.user_id
       LEFT JOIN player_profiles pp ON pp.user_id = r.user_id
       WHERE r.message_id = $1
       ORDER BY r.reaction ASC, r.created_at ASC`,
      [messageId]
    );
    return result.rows;
  },

  searchMentionUsers: async (query: string, limit: number, db: Queryable = dbPool) => {
    const result = await db.query<{ user_id: string; username: string; display_name: string | null }>(
      `SELECT pp.user_id, pp.username, COALESCE(pp.display_name, au.display_name) AS display_name
       FROM player_profiles pp
       INNER JOIN app_users au ON au.id = pp.user_id
       WHERE au.status = 'active'
         AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
         AND pp.username IS NOT NULL
         AND (pp.username ILIKE $1 || '%' OR pp.display_name ILIKE '%' || $1 || '%')
       ORDER BY CASE WHEN pp.username ILIKE $1 || '%' THEN 0 ELSE 1 END, pp.username ASC
       LIMIT $2`,
      [query, limit]
    );
    return result.rows;
  },

  createPoll: async (input: { channelId: string; messageId: string; creatorUserId: string; question: string; options: string[]; allowMultiple: boolean; closesAt?: Date | null }, db: Queryable = dbPool) => {
    const pollResult = await db.query<ChatPoll>(
      `INSERT INTO chat_polls (channel_id, message_id, created_by_user_id, question, allow_multiple, closes_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [input.channelId, input.messageId, input.creatorUserId, input.question, input.allowMultiple, input.closesAt ?? null]
    );
    const poll = pollResult.rows[0];
    if (!poll) throw new Error("Chat poll creation failed.");
    for (const [index, label] of input.options.entries()) {
      await db.query(`INSERT INTO chat_poll_options (poll_id, option_order, label) VALUES ($1, $2, $3)`, [poll.id, index, label]);
    }
    return poll;
  },

  listPollsForMessages: async (messageIds: string[], viewerUserId: string, db: Queryable = dbPool): Promise<ChatPoll[]> => {
    if (!messageIds.length) return [];
    const polls = await db.query<ChatPoll>(
      `SELECT p.*, COALESCE(v.total_votes, 0)::int AS total_votes
       FROM chat_polls p
       LEFT JOIN LATERAL (SELECT COUNT(*)::int AS total_votes FROM chat_poll_votes pv WHERE pv.poll_id = p.id) v ON TRUE
       WHERE p.message_id = ANY($1::uuid[])`,
      [messageIds]
    );

    const pollIds = polls.rows.map((poll) => poll.id);
    if (pollIds.length) {
      const options = await db.query<ChatPollOption>(
        `SELECT
           o.*,
           COUNT(v.user_id)::int AS vote_count,
           COALESCE(BOOL_OR(v.user_id = $2), FALSE) AS voted_by_me
         FROM chat_poll_options o
         LEFT JOIN chat_poll_votes v
           ON v.poll_id = o.poll_id
          AND v.option_id = o.id
         WHERE o.poll_id = ANY($1::uuid[])
         GROUP BY o.id
         ORDER BY o.poll_id ASC, o.option_order ASC`,
        [pollIds, viewerUserId]
      );
      const optionsByPoll = new Map<string, ChatPollOption[]>();
      for (const option of options.rows) {
        optionsByPoll.set(option.poll_id, [...(optionsByPoll.get(option.poll_id) ?? []), option]);
      }
      for (const poll of polls.rows) {
        poll.options = optionsByPoll.get(poll.id) ?? [];
      }
    }
    return polls.rows;
  },

  votePoll: async (input: { pollId: string; optionIds: string[]; userId: string; allowMultiple: boolean }, db: Queryable = dbPool) => {
    await db.query(`DELETE FROM chat_poll_votes WHERE poll_id = $1 AND user_id = $2`, [input.pollId, input.userId]);
    for (const optionId of input.optionIds) {
      await db.query(
        `INSERT INTO chat_poll_votes (poll_id, option_id, user_id)
         SELECT $1, o.id, $3 FROM chat_poll_options o WHERE o.id = $2 AND o.poll_id = $1
         ON CONFLICT DO NOTHING`,
        [input.pollId, optionId, input.userId]
      );
      if (!input.allowMultiple) break;
    }
  },

  findPollByMessageId: async (messageId: string, db: Queryable = dbPool): Promise<ChatPoll | null> => {
    const result = await db.query<ChatPoll>(`SELECT * FROM chat_polls WHERE message_id = $1 LIMIT 1`, [messageId]);
    return result.rows[0] ?? null;
  },

  createScheduledAnnouncement: async (input: { channelId: string; creatorUserId: string; body: string; scheduledFor: Date; metadata?: JsonRecord }, db: Queryable = dbPool) => {
    const result = await db.query<ScheduledChatAnnouncement>(
      `INSERT INTO scheduled_chat_announcements (channel_id, created_by_user_id, body, scheduled_for, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING *`,
      [input.channelId, input.creatorUserId, input.body, input.scheduledFor, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Scheduled chat announcement creation failed.");
    return row;
  },

  listScheduledAnnouncements: async (channelId: string, db: Queryable = dbPool) => {
    const result = await db.query<ScheduledChatAnnouncement>(
      `SELECT * FROM scheduled_chat_announcements WHERE channel_id = $1 AND status IN ('scheduled', 'publishing') ORDER BY scheduled_for ASC`,
      [channelId]
    );
    return result.rows;
  },

  cancelScheduledAnnouncement: async (id: string, channelId: string, db: Queryable = dbPool) => {
    const result = await db.query<ScheduledChatAnnouncement>(
      `UPDATE scheduled_chat_announcements SET status = 'cancelled', cancelled_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND channel_id = $2 AND status = 'scheduled' RETURNING *`,
      [id, channelId]
    );
    return result.rows[0] ?? null;
  },

  claimDueScheduledAnnouncements: async (limit: number, db: Queryable = dbPool) => {
    const result = await db.query<ScheduledChatAnnouncement>(
      `WITH due AS (
         SELECT id FROM scheduled_chat_announcements
         WHERE status = 'scheduled' AND scheduled_for <= NOW()
         ORDER BY scheduled_for ASC FOR UPDATE SKIP LOCKED LIMIT $1
       )
       UPDATE scheduled_chat_announcements a SET status = 'publishing', claimed_at = NOW(), updated_at = NOW()
       FROM due WHERE a.id = due.id RETURNING a.*`,
      [limit]
    );
    return result.rows;
  },

  completeScheduledAnnouncement: async (id: string, messageId: string, db: Queryable = dbPool) => {
    await db.query(
      `UPDATE scheduled_chat_announcements SET status = 'published', published_message_id = $2, published_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [id, messageId]
    );
  },

  failScheduledAnnouncement: async (id: string, reason: string, db: Queryable = dbPool) => {
    await db.query(
      `UPDATE scheduled_chat_announcements SET status = 'failed', failure_reason = $2, updated_at = NOW() WHERE id = $1`,
      [id, reason.slice(0, 500)]
    );
  }
};
