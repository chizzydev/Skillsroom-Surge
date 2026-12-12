import { dbPool } from "../../config/db.js";
import type {
  ActivityFeedItem,
  ActivityFeedVisibility,
  NotificationPreference,
  NotificationStatus,
  MobilePushDevice,
  MobilePushOutboxItem,
  RoomInvite,
  RoomInviteStatus,
  UserNotification
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type CommunityLeaderboardFilters = {
  gameSlug?: string;
  city?: string;
  campus?: string;
  region?: string;
  limit?: number;
};

export type CommunityLeaderboardRow = {
  user_id: string;
  username: string;
  display_name: string | null;
  region: string;
  city: string | null;
  campus: string | null;
  primary_game_slug: string | null;
  primary_game_name: string | null;
  primary_game_handle: string | null;
  reputation_score: number;
  leaderboard_score: number;
  rank: number;
  completed_matches: number;
  wins: number;
  losses: number;
  disputes_lost: number;
  no_shows: number;
  completed_tournaments: number;
  tournament_wins: number;
  podium_finishes: number;
};

export type CommunityPlayerRecentResult = {
  match_room_id: string;
  room_code: string;
  title: string | null;
  game_name: string | null;
  result: "win" | "loss";
  opponent_label: string;
  completed_at: string;
};

export type CommunityPlayerTournamentPlacement = {
  tournament_id: string;
  slug: string;
  title: string;
  game_name: string | null;
  rank: number | null;
  points: string;
  record: string;
  completed_at: string | null;
};

export type CommunityLeaderboardSummary = {
  ranked_players: number;
  completed_matches: number;
  completed_tournaments: number;
  tournament_wins: number;
  podium_finishes: number;
  active_games: number;
  active_cities: number;
  active_campuses: number;
};

export type CommunityLeaderboardResponse = {
  filters: CommunityLeaderboardFilters;
  summary: CommunityLeaderboardSummary;
  leaderboard: CommunityLeaderboardRow[];
};

export type CommunityTournamentHighlightCard = {
  tournament_id: string;
  tournament_slug: string;
  title: string;
  status: string;
  format: string;
  entry_type: string;
  game_slug: string;
  game_name: string;
  currency: string;
  projected_prize_minor: number;
  registered_entry_count: number;
  completed_match_count: number;
  champion_entry_id: string | null;
  champion_entry_name: string | null;
  champion_user_id: string | null;
  champion_username: string | null;
  champion_display_name: string | null;
  runner_up_entry_name: string | null;
  starts_at: string | null;
  ends_at: string | null;
};

export type CommunityHighlightsResponse = {
  tournament_highlights: CommunityTournamentHighlightCard[];
};

export type CommunitySocialProofMetrics = {
  as_of: string;
  rooms_created: number;
  matches_completed: number;
  tournaments_hosted: number;
  winners_crowned: number;
  disputes_resolved: number;
  players_registered: number;
  clans_created: number;
  entries_checked_in: number;
  prize_reservations_count: number;
  prize_reservations_minor: number;
  payout_queue_count: number;
  payout_queue_minor: number;
  refund_queue_count: number;
  refund_queue_minor: number;
  verified_payout_metrics_enabled: boolean;
  verified_payouts_completed_count: number | null;
  verified_payouts_completed_minor: number | null;
};

function leaderboardSummary(rows: CommunityLeaderboardRow[]): CommunityLeaderboardSummary {
  return {
    ranked_players: rows.length,
    completed_matches: rows.reduce((sum, row) => sum + row.completed_matches, 0),
    completed_tournaments: rows.reduce((sum, row) => sum + row.completed_tournaments, 0),
    tournament_wins: rows.reduce((sum, row) => sum + row.tournament_wins, 0),
    podium_finishes: rows.reduce((sum, row) => sum + row.podium_finishes, 0),
    active_games: new Set(rows.map((row) => row.primary_game_slug).filter(Boolean)).size,
    active_cities: new Set(rows.map((row) => row.city?.toLowerCase()).filter(Boolean)).size,
    active_campuses: new Set(rows.map((row) => row.campus?.toLowerCase()).filter(Boolean)).size
  };
}

export const communityQueries = {
  createNotification: async (
    input: {
      userId: string;
      actorUserId?: string;
      title: string;
      body: string;
      actionUrl?: string;
      notificationType: string;
      matchRoomId?: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<UserNotification> => {
    const result = await db.query<UserNotification>(
      `INSERT INTO user_notifications (
         user_id,
         actor_user_id,
         title,
         body,
         action_url,
         notification_type,
         match_room_id,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING *`,
      [
        input.userId,
        input.actorUserId ?? null,
        input.title,
        input.body,
        input.actionUrl ?? null,
        input.notificationType,
        input.matchRoomId ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Notification creation failed.");
    await db.query(
      `INSERT INTO mobile_push_outbox (notification_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (notification_id, user_id) DO NOTHING`,
      [row.id, row.user_id]
    );
    return row;
  },

  upsertMobilePushDevice: async (
    userId: string,
    input: {
      pushToken: string;
      platform: "android" | "ios";
      deviceId?: string | null;
      installationId?: string | null;
      appVersion?: string | null;
      enabled?: boolean;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<MobilePushDevice> => {
    const result = await db.query<MobilePushDevice>(
      `INSERT INTO mobile_push_devices (
         user_id,
         provider,
         push_token,
         platform,
         device_id,
         installation_id,
         app_version,
         enabled,
         disabled_at,
         metadata
       )
       VALUES ($1, 'expo', $2, $3, $4, $5, $6, $7, CASE WHEN $7 = true THEN NULL ELSE NOW() END, $8::jsonb)
       ON CONFLICT (provider, push_token) DO UPDATE
         SET user_id = EXCLUDED.user_id,
             platform = EXCLUDED.platform,
             device_id = EXCLUDED.device_id,
             installation_id = EXCLUDED.installation_id,
             app_version = EXCLUDED.app_version,
             enabled = EXCLUDED.enabled,
             disabled_at = CASE WHEN EXCLUDED.enabled = true THEN NULL ELSE COALESCE(mobile_push_devices.disabled_at, NOW()) END,
             last_registered_at = NOW(),
             metadata = EXCLUDED.metadata,
             updated_at = NOW()
       RETURNING *`,
      [
        userId,
        input.pushToken,
        input.platform,
        input.deviceId ?? null,
        input.installationId ?? null,
        input.appVersion ?? null,
        input.enabled ?? true,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Mobile push device registration failed.");
    return row;
  },

  disableMobilePushDevice: async (userId: string, pushToken: string, db: Queryable = dbPool): Promise<MobilePushDevice | null> => {
    const result = await db.query<MobilePushDevice>(
      `UPDATE mobile_push_devices
       SET enabled = false,
           disabled_at = COALESCE(disabled_at, NOW()),
           updated_at = NOW()
       WHERE user_id = $1
         AND provider = 'expo'
         AND push_token = $2
       RETURNING *`,
      [userId, pushToken]
    );
    return result.rows[0] ?? null;
  },

  disableMobilePushToken: async (pushToken: string, db: Queryable = dbPool): Promise<number> => {
    const result = await db.query(
      `UPDATE mobile_push_devices
       SET enabled = false,
           disabled_at = COALESCE(disabled_at, NOW()),
           updated_at = NOW()
       WHERE provider = 'expo'
         AND push_token = $1
         AND enabled = true`,
      [pushToken]
    );
    return result.rowCount ?? 0;
  },

  listMobilePushDevicesForUser: async (userId: string, db: Queryable = dbPool): Promise<MobilePushDevice[]> => {
    const result = await db.query<MobilePushDevice>(
      `SELECT *
       FROM mobile_push_devices
       WHERE user_id = $1
         AND enabled = true
       ORDER BY updated_at DESC
       LIMIT 20`,
      [userId]
    );
    return result.rows;
  },

  listDueMobilePushOutbox: async (limit = 50, db: Queryable = dbPool): Promise<MobilePushOutboxItem[]> => {
    const result = await db.query<MobilePushOutboxItem>(
      `WITH due AS (
         SELECT id
         FROM mobile_push_outbox
         WHERE (status IN ('queued', 'failed') OR (status='sending' AND lease_until<NOW()))
           AND next_attempt_at <= NOW()
           AND attempt_count < 5
         ORDER BY created_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       ),
       claimed AS (
         UPDATE mobile_push_outbox outbox
         SET status = 'sending',
             lease_id = gen_random_uuid(),
             lease_until = NOW()+INTERVAL '2 minutes',
             attempt_count = outbox.attempt_count + 1,
             last_attempt_at = NOW(),
             updated_at = NOW()
         FROM due
         WHERE outbox.id = due.id
         RETURNING outbox.*
       )
       SELECT
         claimed.*,
         notification.title,
         notification.body,
         notification.action_url,
         notification.notification_type,
         notification.match_room_id,
         notification.metadata AS notification_metadata
       FROM claimed
       INNER JOIN user_notifications notification ON notification.id = claimed.notification_id`,
      [limit]
    );
    return result.rows;
  },

  markMobilePushOutboxDelivered: async (outboxId: string, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE mobile_push_outbox
       SET status = 'delivered',
           delivered_at = NOW(),
           updated_at = NOW(),
           last_error = NULL
       WHERE id = $1`,
      [outboxId]
    );
  },

  markMobilePushOutboxCancelled: async (outboxId: string, reason: string, db: Queryable = dbPool): Promise<void> => {
    await db.query(
      `UPDATE mobile_push_outbox
       SET status = 'cancelled',
           updated_at = NOW(),
           last_error = $2
       WHERE id = $1`,
      [outboxId, reason.slice(0, 500)]
    );
  },

  markMobilePushOutboxFailed: async (outboxId: string, reason: string, attemptCount: number, db: Queryable = dbPool): Promise<void> => {
    const finalFailure = attemptCount >= 5;
    const delayMinutes = Math.min(30, Math.max(1, 2 ** Math.max(0, attemptCount - 1)));
    await db.query(
      `UPDATE mobile_push_outbox
       SET status = $2,
           next_attempt_at = CASE WHEN $2 = 'failed' THEN NOW() + ($3::text || ' minutes')::interval ELSE next_attempt_at END,
           updated_at = NOW(),
           last_error = $4
       WHERE id = $1`,
      [outboxId, finalFailure ? "cancelled" : "failed", delayMinutes, reason.slice(0, 500)]
    );
  },

  listNotifications: async (
    userId: string,
    status?: NotificationStatus,
    db: Queryable = dbPool
  ): Promise<UserNotification[]> => {
    const result = await db.query<UserNotification>(
      `SELECT * FROM user_notifications
       WHERE user_id = $1
         AND ($2::notification_status IS NULL OR status = $2)
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId, status ?? null]
    );
    return result.rows;
  },

  countNotifications: async (
    userId: string,
    status?: NotificationStatus,
    db: Queryable = dbPool
  ): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM user_notifications
       WHERE user_id = $1
         AND ($2::notification_status IS NULL OR status = $2)`,
      [userId, status ?? null]
    );
    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  },

  markNotificationRead: async (notificationId: string, userId: string, db: Queryable = dbPool): Promise<UserNotification> => {
    const result = await db.query<UserNotification>(
      `UPDATE user_notifications
       SET status = 'read',
           read_at = COALESCE(read_at, NOW())
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [notificationId, userId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Notification read update failed.");
    return row;
  },

  markAllNotificationsRead: async (userId: string, db: Queryable = dbPool): Promise<number> => {
    const result = await db.query<{ id: string }>(
      `UPDATE user_notifications
       SET status = 'read',
           read_at = COALESCE(read_at, NOW())
       WHERE user_id = $1 AND status = 'unread'
       RETURNING id`,
      [userId]
    );
    return result.rowCount ?? 0;
  },

  getPreferences: async (userId: string, db: Queryable = dbPool): Promise<NotificationPreference> => {
    const result = await db.query<NotificationPreference>(
      `INSERT INTO notification_preferences (user_id)
       VALUES ($1)
       ON CONFLICT (user_id) DO UPDATE
         SET updated_at = notification_preferences.updated_at
       RETURNING *`,
      [userId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Notification preference lookup failed.");
    return row;
  },

  updatePreferences: async (
    userId: string,
    input: {
      inAppEnabled: boolean;
      inAppSoundEnabled: boolean;
      emailEnabled: boolean;
      smsEnabled: boolean;
      roomInvitesEnabled: boolean;
      matchUpdatesEnabled: boolean;
      marketingEnabled: boolean;
    },
    db: Queryable = dbPool
  ): Promise<NotificationPreference> => {
    const result = await db.query<NotificationPreference>(
      `INSERT INTO notification_preferences (
         user_id,
         in_app_enabled,
         in_app_sound_enabled,
         email_enabled,
         sms_enabled,
         room_invites_enabled,
         match_updates_enabled,
         marketing_enabled
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id) DO UPDATE
         SET in_app_enabled = EXCLUDED.in_app_enabled,
             in_app_sound_enabled = EXCLUDED.in_app_sound_enabled,
             email_enabled = EXCLUDED.email_enabled,
             sms_enabled = EXCLUDED.sms_enabled,
             room_invites_enabled = EXCLUDED.room_invites_enabled,
             match_updates_enabled = EXCLUDED.match_updates_enabled,
             marketing_enabled = EXCLUDED.marketing_enabled,
             updated_at = NOW()
       RETURNING *`,
      [
        userId,
        input.inAppEnabled,
        input.inAppSoundEnabled,
        input.emailEnabled,
        input.smsEnabled,
        input.roomInvitesEnabled,
        input.matchUpdatesEnabled,
        input.marketingEnabled
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Notification preference update failed.");
    return row;
  },

  createInvite: async (
    input: {
      matchRoomId: string;
      inviterUserId: string;
      inviteeUserId: string;
      message?: string;
      expiresAt: Date;
    },
    db: Queryable = dbPool
  ): Promise<RoomInvite> => {
    const result = await db.query<RoomInvite>(
      `INSERT INTO room_invites (
         match_room_id,
         inviter_user_id,
         invitee_user_id,
         message,
         expires_at
       )
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (match_room_id, invitee_user_id) DO UPDATE
         SET status = 'pending',
             message = EXCLUDED.message,
             expires_at = EXCLUDED.expires_at,
             updated_at = NOW()
       RETURNING *`,
      [input.matchRoomId, input.inviterUserId, input.inviteeUserId, input.message ?? null, input.expiresAt]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Room invite creation failed.");
    return row;
  },

  listInvitesForUser: async (
    userId: string,
    status?: RoomInviteStatus,
    db: Queryable = dbPool
  ): Promise<RoomInvite[]> => {
    const result = await db.query<RoomInvite>(
      `SELECT
         room_invites.*,
         match_rooms.room_code,
         match_rooms.title AS room_title,
         match_rooms.currency,
         match_rooms.entry_amount_minor,
         player_profiles.username AS inviter_username,
         player_profiles.display_name AS inviter_display_name
       FROM room_invites
       INNER JOIN match_rooms ON match_rooms.id = room_invites.match_room_id
       LEFT JOIN player_profiles ON player_profiles.user_id = room_invites.inviter_user_id
       WHERE room_invites.invitee_user_id = $1
         AND ($2::room_invite_status IS NULL OR room_invites.status = $2)
       ORDER BY room_invites.created_at DESC
       LIMIT 50`,
      [userId, status ?? null]
    );
    return result.rows;
  },

  findInviteForUpdate: async (inviteId: string, userId: string, db: Queryable): Promise<RoomInvite | null> => {
    const result = await db.query<RoomInvite>(
      `SELECT * FROM room_invites
       WHERE id = $1 AND invitee_user_id = $2
       FOR UPDATE`,
      [inviteId, userId]
    );
    return result.rows[0] ?? null;
  },

  updateInviteStatus: async (
    inviteId: string,
    status: Extract<RoomInviteStatus, "accepted" | "declined">,
    db: Queryable
  ): Promise<RoomInvite> => {
    const result = await db.query<RoomInvite>(
      `UPDATE room_invites
       SET status = $2,
           responded_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [inviteId, status]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Room invite response failed.");
    return row;
  },

  createFeedItem: async (
    input: {
      actorUserId?: string;
      subjectUserId?: string;
      matchRoomId?: string;
      eventType: string;
      visibility?: ActivityFeedVisibility;
      title: string;
      body: string;
      metadata?: Record<string, unknown>;
    },
    db: Queryable = dbPool
  ): Promise<ActivityFeedItem> => {
    const result = await db.query<ActivityFeedItem>(
      `INSERT INTO activity_feed_items (
         actor_user_id,
         subject_user_id,
         match_room_id,
         event_type,
         visibility,
         title,
         body,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING *`,
      [
        input.actorUserId ?? null,
        input.subjectUserId ?? null,
        input.matchRoomId ?? null,
        input.eventType,
        input.visibility ?? "public",
        input.title,
        input.body,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Activity feed item creation failed.");
    return row;
  },

  listFeed: async (db: Queryable = dbPool): Promise<ActivityFeedItem[]> => {
    const result = await db.query<ActivityFeedItem>(
      `SELECT * FROM activity_feed_items
       WHERE visibility = 'public'
       ORDER BY created_at DESC
       LIMIT 50`
    );
    return result.rows;
  },

  leaderboard: async (filters: CommunityLeaderboardFilters = {}, db: Queryable = dbPool): Promise<CommunityLeaderboardResponse> => {
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 100);
    const result = await db.query<CommunityLeaderboardRow>(
      `WITH public_players AS (
         SELECT
           p.user_id,
           p.username,
           p.display_name,
           p.region,
           p.city,
           p.campus,
           COALESCE(p.reputation_score, 1000)::integer AS reputation_score,
           COALESCE(p.completed_matches, 0)::integer AS completed_matches,
           COALESCE(p.wins, 0)::integer AS wins,
           COALESCE(p.losses, 0)::integer AS losses,
           COALESCE(p.disputes_lost, 0)::integer AS disputes_lost,
           COALESCE(p.no_shows, 0)::integer AS no_shows,
           game_context.game_slug AS primary_game_slug,
           game_context.game_name AS primary_game_name,
           game_context.handle AS primary_game_handle,
           COALESCE(tournament_stats.completed_tournaments, 0)::integer AS completed_tournaments,
           COALESCE(tournament_stats.tournament_wins, 0)::integer AS tournament_wins,
           COALESCE(tournament_stats.podium_finishes, 0)::integer AS podium_finishes
         FROM player_profiles p
         INNER JOIN app_users u ON u.id = p.user_id
         LEFT JOIN LATERAL (
           SELECT g.slug AS game_slug, g.name AS game_name, uga.handle
           FROM user_game_accounts uga
           INNER JOIN games g ON g.id = uga.game_id
           WHERE uga.user_id = p.user_id
             AND uga.status <> 'disabled'
             AND ($1::text IS NULL OR g.slug = $1)
           ORDER BY uga.is_primary DESC, uga.created_at DESC
           LIMIT 1
         ) game_context ON TRUE
         LEFT JOIN LATERAL (
           SELECT
             COUNT(DISTINCT CASE WHEN t.status = 'completed' THEN t.id END)::integer AS completed_tournaments,
             COUNT(DISTINCT CASE WHEN t.status = 'completed' AND ts.rank = 1 THEN t.id END)::integer AS tournament_wins,
             COUNT(DISTINCT CASE WHEN t.status = 'completed' AND ts.rank BETWEEN 1 AND 3 THEN t.id END)::integer AS podium_finishes
           FROM tournament_entries te
           INNER JOIN tournaments t ON t.id = te.tournament_id
           LEFT JOIN tournament_standings ts ON ts.tournament_id = t.id AND ts.entry_id = te.id
           WHERE te.captain_user_id = p.user_id
             AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated')
         ) tournament_stats ON TRUE
         WHERE p.visibility = 'public'
           AND p.profile_completed_at IS NOT NULL
           AND u.status = 'active'
           AND COALESCE(u.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
           AND ($1::text IS NULL OR game_context.game_slug IS NOT NULL)
           AND ($2::text IS NULL OR LOWER(COALESCE(p.city, '')) = LOWER($2))
           AND ($3::text IS NULL OR LOWER(COALESCE(p.campus, '')) = LOWER($3))
           AND ($4::text IS NULL OR LOWER(p.region) = LOWER($4))
       ),
       scored AS (
         SELECT
           *,
           (
             reputation_score
             + (wins * 30)
             + (completed_matches * 5)
             + (tournament_wins * 120)
             + (podium_finishes * 50)
             - (disputes_lost * 80)
             - (no_shows * 60)
           )::integer AS leaderboard_score
         FROM public_players
       )
       SELECT
         *,
         ROW_NUMBER() OVER (
           ORDER BY leaderboard_score DESC, tournament_wins DESC, wins DESC, completed_matches DESC, username ASC
         )::integer AS rank
       FROM scored
       ORDER BY rank ASC
       LIMIT $5`,
      [filters.gameSlug ?? null, filters.city ?? null, filters.campus ?? null, filters.region ?? null, limit]
    );

    return {
      filters: { ...filters, limit },
      summary: leaderboardSummary(result.rows),
      leaderboard: result.rows
    };
  },

  leaderboardPlayer: async (
    userId: string,
    filters: Omit<CommunityLeaderboardFilters, "limit"> = {},
    db: Queryable = dbPool
  ): Promise<{
    player: CommunityLeaderboardRow | null;
    nearby: CommunityLeaderboardRow[];
    summary: CommunityLeaderboardSummary;
    recent_results: CommunityPlayerRecentResult[];
    tournament_placements: CommunityPlayerTournamentPlacement[];
  }> => {
    const result = await communityQueries.leaderboard({ ...filters, limit: 100 }, db);
    const player = result.leaderboard.find((row) => row.user_id === userId) ?? null;
    if (!player) {
      return { player: null, nearby: [], summary: result.summary, recent_results: [], tournament_placements: [] };
    }

    const [recentResults, tournamentPlacements] = await Promise.all([
      communityQueries.publicPlayerRecentResults(userId, db),
      communityQueries.publicPlayerTournamentPlacements(userId, db)
    ]);
    const nearby = result.leaderboard.filter((row) => Math.abs(row.rank - player.rank) <= 2);
    return { player, nearby, summary: result.summary, recent_results: recentResults, tournament_placements: tournamentPlacements };
  },

  publicPlayerRecentResults: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<CommunityPlayerRecentResult[]> => {
    const result = await db.query<CommunityPlayerRecentResult>(
      `SELECT
         mr.id::text AS match_room_id,
         mr.room_code,
         mr.title,
         g.name AS game_name,
         CASE WHEN ms.winner_user_id = $1 THEN 'win' ELSE 'loss' END AS result,
         CASE
           WHEN opponent_user.status = 'active'
            AND COALESCE(opponent_user.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
            AND opponent_profile.visibility = 'public'
            AND opponent_profile.profile_completed_at IS NOT NULL
             THEN COALESCE(opponent_profile.display_name, opponent_profile.username, 'Skillsroom player')
           ELSE 'Skillsroom player'
         END AS opponent_label,
         COALESCE(ms.completed_at, ms.reserved_at, mr.updated_at)::text AS completed_at
       FROM match_rooms mr
       INNER JOIN games g ON g.id = mr.game_id
       INNER JOIN match_participants player_participant
         ON player_participant.match_room_id = mr.id
        AND player_participant.user_id = $1
        AND player_participant.participant_status = 'joined'
       INNER JOIN match_settlements ms ON ms.match_room_id = mr.id
       LEFT JOIN match_participants opponent_participant
         ON opponent_participant.match_room_id = mr.id
        AND opponent_participant.user_id <> $1
        AND opponent_participant.participant_status = 'joined'
       LEFT JOIN app_users opponent_user ON opponent_user.id = opponent_participant.user_id
       LEFT JOIN player_profiles opponent_profile ON opponent_profile.user_id = opponent_participant.user_id
       WHERE mr.status = 'completed'
         AND ms.status IN ('reserved', 'payout_pending', 'completed')
       ORDER BY COALESCE(ms.completed_at, ms.reserved_at, mr.updated_at) DESC
       LIMIT 6`,
      [userId]
    );
    return result.rows;
  },

  publicPlayerTournamentPlacements: async (
    userId: string,
    db: Queryable = dbPool
  ): Promise<CommunityPlayerTournamentPlacement[]> => {
    const result = await db.query<CommunityPlayerTournamentPlacement>(
      `SELECT
         t.id::text AS tournament_id,
         t.slug,
         t.title,
         g.name AS game_name,
         ts.rank,
         ts.points::text AS points,
         CONCAT(ts.wins, '-', ts.losses, '-', ts.draws) AS record,
         COALESCE(t.ends_at, t.updated_at)::text AS completed_at
       FROM tournament_entries te
       INNER JOIN tournaments t ON t.id = te.tournament_id
       LEFT JOIN games g ON g.id = t.game_id
       INNER JOIN tournament_standings ts
         ON ts.tournament_id = t.id
        AND ts.entry_id = te.id
        AND ts.stage_id IS NULL
       WHERE te.captain_user_id = $1
         AND t.status = 'completed'
         AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated')
       ORDER BY COALESCE(ts.rank, 9999) ASC, COALESCE(t.ends_at, t.updated_at) DESC
       LIMIT 6`,
      [userId]
    );
    return result.rows;
  },

  listPublicTournamentHighlights: async (limit = 8, db: Queryable = dbPool): Promise<CommunityTournamentHighlightCard[]> => {
    const safeLimit = Math.min(Math.max(limit, 1), 24);
    const result = await db.query<CommunityTournamentHighlightCard>(
      `WITH page AS (
         SELECT t.*
         FROM tournaments t
         WHERE t.status IN ('settlement_pending', 'completed')
         ORDER BY COALESCE(t.ends_at, t.updated_at) DESC, t.created_at DESC
         LIMIT $1
       ),
       entry_counts AS (
         SELECT
           te.tournament_id,
           COUNT(*) FILTER (WHERE te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated'))::int AS registered_entry_count
         FROM tournament_entries te
         WHERE te.tournament_id IN (SELECT id FROM page)
         GROUP BY te.tournament_id
       ),
       completed_matches AS (
         SELECT tm.tournament_id, COUNT(*)::int AS completed_match_count
         FROM tournament_matches tm
         WHERE tm.tournament_id IN (SELECT id FROM page)
           AND tm.status = 'completed'
         GROUP BY tm.tournament_id
       ),
       contribution_sums AS (
         SELECT tpc.tournament_id, COALESCE(SUM(tpc.amount_minor) FILTER (WHERE tpc.status = 'approved'), 0)::int AS approved_prize_minor
         FROM tournament_prize_contributions tpc
         WHERE tpc.tournament_id IN (SELECT id FROM page)
         GROUP BY tpc.tournament_id
       )
       SELECT
         t.id AS tournament_id,
         t.slug AS tournament_slug,
         t.title,
         t.status,
         t.format,
         t.entry_type,
         g.slug AS game_slug,
         g.name AS game_name,
         t.currency,
         GREATEST(
           COALESCE(contribution_sums.approved_prize_minor, 0),
           t.sponsored_prize_pool_minor + t.guaranteed_prize_pool_minor
         )::int AS projected_prize_minor,
         COALESCE(entry_counts.registered_entry_count, 0)::int AS registered_entry_count,
         COALESCE(completed_matches.completed_match_count, 0)::int AS completed_match_count,
         champion.entry_id AS champion_entry_id,
         champion.entry_name AS champion_entry_name,
         champion.user_id AS champion_user_id,
         champion.username AS champion_username,
         champion.display_name AS champion_display_name,
         runner_up.entry_name AS runner_up_entry_name,
         t.starts_at,
         t.ends_at
       FROM page t
       INNER JOIN games g ON g.id = t.game_id
       LEFT JOIN entry_counts ON entry_counts.tournament_id = t.id
       LEFT JOIN completed_matches ON completed_matches.tournament_id = t.id
       LEFT JOIN contribution_sums ON contribution_sums.tournament_id = t.id
       LEFT JOIN LATERAL (
         SELECT
           ts.entry_id,
           COALESCE(te.team_name, te.display_name) AS entry_name,
           te.captain_user_id AS user_id,
           CASE
             WHEN pp.visibility = 'public' AND au.status = 'active' AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
               THEN pp.username
             ELSE NULL
           END AS username,
           CASE
             WHEN pp.visibility = 'public' AND au.status = 'active' AND COALESCE(au.moderation_status, 'clear') NOT IN ('restricted', 'suspended', 'banned')
               THEN pp.display_name
             ELSE NULL
           END AS display_name
         FROM tournament_standings ts
         INNER JOIN tournament_entries te ON te.id = ts.entry_id
         INNER JOIN app_users au ON au.id = te.captain_user_id
         LEFT JOIN player_profiles pp ON pp.user_id = te.captain_user_id
         WHERE ts.tournament_id = t.id
           AND ts.rank = 1
         ORDER BY (ts.stage_id IS NULL) DESC, ts.updated_at DESC
         LIMIT 1
       ) champion ON TRUE
       LEFT JOIN LATERAL (
         SELECT COALESCE(te.team_name, te.display_name) AS entry_name
         FROM tournament_standings ts
         INNER JOIN tournament_entries te ON te.id = ts.entry_id
         WHERE ts.tournament_id = t.id
           AND ts.rank = 2
         ORDER BY (ts.stage_id IS NULL) DESC, ts.updated_at DESC
         LIMIT 1
       ) runner_up ON TRUE
       WHERE champion.entry_id IS NOT NULL
       ORDER BY COALESCE(t.ends_at, t.updated_at) DESC, t.created_at DESC
       LIMIT $1`,
      [safeLimit]
    );

    return result.rows;
  },

  socialProofMetrics: async (db: Queryable = dbPool): Promise<CommunitySocialProofMetrics> => {
    const result = await db.query<CommunitySocialProofMetrics>(
      `WITH match_reserved AS (
         SELECT
           COUNT(*)::int AS count,
           COALESCE(SUM(payout_minor), 0)::bigint AS amount_minor
         FROM match_settlements
         WHERE status IN ('reserved', 'payout_pending', 'completed')
       ),
       tournament_reserved AS (
         SELECT
           COUNT(*)::int AS count,
           COALESCE(SUM(payout_pool_minor), 0)::bigint AS amount_minor
         FROM tournament_settlements
         WHERE status IN ('payout_pending', 'completed')
       ),
       payout_queues AS (
         SELECT
           (
             COALESCE((SELECT COUNT(*)::int FROM match_payouts WHERE status = 'queued'), 0)
             + COALESCE((SELECT COUNT(*)::int FROM tournament_payouts WHERE status = 'queued'), 0)
           )::int AS count,
           (
             COALESCE((SELECT SUM(amount_minor)::bigint FROM match_payouts WHERE status = 'queued'), 0)
             + COALESCE((SELECT SUM(amount_minor)::bigint FROM tournament_payouts WHERE status = 'queued'), 0)
           )::bigint AS amount_minor
       ),
       refund_queues AS (
         SELECT
           (
             COALESCE((SELECT COUNT(*)::int FROM match_refunds WHERE status = 'queued'), 0)
             + COALESCE((SELECT COUNT(*)::int FROM tournament_refunds WHERE status = 'queued'), 0)
           )::int AS count,
           (
             COALESCE((SELECT SUM(amount_minor)::bigint FROM match_refunds WHERE status = 'queued'), 0)
             + COALESCE((SELECT SUM(amount_minor)::bigint FROM tournament_refunds WHERE status = 'queued'), 0)
           )::bigint AS amount_minor
       )
       SELECT
         NOW()::text AS as_of,
         COALESCE((SELECT COUNT(*)::int FROM match_rooms), 0) AS rooms_created,
         COALESCE((SELECT COUNT(*)::int FROM match_rooms WHERE status = 'completed'), 0) AS matches_completed,
         COALESCE((SELECT COUNT(*)::int FROM tournaments WHERE status NOT IN ('draft', 'cancelled', 'voided')), 0) AS tournaments_hosted,
         (
           COALESCE((SELECT COUNT(*)::int FROM match_settlements WHERE status IN ('reserved', 'payout_pending', 'completed')), 0)
           + COALESCE((SELECT COUNT(*)::int FROM tournaments WHERE status IN ('settlement_pending', 'completed')), 0)
         )::int AS winners_crowned,
         (
           COALESCE((SELECT COUNT(*)::int FROM match_result_reviews WHERE decision IN ('approve_claim', 'approve_disputed_claim', 'award_opponent_after_dispute_review', 'approve_no_response', 'opponent_timeout_awarded', 'proof_request_timeout_awarded', 'reject_claim', 'void_match')), 0)
           + COALESCE((SELECT COUNT(*)::int FROM tournament_match_result_reviews WHERE decision IN ('confirm_score', 'void_match', 'forfeit_entry', 'no_show_entry', 'disqualify_entry')), 0)
         )::int AS disputes_resolved,
         COALESCE((SELECT COUNT(*)::int FROM app_users WHERE status = 'active'), 0) AS players_registered,
         COALESCE((SELECT COUNT(*)::int FROM community_clans), 0) AS clans_created,
         (
           COALESCE((SELECT COUNT(*)::int FROM tournament_entries WHERE checked_in_at IS NOT NULL), 0)
           + COALESCE((SELECT COUNT(*)::int FROM tournament_match_check_ins), 0)
         )::int AS entries_checked_in,
         (SELECT count FROM match_reserved) + (SELECT count FROM tournament_reserved) AS prize_reservations_count,
         ((SELECT amount_minor FROM match_reserved) + (SELECT amount_minor FROM tournament_reserved))::bigint AS prize_reservations_minor,
         (SELECT count FROM payout_queues) AS payout_queue_count,
         (SELECT amount_minor FROM payout_queues)::bigint AS payout_queue_minor,
         (SELECT count FROM refund_queues) AS refund_queue_count,
         (SELECT amount_minor FROM refund_queues)::bigint AS refund_queue_minor,
         FALSE AS verified_payout_metrics_enabled,
         NULL::int AS verified_payouts_completed_count,
         NULL::bigint AS verified_payouts_completed_minor`
    );

    const row = result.rows[0];
    if (!row) throw new Error("Community social proof metrics lookup failed.");
    return row;
  }
};
