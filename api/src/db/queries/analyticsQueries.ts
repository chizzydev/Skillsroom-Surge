import { dbPool } from "../../config/db.js";
import type { Queryable } from "../dbTypes.js";

type JsonRecord = Record<string, unknown>;

export type AnalyticsPlatform = "web" | "android" | "ios" | "server";

export type TrackAnalyticsEventInput = {
  eventName: string;
  platform: AnalyticsPlatform;
  userId?: string | null;
  sessionId?: string | null;
  appVersion?: string | null;
  screen?: string | null;
  path?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  matchRoomId?: string | null;
  tournamentId?: string | null;
  metadata?: JsonRecord;
  occurredAt?: string | null;
};

export type AnalyticsReportingSettings = {
  production_activity_starts_at: string;
  production_revenue_starts_at: string;
  note: string;
  updated_at: string;
};

export type AnalyticsKpiRow = {
  total_users: number;
  total_players: number;
  new_users: number;
  new_players: number;
  real_production_users: number;
  web_visitors: number;
  anonymous_web_visitors: number;
  active_users: number;
  sessions: number;
  events: number;
  room_creators: number;
  wallet_topup_players: number;
};

export type AnalyticsRevenueRow = {
  currency: string;
  approved_player_funds_minor: number;
  provider_successful_funds_minor: number;
  match_commission_reserved_minor: number;
  match_commission_completed_minor: number;
  tournament_commission_reserved_minor: number;
  tournament_commission_completed_minor: number;
  payout_paid_minor: number;
  payout_queued_minor: number;
  refund_paid_minor: number;
  refund_queued_minor: number;
};

export type AnalyticsFunnelRow = {
  room_created: number;
  challenge_created: number;
  challenge_accepted: number;
  room_joined: number;
  funding_submitted: number;
  funding_approved: number;
  room_active: number;
  result_submitted: number;
  result_disputed: number;
  result_admin_approved: number;
  settlement_reserved: number;
  settlement_completed: number;
  tournament_created: number;
  tournament_published: number;
  tournament_entries: number;
  tournament_check_ins: number;
  tournament_completed: number;
};

export type AnalyticsDailyRow = {
  day: string;
  active_users: number;
  sessions: number;
  events: number;
  rooms_created: number;
  challenges_created: number;
  tournament_entries: number;
  approved_player_funds_minor: number;
  trusted_commission_minor: number;
};

export type AnalyticsTopEventRow = {
  event_name: string;
  event_count: number;
  user_count: number;
};

export type AnalyticsRecentEventRow = {
  id: string;
  event_name: string;
  platform: AnalyticsPlatform;
  screen: string | null;
  path: string | null;
  user_id: string | null;
  occurred_at: string;
};

export type AnalyticsExcludedUserRow = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  role: string | null;
  reason: string;
  created_by_user_id: string | null;
  created_at: string;
};

export type AnalyticsUserCandidateRow = {
  user_id: string;
  email: string | null;
  display_name: string | null;
  username: string | null;
  role: string | null;
  status: string | null;
  moderation_status: string | null;
  primary_game_handle: string | null;
  primary_game_status: string | null;
  analytics_excluded: boolean;
};

export type AnalyticsQualitySummary = {
  excluded_users_count: number;
  explicitly_excluded_events: number;
  pre_cutover_events: number;
  pre_cutover_approved_player_funds_minor: number;
};

export type AnalyticsRevenueDepthRow = {
  currency: string;
  wallet_topups_submitted_count: number;
  wallet_topups_submitted_minor: number;
  wallet_topups_approved_count: number;
  wallet_topups_approved_minor: number;
  wallet_topups_rejected_count: number;
  wallet_topups_rejected_minor: number;
  wallet_payouts_requested_count: number;
  wallet_payouts_requested_minor: number;
  wallet_payouts_approved_count: number;
  wallet_payouts_approved_minor: number;
  wallet_payouts_paid_count: number;
  wallet_payouts_paid_minor: number;
  wallet_payouts_failed_count: number;
  wallet_payouts_failed_minor: number;
  match_payouts_queued_count: number;
  match_payouts_queued_minor: number;
  match_payouts_completed_count: number;
  match_payouts_completed_minor: number;
  tournament_payouts_queued_count: number;
  tournament_payouts_queued_minor: number;
  tournament_payouts_completed_count: number;
  tournament_payouts_completed_minor: number;
  match_refunds_queued_count: number;
  match_refunds_queued_minor: number;
  match_refunds_completed_count: number;
  match_refunds_completed_minor: number;
  tournament_refunds_queued_count: number;
  tournament_refunds_queued_minor: number;
  tournament_refunds_completed_count: number;
  tournament_refunds_completed_minor: number;
  match_commission_reserved_minor: number;
  match_commission_completed_minor: number;
  tournament_entry_funds_approved_minor: number;
  tournament_commission_reserved_minor: number;
  tournament_commission_completed_minor: number;
};

export type AnalyticsTransactionWindowRow = {
  window_key: "today" | "seven_days" | "thirty_days";
  label: string;
  transaction_count: number;
  topup_count: number;
  provider_payment_count: number;
  payout_count: number;
  refund_count: number;
  prize_record_count: number;
};

export type AnalyticsVisitorConversion = {
  web_visitors: number;
  anonymous_web_visitors: number;
  signups: number;
  player_signups: number;
  profile_ready_users: number;
  first_action_users: number;
};

export type AnalyticsFunnelDepth = {
  room_entry: {
    rooms_created: number;
    possible_player_slots: number;
    joined_players: number;
    funded_players: number;
    active_rooms: number;
    completed_rooms: number;
  };
  challenge_acceptance: {
    challenges_created: number;
    challenges_open: number;
    challenges_accepted: number;
    challenges_expired: number;
    challenges_cancelled: number;
  };
  tournament_progress: {
    tournaments_created: number;
    tournaments_published: number;
    tournaments_registration_open: number;
    tournament_entries: number;
    tournament_checked_in_entries: number;
    tournament_active_entries: number;
    tournament_matches_created: number;
    tournament_matches_completed: number;
    tournaments_completed: number;
  };
};

export type AnalyticsSummary = {
  settings: AnalyticsReportingSettings;
  kpis: AnalyticsKpiRow;
  revenue: AnalyticsRevenueRow[];
  revenue_depth: AnalyticsRevenueDepthRow[];
  transaction_windows: AnalyticsTransactionWindowRow[];
  visitor_conversion: AnalyticsVisitorConversion;
  funnel: AnalyticsFunnelRow;
  funnel_depth: AnalyticsFunnelDepth;
  daily: AnalyticsDailyRow[];
  top_events: AnalyticsTopEventRow[];
  recent_events: AnalyticsRecentEventRow[];
  excluded_users: AnalyticsExcludedUserRow[];
  quality: AnalyticsQualitySummary;
};

function toInt(value: string | number | null | undefined) {
  if (typeof value === "number") return value;
  return Number.parseInt(value ?? "0", 10);
}

function mapKpis(row: Record<string, string | number | null> | undefined): AnalyticsKpiRow {
  return {
    total_users: toInt(row?.total_users),
    total_players: toInt(row?.total_players),
    new_users: toInt(row?.new_users),
    new_players: toInt(row?.new_players),
    real_production_users: toInt(row?.real_production_users),
    web_visitors: toInt(row?.web_visitors),
    anonymous_web_visitors: toInt(row?.anonymous_web_visitors),
    active_users: toInt(row?.active_users),
    sessions: toInt(row?.sessions),
    events: toInt(row?.events),
    room_creators: toInt(row?.room_creators),
    wallet_topup_players: toInt(row?.wallet_topup_players)
  };
}

function mapRevenue(row: Record<string, string | number>): AnalyticsRevenueRow {
  return {
    currency: String(row.currency),
    approved_player_funds_minor: toInt(row.approved_player_funds_minor),
    provider_successful_funds_minor: toInt(row.provider_successful_funds_minor),
    match_commission_reserved_minor: toInt(row.match_commission_reserved_minor),
    match_commission_completed_minor: toInt(row.match_commission_completed_minor),
    tournament_commission_reserved_minor: toInt(row.tournament_commission_reserved_minor),
    tournament_commission_completed_minor: toInt(row.tournament_commission_completed_minor),
    payout_paid_minor: toInt(row.payout_paid_minor),
    payout_queued_minor: toInt(row.payout_queued_minor),
    refund_paid_minor: toInt(row.refund_paid_minor),
    refund_queued_minor: toInt(row.refund_queued_minor)
  };
}

function mapRevenueDepth(row: Record<string, string | number>): AnalyticsRevenueDepthRow {
  return {
    currency: String(row.currency),
    wallet_topups_submitted_count: toInt(row.wallet_topups_submitted_count),
    wallet_topups_submitted_minor: toInt(row.wallet_topups_submitted_minor),
    wallet_topups_approved_count: toInt(row.wallet_topups_approved_count),
    wallet_topups_approved_minor: toInt(row.wallet_topups_approved_minor),
    wallet_topups_rejected_count: toInt(row.wallet_topups_rejected_count),
    wallet_topups_rejected_minor: toInt(row.wallet_topups_rejected_minor),
    wallet_payouts_requested_count: toInt(row.wallet_payouts_requested_count),
    wallet_payouts_requested_minor: toInt(row.wallet_payouts_requested_minor),
    wallet_payouts_approved_count: toInt(row.wallet_payouts_approved_count),
    wallet_payouts_approved_minor: toInt(row.wallet_payouts_approved_minor),
    wallet_payouts_paid_count: toInt(row.wallet_payouts_paid_count),
    wallet_payouts_paid_minor: toInt(row.wallet_payouts_paid_minor),
    wallet_payouts_failed_count: toInt(row.wallet_payouts_failed_count),
    wallet_payouts_failed_minor: toInt(row.wallet_payouts_failed_minor),
    match_payouts_queued_count: toInt(row.match_payouts_queued_count),
    match_payouts_queued_minor: toInt(row.match_payouts_queued_minor),
    match_payouts_completed_count: toInt(row.match_payouts_completed_count),
    match_payouts_completed_minor: toInt(row.match_payouts_completed_minor),
    tournament_payouts_queued_count: toInt(row.tournament_payouts_queued_count),
    tournament_payouts_queued_minor: toInt(row.tournament_payouts_queued_minor),
    tournament_payouts_completed_count: toInt(row.tournament_payouts_completed_count),
    tournament_payouts_completed_minor: toInt(row.tournament_payouts_completed_minor),
    match_refunds_queued_count: toInt(row.match_refunds_queued_count),
    match_refunds_queued_minor: toInt(row.match_refunds_queued_minor),
    match_refunds_completed_count: toInt(row.match_refunds_completed_count),
    match_refunds_completed_minor: toInt(row.match_refunds_completed_minor),
    tournament_refunds_queued_count: toInt(row.tournament_refunds_queued_count),
    tournament_refunds_queued_minor: toInt(row.tournament_refunds_queued_minor),
    tournament_refunds_completed_count: toInt(row.tournament_refunds_completed_count),
    tournament_refunds_completed_minor: toInt(row.tournament_refunds_completed_minor),
    match_commission_reserved_minor: toInt(row.match_commission_reserved_minor),
    match_commission_completed_minor: toInt(row.match_commission_completed_minor),
    tournament_entry_funds_approved_minor: toInt(row.tournament_entry_funds_approved_minor),
    tournament_commission_reserved_minor: toInt(row.tournament_commission_reserved_minor),
    tournament_commission_completed_minor: toInt(row.tournament_commission_completed_minor)
  };
}

function mapTransactionWindow(row: Record<string, string | number>): AnalyticsTransactionWindowRow {
  return {
    window_key: String(row.window_key) as AnalyticsTransactionWindowRow["window_key"],
    label: String(row.label),
    transaction_count: toInt(row.transaction_count),
    topup_count: toInt(row.topup_count),
    provider_payment_count: toInt(row.provider_payment_count),
    payout_count: toInt(row.payout_count),
    refund_count: toInt(row.refund_count),
    prize_record_count: toInt(row.prize_record_count)
  };
}

function mapVisitorConversion(row: Record<string, string | number | null> | undefined): AnalyticsVisitorConversion {
  return {
    web_visitors: toInt(row?.web_visitors),
    anonymous_web_visitors: toInt(row?.anonymous_web_visitors),
    signups: toInt(row?.signups),
    player_signups: toInt(row?.player_signups),
    profile_ready_users: toInt(row?.profile_ready_users),
    first_action_users: toInt(row?.first_action_users)
  };
}

function mapFunnel(row: Record<string, string | number | null> | undefined): AnalyticsFunnelRow {
  return {
    room_created: toInt(row?.room_created),
    challenge_created: toInt(row?.challenge_created),
    challenge_accepted: toInt(row?.challenge_accepted),
    room_joined: toInt(row?.room_joined),
    funding_submitted: toInt(row?.funding_submitted),
    funding_approved: toInt(row?.funding_approved),
    room_active: toInt(row?.room_active),
    result_submitted: toInt(row?.result_submitted),
    result_disputed: toInt(row?.result_disputed),
    result_admin_approved: toInt(row?.result_admin_approved),
    settlement_reserved: toInt(row?.settlement_reserved),
    settlement_completed: toInt(row?.settlement_completed),
    tournament_created: toInt(row?.tournament_created),
    tournament_published: toInt(row?.tournament_published),
    tournament_entries: toInt(row?.tournament_entries),
    tournament_check_ins: toInt(row?.tournament_check_ins),
    tournament_completed: toInt(row?.tournament_completed)
  };
}

function mapFunnelDepth(row: Record<string, string | number | null> | undefined): AnalyticsFunnelDepth {
  return {
    room_entry: {
      rooms_created: toInt(row?.rooms_created),
      possible_player_slots: toInt(row?.possible_player_slots),
      joined_players: toInt(row?.joined_players),
      funded_players: toInt(row?.funded_players),
      active_rooms: toInt(row?.active_rooms),
      completed_rooms: toInt(row?.completed_rooms)
    },
    challenge_acceptance: {
      challenges_created: toInt(row?.challenges_created),
      challenges_open: toInt(row?.challenges_open),
      challenges_accepted: toInt(row?.challenges_accepted),
      challenges_expired: toInt(row?.challenges_expired),
      challenges_cancelled: toInt(row?.challenges_cancelled)
    },
    tournament_progress: {
      tournaments_created: toInt(row?.tournaments_created),
      tournaments_published: toInt(row?.tournaments_published),
      tournaments_registration_open: toInt(row?.tournaments_registration_open),
      tournament_entries: toInt(row?.tournament_entries),
      tournament_checked_in_entries: toInt(row?.tournament_checked_in_entries),
      tournament_active_entries: toInt(row?.tournament_active_entries),
      tournament_matches_created: toInt(row?.tournament_matches_created),
      tournament_matches_completed: toInt(row?.tournament_matches_completed),
      tournaments_completed: toInt(row?.tournaments_completed)
    }
  };
}

function realUserPredicate(alias: string) {
  return `NOT EXISTS (SELECT 1 FROM analytics_excluded_users aeu WHERE aeu.user_id = ${alias}.id)
    AND ${alias}.role = 'player'
    AND ${alias}.status = 'active'`;
}

export const analyticsQueries = {
  trackEvent: async (input: TrackAnalyticsEventInput, db: Queryable = dbPool): Promise<{ id: string }> => {
    const result = await db.query<{ id: string }>(
      `INSERT INTO analytics_events (
         event_name,
         platform,
         user_id,
         session_id,
         app_version,
         screen,
         path,
         entity_type,
         entity_id,
         match_room_id,
         tournament_id,
         metadata,
         occurred_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid, $11::uuid, $12::jsonb, COALESCE($13::timestamptz, NOW()))
       RETURNING id::text`,
      [
        input.eventName,
        input.platform,
        input.userId ?? null,
        input.sessionId ?? null,
        input.appVersion ?? null,
        input.screen ?? null,
        input.path ?? null,
        input.entityType ?? null,
        input.entityId ?? null,
        input.matchRoomId ?? null,
        input.tournamentId ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.occurredAt ?? null
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Analytics event could not be saved.");
    return row;
  },

  getSettings: async (db: Queryable = dbPool): Promise<AnalyticsReportingSettings> => {
    const result = await db.query<AnalyticsReportingSettings>(
      `SELECT production_activity_starts_at, production_revenue_starts_at, note, updated_at
       FROM analytics_reporting_settings
       WHERE id = TRUE`
    );
    const row = result.rows[0];
    if (!row) throw new Error("Analytics reporting settings could not be loaded.");
    return row;
  },

  updateSettings: async (
    input: {
      productionActivityStartsAt: string;
      productionRevenueStartsAt: string;
      note: string;
      actorUserId: string;
    },
    db: Queryable = dbPool
  ): Promise<AnalyticsReportingSettings> => {
    const result = await db.query<AnalyticsReportingSettings>(
      `UPDATE analytics_reporting_settings
       SET production_activity_starts_at = $1::timestamptz,
           production_revenue_starts_at = $2::timestamptz,
           note = $3,
           updated_by_user_id = $4,
           updated_at = NOW()
       WHERE id = TRUE
       RETURNING production_activity_starts_at, production_revenue_starts_at, note, updated_at`,
      [input.productionActivityStartsAt, input.productionRevenueStartsAt, input.note, input.actorUserId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Analytics reporting settings could not be updated.");
    return row;
  },

  excludeUser: async (
    input: { userId: string; reason: string; actorUserId: string },
    db: Queryable = dbPool
  ): Promise<AnalyticsExcludedUserRow> => {
    const result = await db.query<AnalyticsExcludedUserRow>(
      `WITH saved AS (
         INSERT INTO analytics_excluded_users (user_id, reason, created_by_user_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET
           reason = EXCLUDED.reason,
           created_by_user_id = EXCLUDED.created_by_user_id,
           created_at = NOW()
         RETURNING *
       )
       SELECT saved.user_id, u.email, u.display_name, u.role::text AS role, saved.reason, saved.created_by_user_id, saved.created_at
       FROM saved
       LEFT JOIN app_users u ON u.id = saved.user_id`,
      [input.userId, input.reason, input.actorUserId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Player exclusion could not be saved.");
    return row;
  },

  removeExcludedUser: async (userId: string, db: Queryable = dbPool): Promise<{ user_id: string } | null> => {
    const result = await db.query<{ user_id: string }>(
      `DELETE FROM analytics_excluded_users
       WHERE user_id = $1
       RETURNING user_id`,
      [userId]
    );

    return result.rows[0] ?? null;
  },

  searchUserCandidates: async (
    input: { query: string; limit: number },
    db: Queryable = dbPool
  ): Promise<AnalyticsUserCandidateRow[]> => {
    const result = await db.query<AnalyticsUserCandidateRow>(
      `SELECT
         u.id AS user_id,
         u.email,
         COALESCE(pp.display_name, u.display_name) AS display_name,
         pp.username,
         u.role::text AS role,
         u.status::text AS status,
         u.moderation_status::text AS moderation_status,
         ga.handle AS primary_game_handle,
         ga.status::text AS primary_game_status,
         (aeu.user_id IS NOT NULL) AS analytics_excluded
       FROM app_users u
       LEFT JOIN player_profiles pp ON pp.user_id = u.id
       LEFT JOIN analytics_excluded_users aeu ON aeu.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT handle, status
         FROM user_game_accounts
         WHERE user_id = u.id
           AND status <> 'disabled'
         ORDER BY is_primary DESC, created_at DESC
         LIMIT 1
       ) ga ON TRUE
       WHERE u.id ILIKE '%' || $1 || '%'
          OR u.email ILIKE '%' || $1 || '%'
          OR u.display_name ILIKE '%' || $1 || '%'
          OR pp.display_name ILIKE '%' || $1 || '%'
          OR pp.username ILIKE '%' || $1 || '%'
          OR ga.handle ILIKE '%' || $1 || '%'
       ORDER BY
         CASE WHEN u.role = 'player' THEN 0 ELSE 1 END,
         CASE WHEN aeu.user_id IS NULL THEN 0 ELSE 1 END,
         u.created_at DESC
       LIMIT $2`,
      [input.query, input.limit]
    );

    return result.rows;
  },

  summary: async (input: { days: number }, db: Queryable = dbPool): Promise<AnalyticsSummary> => {
    const days = Math.min(Math.max(input.days, 1), 90);
    const settings = await analyticsQueries.getSettings(db);
    const activityStart = settings.production_activity_starts_at;
    const revenueStart = settings.production_revenue_starts_at;

    const kpiResult = await db.query<Record<string, string | number | null>>(
      `WITH activity_events AS (
         SELECT ae.*
         FROM analytics_events ae
         LEFT JOIN app_users u ON u.id = ae.user_id
         WHERE ae.occurred_at >= GREATEST($1::timestamptz, NOW() - ($3::int || ' days')::interval)
           AND (ae.user_id IS NULL OR (${realUserPredicate("u")}))
       ),
       room_creators AS (
         SELECT COUNT(DISTINCT mr.created_by_user_id)::int AS count
         FROM match_rooms mr
         INNER JOIN app_users u ON u.id = mr.created_by_user_id
         WHERE mr.created_at >= GREATEST($1::timestamptz, NOW() - ($3::int || ' days')::interval)
           AND ${realUserPredicate("u")}
       ),
       wallet_players AS (
         SELECT COUNT(DISTINCT wt.user_id)::int AS count
         FROM wallet_topups wt
         INNER JOIN app_users u ON u.id = wt.user_id
         WHERE wt.status = 'approved'
           AND wt.reviewed_at >= GREATEST($2::timestamptz, NOW() - ($3::int || ' days')::interval)
           AND ${realUserPredicate("u")}
       ),
       account_counts AS (
         SELECT
           COUNT(*)::int AS total_users,
           COUNT(*) FILTER (WHERE role = 'player')::int AS total_players,
           COUNT(*) FILTER (
             WHERE created_at >= GREATEST($1::timestamptz, NOW() - ($3::int || ' days')::interval)
           )::int AS new_users,
           COUNT(*) FILTER (
             WHERE role = 'player'
               AND created_at >= GREATEST($1::timestamptz, NOW() - ($3::int || ' days')::interval)
           )::int AS new_players
         FROM app_users
       ),
       real_users AS (
         SELECT COUNT(*)::int AS count
         FROM app_users u
         WHERE ${realUserPredicate("u")}
       )
       SELECT
         (SELECT total_users FROM account_counts)::int AS total_users,
         (SELECT total_players FROM account_counts)::int AS total_players,
         (SELECT new_users FROM account_counts)::int AS new_users,
         (SELECT new_players FROM account_counts)::int AS new_players,
         (SELECT count FROM real_users)::int AS real_production_users,
         COUNT(DISTINCT session_id) FILTER (WHERE platform = 'web' AND session_id IS NOT NULL)::int AS web_visitors,
         COUNT(DISTINCT session_id) FILTER (WHERE platform = 'web' AND user_id IS NULL AND session_id IS NOT NULL)::int AS anonymous_web_visitors,
         COUNT(DISTINCT user_id) FILTER (WHERE user_id IS NOT NULL)::int AS active_users,
         COUNT(DISTINCT COALESCE(session_id, id::text))::int AS sessions,
         COUNT(*)::int AS events,
         (SELECT count FROM room_creators)::int AS room_creators,
         (SELECT count FROM wallet_players)::int AS wallet_topup_players
       FROM activity_events`,
      [activityStart, revenueStart, days]
    );

    const revenueResult = await db.query<Record<string, string | number>>(
      `WITH currencies AS (
         SELECT currency FROM wallet_topups WHERE reviewed_at >= $1::timestamptz
         UNION SELECT currency FROM provider_transactions WHERE paid_at >= $1::timestamptz
         UNION SELECT currency FROM match_settlements WHERE reserved_at >= $1::timestamptz
         UNION SELECT currency FROM tournament_settlements WHERE reserved_at >= $1::timestamptz
         UNION SELECT currency FROM wallet_payout_requests WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM match_refunds WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM tournament_refunds WHERE created_at >= $1::timestamptz
       )
       SELECT
         c.currency,
         COALESCE((
           SELECT SUM(wt.amount_minor)
           FROM wallet_topups wt
           INNER JOIN app_users u ON u.id = wt.user_id
           WHERE wt.currency = c.currency
             AND wt.status = 'approved'
             AND wt.reviewed_at >= $1::timestamptz
             AND ${realUserPredicate("u")}
         ), 0)::bigint AS approved_player_funds_minor,
         COALESCE((
           SELECT SUM(pt.amount_minor)
           FROM provider_transactions pt
           LEFT JOIN app_users u ON u.id = pt.user_id
           WHERE pt.currency = c.currency
             AND pt.status = 'successful'
             AND pt.paid_at >= $1::timestamptz
             AND (pt.user_id IS NULL OR (${realUserPredicate("u")}))
         ), 0)::bigint AS provider_successful_funds_minor,
         COALESCE((
           SELECT SUM(ms.commission_minor)
           FROM match_settlements ms
           INNER JOIN app_users u ON u.id = ms.winner_user_id
           WHERE ms.currency = c.currency
             AND ms.status IN ('reserved', 'payout_pending', 'completed')
             AND ms.reserved_at >= $1::timestamptz
             AND ${realUserPredicate("u")}
         ), 0)::bigint AS match_commission_reserved_minor,
         COALESCE((
           SELECT SUM(ms.commission_minor)
           FROM match_settlements ms
           INNER JOIN app_users u ON u.id = ms.winner_user_id
           WHERE ms.currency = c.currency
             AND ms.status = 'completed'
             AND ms.completed_at >= $1::timestamptz
             AND ${realUserPredicate("u")}
         ), 0)::bigint AS match_commission_completed_minor,
         COALESCE((
           SELECT SUM(ts.commission_minor)
           FROM tournament_settlements ts
           WHERE ts.currency = c.currency
             AND ts.status IN ('payout_pending', 'completed')
             AND ts.reserved_at >= $1::timestamptz
         ), 0)::bigint AS tournament_commission_reserved_minor,
         COALESCE((
           SELECT SUM(ts.commission_minor)
           FROM tournament_settlements ts
           WHERE ts.currency = c.currency
             AND ts.status = 'completed'
             AND ts.completed_at >= $1::timestamptz
         ), 0)::bigint AS tournament_commission_completed_minor,
         COALESCE((
           SELECT SUM(wpr.amount_minor)
           FROM wallet_payout_requests wpr
           INNER JOIN app_users u ON u.id = wpr.user_id
           WHERE wpr.currency = c.currency
             AND wpr.status = 'paid'
             AND wpr.paid_at >= $1::timestamptz
             AND ${realUserPredicate("u")}
         ), 0)::bigint AS payout_paid_minor,
         COALESCE((
           SELECT SUM(wpr.amount_minor)
           FROM wallet_payout_requests wpr
           INNER JOIN app_users u ON u.id = wpr.user_id
           WHERE wpr.currency = c.currency
             AND wpr.status IN ('requested', 'approved')
             AND wpr.created_at >= $1::timestamptz
             AND ${realUserPredicate("u")}
         ), 0)::bigint AS payout_queued_minor,
         COALESCE((
           SELECT SUM(amount_minor) FROM (
             SELECT mr.currency, mr.amount_minor, mr.completed_at, mr.user_id
             FROM match_refunds mr
             WHERE mr.status = 'completed'
             UNION ALL
             SELECT tr.currency, tr.amount_minor, tr.completed_at, tr.user_id
             FROM tournament_refunds tr
             WHERE tr.status = 'completed'
           ) refunds
           INNER JOIN app_users u ON u.id = refunds.user_id
           WHERE refunds.currency = c.currency
             AND refunds.completed_at >= $1::timestamptz
             AND ${realUserPredicate("u")}
         ), 0)::bigint AS refund_paid_minor,
         COALESCE((
           SELECT SUM(amount_minor) FROM (
             SELECT mr.currency, mr.amount_minor, mr.created_at, mr.user_id
             FROM match_refunds mr
             WHERE mr.status = 'queued'
             UNION ALL
             SELECT tr.currency, tr.amount_minor, tr.created_at, tr.user_id
             FROM tournament_refunds tr
             WHERE tr.status = 'queued'
           ) refunds
           INNER JOIN app_users u ON u.id = refunds.user_id
           WHERE refunds.currency = c.currency
             AND refunds.created_at >= $1::timestamptz
             AND ${realUserPredicate("u")}
         ), 0)::bigint AS refund_queued_minor
       FROM currencies c
       ORDER BY c.currency`,
      [revenueStart]
    );

    const revenueDepthResult = await db.query<Record<string, string | number>>(
      `WITH currencies AS (
         SELECT currency FROM wallet_topups WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM wallet_payout_requests WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM match_payouts WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM tournament_payouts WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM match_refunds WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM tournament_refunds WHERE created_at >= $1::timestamptz
         UNION SELECT currency FROM match_settlements WHERE reserved_at >= $1::timestamptz
         UNION SELECT currency FROM tournament_prize_contributions WHERE reviewed_at >= $1::timestamptz
         UNION SELECT currency FROM tournament_settlements WHERE reserved_at >= $1::timestamptz
       )
       SELECT
         c.currency,
         COALESCE((SELECT COUNT(*) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.currency = c.currency AND wt.status = 'submitted' AND wt.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS wallet_topups_submitted_count,
         COALESCE((SELECT SUM(wt.amount_minor) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.currency = c.currency AND wt.status = 'submitted' AND wt.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS wallet_topups_submitted_minor,
         COALESCE((SELECT COUNT(*) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.currency = c.currency AND wt.status = 'approved' AND wt.reviewed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS wallet_topups_approved_count,
         COALESCE((SELECT SUM(wt.amount_minor) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.currency = c.currency AND wt.status = 'approved' AND wt.reviewed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS wallet_topups_approved_minor,
         COALESCE((SELECT COUNT(*) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.currency = c.currency AND wt.status = 'rejected' AND wt.reviewed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS wallet_topups_rejected_count,
         COALESCE((SELECT SUM(wt.amount_minor) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.currency = c.currency AND wt.status = 'rejected' AND wt.reviewed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS wallet_topups_rejected_minor,
         COALESCE((SELECT COUNT(*) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'requested' AND wpr.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS wallet_payouts_requested_count,
         COALESCE((SELECT SUM(wpr.amount_minor) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'requested' AND wpr.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS wallet_payouts_requested_minor,
         COALESCE((SELECT COUNT(*) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'approved' AND wpr.reviewed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS wallet_payouts_approved_count,
         COALESCE((SELECT SUM(wpr.amount_minor) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'approved' AND wpr.reviewed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS wallet_payouts_approved_minor,
         COALESCE((SELECT COUNT(*) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'paid' AND wpr.paid_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS wallet_payouts_paid_count,
         COALESCE((SELECT SUM(wpr.amount_minor) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'paid' AND wpr.paid_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS wallet_payouts_paid_minor,
         COALESCE((SELECT COUNT(*) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'failed' AND wpr.updated_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS wallet_payouts_failed_count,
         COALESCE((SELECT SUM(wpr.amount_minor) FROM wallet_payout_requests wpr INNER JOIN app_users u ON u.id = wpr.user_id WHERE wpr.currency = c.currency AND wpr.status = 'failed' AND wpr.updated_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS wallet_payouts_failed_minor,
         COALESCE((SELECT COUNT(*) FROM match_payouts mp INNER JOIN app_users u ON u.id = mp.user_id WHERE mp.currency = c.currency AND mp.status = 'queued' AND mp.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS match_payouts_queued_count,
         COALESCE((SELECT SUM(mp.amount_minor) FROM match_payouts mp INNER JOIN app_users u ON u.id = mp.user_id WHERE mp.currency = c.currency AND mp.status = 'queued' AND mp.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS match_payouts_queued_minor,
         COALESCE((SELECT COUNT(*) FROM match_payouts mp INNER JOIN app_users u ON u.id = mp.user_id WHERE mp.currency = c.currency AND mp.status = 'completed' AND mp.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS match_payouts_completed_count,
         COALESCE((SELECT SUM(mp.amount_minor) FROM match_payouts mp INNER JOIN app_users u ON u.id = mp.user_id WHERE mp.currency = c.currency AND mp.status = 'completed' AND mp.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS match_payouts_completed_minor,
         COALESCE((SELECT COUNT(*) FROM tournament_payouts tp INNER JOIN app_users u ON u.id = tp.user_id WHERE tp.currency = c.currency AND tp.status = 'queued' AND tp.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS tournament_payouts_queued_count,
         COALESCE((SELECT SUM(tp.amount_minor) FROM tournament_payouts tp INNER JOIN app_users u ON u.id = tp.user_id WHERE tp.currency = c.currency AND tp.status = 'queued' AND tp.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS tournament_payouts_queued_minor,
         COALESCE((SELECT COUNT(*) FROM tournament_payouts tp INNER JOIN app_users u ON u.id = tp.user_id WHERE tp.currency = c.currency AND tp.status = 'completed' AND tp.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS tournament_payouts_completed_count,
         COALESCE((SELECT SUM(tp.amount_minor) FROM tournament_payouts tp INNER JOIN app_users u ON u.id = tp.user_id WHERE tp.currency = c.currency AND tp.status = 'completed' AND tp.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS tournament_payouts_completed_minor,
         COALESCE((SELECT COUNT(*) FROM match_refunds mr INNER JOIN app_users u ON u.id = mr.user_id WHERE mr.currency = c.currency AND mr.status = 'queued' AND mr.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS match_refunds_queued_count,
         COALESCE((SELECT SUM(mr.amount_minor) FROM match_refunds mr INNER JOIN app_users u ON u.id = mr.user_id WHERE mr.currency = c.currency AND mr.status = 'queued' AND mr.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS match_refunds_queued_minor,
         COALESCE((SELECT COUNT(*) FROM match_refunds mr INNER JOIN app_users u ON u.id = mr.user_id WHERE mr.currency = c.currency AND mr.status = 'completed' AND mr.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS match_refunds_completed_count,
         COALESCE((SELECT SUM(mr.amount_minor) FROM match_refunds mr INNER JOIN app_users u ON u.id = mr.user_id WHERE mr.currency = c.currency AND mr.status = 'completed' AND mr.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS match_refunds_completed_minor,
         COALESCE((SELECT COUNT(*) FROM tournament_refunds tr INNER JOIN app_users u ON u.id = tr.user_id WHERE tr.currency = c.currency AND tr.status = 'queued' AND tr.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS tournament_refunds_queued_count,
         COALESCE((SELECT SUM(tr.amount_minor) FROM tournament_refunds tr INNER JOIN app_users u ON u.id = tr.user_id WHERE tr.currency = c.currency AND tr.status = 'queued' AND tr.created_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS tournament_refunds_queued_minor,
         COALESCE((SELECT COUNT(*) FROM tournament_refunds tr INNER JOIN app_users u ON u.id = tr.user_id WHERE tr.currency = c.currency AND tr.status = 'completed' AND tr.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::int AS tournament_refunds_completed_count,
         COALESCE((SELECT SUM(tr.amount_minor) FROM tournament_refunds tr INNER JOIN app_users u ON u.id = tr.user_id WHERE tr.currency = c.currency AND tr.status = 'completed' AND tr.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS tournament_refunds_completed_minor,
         COALESCE((SELECT SUM(ms.commission_minor) FROM match_settlements ms INNER JOIN app_users u ON u.id = ms.winner_user_id WHERE ms.currency = c.currency AND ms.status IN ('reserved', 'payout_pending', 'completed') AND ms.reserved_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS match_commission_reserved_minor,
         COALESCE((SELECT SUM(ms.commission_minor) FROM match_settlements ms INNER JOIN app_users u ON u.id = ms.winner_user_id WHERE ms.currency = c.currency AND ms.status = 'completed' AND ms.completed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS match_commission_completed_minor,
         COALESCE((SELECT SUM(tpc.amount_minor) FROM tournament_prize_contributions tpc INNER JOIN app_users u ON u.id = tpc.contributor_user_id WHERE tpc.currency = c.currency AND tpc.source = 'participant_entries' AND tpc.status = 'approved' AND tpc.reviewed_at >= $1::timestamptz AND ${realUserPredicate("u")}), 0)::bigint AS tournament_entry_funds_approved_minor,
         COALESCE((SELECT SUM(ts.commission_minor) FROM tournament_settlements ts WHERE ts.currency = c.currency AND ts.status IN ('payout_pending', 'completed') AND ts.reserved_at >= $1::timestamptz), 0)::bigint AS tournament_commission_reserved_minor,
         COALESCE((SELECT SUM(ts.commission_minor) FROM tournament_settlements ts WHERE ts.currency = c.currency AND ts.status = 'completed' AND ts.completed_at >= $1::timestamptz), 0)::bigint AS tournament_commission_completed_minor
       FROM currencies c
       ORDER BY c.currency`,
      [revenueStart]
    );

    const transactionWindowsResult = await db.query<Record<string, string | number>>(
      `WITH windows AS (
         SELECT *
         FROM (VALUES
           ('today'::text, 'Today'::text, date_trunc('day', NOW())),
           ('seven_days'::text, '7 days'::text, NOW() - interval '7 days'),
           ('thirty_days'::text, '30 days'::text, NOW() - interval '30 days')
         ) AS window_rows(window_key, label, starts_at)
       )
       SELECT
         w.window_key,
         w.label,
         (
           COALESCE(topups.count, 0)
           + COALESCE(provider_payments.count, 0)
           + COALESCE(wallet_payouts.count, 0)
           + COALESCE(match_payouts.count, 0)
           + COALESCE(tournament_payouts.count, 0)
           + COALESCE(match_refunds.count, 0)
           + COALESCE(tournament_refunds.count, 0)
           + COALESCE(match_prize_records.count, 0)
           + COALESCE(tournament_prize_records.count, 0)
           + COALESCE(tournament_entry_records.count, 0)
         )::int AS transaction_count,
         COALESCE(topups.count, 0)::int AS topup_count,
         COALESCE(provider_payments.count, 0)::int AS provider_payment_count,
         (
           COALESCE(wallet_payouts.count, 0)
           + COALESCE(match_payouts.count, 0)
           + COALESCE(tournament_payouts.count, 0)
         )::int AS payout_count,
         (
           COALESCE(match_refunds.count, 0)
           + COALESCE(tournament_refunds.count, 0)
         )::int AS refund_count,
         (
           COALESCE(match_prize_records.count, 0)
           + COALESCE(tournament_prize_records.count, 0)
           + COALESCE(tournament_entry_records.count, 0)
         )::int AS prize_record_count
       FROM windows w
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM wallet_topups wt
         INNER JOIN app_users u ON u.id = wt.user_id
         WHERE wt.status IN ('approved', 'rejected')
           AND wt.reviewed_at >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) topups ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM provider_transactions pt
         LEFT JOIN app_users u ON u.id = pt.user_id
         WHERE pt.status = 'successful'
           AND pt.paid_at >= GREATEST($1::timestamptz, w.starts_at)
           AND (pt.user_id IS NULL OR (${realUserPredicate("u")}))
       ) provider_payments ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM wallet_payout_requests wpr
         INNER JOIN app_users u ON u.id = wpr.user_id
         WHERE wpr.status IN ('requested', 'approved', 'paid', 'rejected', 'failed')
           AND COALESCE(wpr.paid_at, wpr.reviewed_at, wpr.created_at) >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) wallet_payouts ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM match_payouts mp
         INNER JOIN app_users u ON u.id = mp.user_id
         WHERE mp.status IN ('queued', 'completed', 'failed')
           AND COALESCE(mp.completed_at, mp.created_at) >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) match_payouts ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM tournament_payouts tp
         INNER JOIN app_users u ON u.id = tp.user_id
         WHERE tp.status IN ('queued', 'completed', 'failed')
           AND COALESCE(tp.completed_at, tp.created_at) >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) tournament_payouts ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM match_refunds mr
         INNER JOIN app_users u ON u.id = mr.user_id
         WHERE mr.status IN ('queued', 'completed', 'failed')
           AND COALESCE(mr.completed_at, mr.created_at) >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) match_refunds ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM tournament_refunds tr
         INNER JOIN app_users u ON u.id = tr.user_id
         WHERE tr.status IN ('queued', 'completed', 'failed')
           AND COALESCE(tr.completed_at, tr.created_at) >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) tournament_refunds ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM match_settlements ms
         INNER JOIN app_users u ON u.id = ms.winner_user_id
         WHERE ms.status IN ('reserved', 'payout_pending', 'completed')
           AND ms.reserved_at >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) match_prize_records ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM tournament_settlements ts
         WHERE ts.status IN ('payout_pending', 'completed')
           AND ts.reserved_at >= GREATEST($1::timestamptz, w.starts_at)
       ) tournament_prize_records ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM tournament_prize_contributions tpc
         INNER JOIN app_users u ON u.id = tpc.contributor_user_id
         WHERE tpc.source = 'participant_entries'
           AND tpc.status IN ('approved', 'rejected')
           AND tpc.reviewed_at >= GREATEST($1::timestamptz, w.starts_at)
           AND ${realUserPredicate("u")}
       ) tournament_entry_records ON TRUE
       ORDER BY CASE w.window_key
         WHEN 'today' THEN 1
         WHEN 'seven_days' THEN 2
         ELSE 3
       END`,
      [revenueStart]
    );

    const visitorConversionResult = await db.query<Record<string, string | number | null>>(
      `WITH bounds AS (
         SELECT GREATEST($1::timestamptz, NOW() - ($2::int || ' days')::interval) AS starts_at
       ),
       new_users AS (
         SELECT u.*
         FROM app_users u, bounds b
         WHERE u.created_at >= b.starts_at
       ),
       new_production_players AS (
         SELECT u.*
         FROM new_users u
         WHERE ${realUserPredicate("u")}
       ),
       first_action_users AS (
         SELECT DISTINCT u.id
         FROM new_production_players u
         WHERE EXISTS (
           SELECT 1
           FROM analytics_events ae
           WHERE ae.user_id = u.id
             AND ae.event_name <> 'screen.viewed'
             AND ae.occurred_at >= u.created_at
         )
         OR EXISTS (
           SELECT 1
           FROM match_rooms mr
           WHERE mr.created_by_user_id = u.id
             AND mr.created_at >= u.created_at
         )
         OR EXISTS (
           SELECT 1
           FROM match_challenges mc
           WHERE (mc.creator_user_id = u.id OR mc.accepted_by_user_id = u.id)
             AND COALESCE(mc.accepted_at, mc.created_at) >= u.created_at
         )
         OR EXISTS (
           SELECT 1
           FROM match_participants mp
           WHERE mp.user_id = u.id
             AND mp.joined_at >= u.created_at
         )
         OR EXISTS (
           SELECT 1
           FROM tournament_entries te
           WHERE te.captain_user_id = u.id
             AND te.created_at >= u.created_at
         )
         OR EXISTS (
           SELECT 1
           FROM wallet_topups wt
           WHERE wt.user_id = u.id
             AND wt.created_at >= u.created_at
         )
         OR EXISTS (
           SELECT 1
           FROM match_result_claims mrc
           WHERE mrc.claimant_user_id = u.id
             AND mrc.created_at >= u.created_at
         )
       )
       SELECT
         (
           SELECT COUNT(DISTINCT ae.session_id)::int
           FROM analytics_events ae, bounds b
           WHERE ae.platform = 'web'
             AND ae.session_id IS NOT NULL
             AND ae.occurred_at >= b.starts_at
         ) AS web_visitors,
         (
           SELECT COUNT(DISTINCT ae.session_id)::int
           FROM analytics_events ae, bounds b
           WHERE ae.platform = 'web'
             AND ae.user_id IS NULL
             AND ae.session_id IS NOT NULL
             AND ae.occurred_at >= b.starts_at
         ) AS anonymous_web_visitors,
         (SELECT COUNT(*)::int FROM new_users) AS signups,
         (SELECT COUNT(*)::int FROM new_production_players) AS player_signups,
         (
           SELECT COUNT(*)::int
           FROM new_production_players u
           INNER JOIN player_profiles pp ON pp.user_id = u.id
           WHERE pp.profile_completed_at IS NOT NULL
             AND pp.profile_completed_at >= u.created_at
         ) AS profile_ready_users,
         (SELECT COUNT(*)::int FROM first_action_users) AS first_action_users`,
      [activityStart, days]
    );

    const funnelResult = await db.query<Record<string, string | number | null>>(
      `SELECT
         (SELECT COUNT(*) FROM match_rooms mr INNER JOIN app_users u ON u.id = mr.created_by_user_id WHERE mr.created_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS room_created,
         (SELECT COUNT(*) FROM match_challenges mc INNER JOIN app_users u ON u.id = mc.creator_user_id WHERE mc.created_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS challenge_created,
         (SELECT COUNT(*) FROM match_challenges mc INNER JOIN app_users u ON u.id = mc.accepted_by_user_id WHERE mc.accepted_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS challenge_accepted,
         (SELECT COUNT(*) FROM match_participants mp INNER JOIN app_users u ON u.id = mp.user_id WHERE mp.joined_at >= $1::timestamptz AND mp.participant_status = 'joined' AND ${realUserPredicate("u")})::int AS room_joined,
         (SELECT COUNT(*) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.created_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS funding_submitted,
         (SELECT COUNT(*) FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id WHERE wt.reviewed_at >= $1::timestamptz AND wt.status = 'approved' AND ${realUserPredicate("u")})::int AS funding_approved,
         (SELECT COUNT(*) FROM match_state_events mse WHERE mse.to_status = 'active' AND mse.created_at >= $1::timestamptz)::int AS room_active,
         (SELECT COUNT(*) FROM match_result_claims mrc INNER JOIN app_users u ON u.id = mrc.claimant_user_id WHERE mrc.created_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS result_submitted,
         (SELECT COUNT(*) FROM match_result_claims mrc INNER JOIN app_users u ON u.id = mrc.claimant_user_id WHERE mrc.status = 'opponent_disputed' AND mrc.updated_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS result_disputed,
         (SELECT COUNT(*) FROM match_result_claims mrc INNER JOIN app_users u ON u.id = mrc.claimant_user_id WHERE mrc.status = 'admin_approved' AND mrc.resolved_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS result_admin_approved,
         (SELECT COUNT(*) FROM match_settlements ms INNER JOIN app_users u ON u.id = ms.winner_user_id WHERE ms.reserved_at >= $2::timestamptz AND ${realUserPredicate("u")})::int AS settlement_reserved,
         (SELECT COUNT(*) FROM match_settlements ms INNER JOIN app_users u ON u.id = ms.winner_user_id WHERE ms.completed_at >= $2::timestamptz AND ms.status = 'completed' AND ${realUserPredicate("u")})::int AS settlement_completed,
         (SELECT COUNT(*) FROM tournaments t INNER JOIN app_users u ON u.id = t.created_by_user_id WHERE t.created_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS tournament_created,
         (SELECT COUNT(*) FROM tournament_state_events tse WHERE tse.to_status IN ('published', 'registration_open') AND tse.created_at >= $1::timestamptz)::int AS tournament_published,
         (SELECT COUNT(*) FROM tournament_entries te INNER JOIN app_users u ON u.id = te.captain_user_id WHERE te.created_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS tournament_entries,
         (SELECT COUNT(*) FROM tournament_entries te INNER JOIN app_users u ON u.id = te.captain_user_id WHERE te.checked_in_at >= $1::timestamptz AND ${realUserPredicate("u")})::int AS tournament_check_ins,
         (SELECT COUNT(*) FROM tournament_state_events tse WHERE tse.to_status = 'completed' AND tse.created_at >= $1::timestamptz)::int AS tournament_completed`,
      [activityStart, revenueStart]
    );

    const funnelDepthResult = await db.query<Record<string, string | number | null>>(
      `WITH real_rooms AS (
         SELECT mr.*
         FROM match_rooms mr
         INNER JOIN app_users u ON u.id = mr.created_by_user_id
         WHERE mr.created_at >= $1::timestamptz
           AND ${realUserPredicate("u")}
       ),
       real_challenges AS (
         SELECT mc.*
         FROM match_challenges mc
         INNER JOIN app_users u ON u.id = mc.creator_user_id
         WHERE mc.created_at >= $1::timestamptz
           AND ${realUserPredicate("u")}
       ),
       real_tournaments AS (
         SELECT t.*
         FROM tournaments t
         INNER JOIN app_users u ON u.id = t.created_by_user_id
         WHERE t.created_at >= $1::timestamptz
           AND ${realUserPredicate("u")}
       ),
       real_entries AS (
         SELECT te.*
         FROM tournament_entries te
         INNER JOIN app_users u ON u.id = te.captain_user_id
         WHERE te.created_at >= $1::timestamptz
           AND ${realUserPredicate("u")}
       )
       SELECT
         (SELECT COUNT(*) FROM real_rooms)::int AS rooms_created,
         COALESCE((SELECT SUM(max_participants) FROM real_rooms), 0)::int AS possible_player_slots,
         (SELECT COUNT(*) FROM match_participants mp INNER JOIN app_users u ON u.id = mp.user_id WHERE mp.joined_at >= $1::timestamptz AND mp.participant_status = 'joined' AND ${realUserPredicate("u")})::int AS joined_players,
         (SELECT COUNT(*) FROM match_participants mp INNER JOIN app_users u ON u.id = mp.user_id WHERE mp.joined_at >= $1::timestamptz AND mp.funding_status = 'approved' AND ${realUserPredicate("u")})::int AS funded_players,
         (SELECT COUNT(*) FROM match_state_events mse WHERE mse.to_status = 'active' AND mse.created_at >= $1::timestamptz)::int AS active_rooms,
         (SELECT COUNT(*) FROM real_rooms WHERE status = 'completed')::int AS completed_rooms,
         (SELECT COUNT(*) FROM real_challenges)::int AS challenges_created,
         (SELECT COUNT(*) FROM real_challenges WHERE status = 'open')::int AS challenges_open,
         (SELECT COUNT(*) FROM match_challenges mc INNER JOIN app_users u ON u.id = mc.accepted_by_user_id WHERE mc.accepted_at >= $1::timestamptz AND mc.status = 'accepted' AND ${realUserPredicate("u")})::int AS challenges_accepted,
         (SELECT COUNT(*) FROM real_challenges WHERE status = 'expired')::int AS challenges_expired,
         (SELECT COUNT(*) FROM real_challenges WHERE status = 'cancelled')::int AS challenges_cancelled,
         (SELECT COUNT(*) FROM real_tournaments)::int AS tournaments_created,
         (SELECT COUNT(*) FROM real_tournaments WHERE status IN ('published', 'registration_open', 'registration_locked', 'seeding', 'in_progress', 'awaiting_results', 'under_review', 'disputed', 'settlement_pending', 'completed'))::int AS tournaments_published,
         (SELECT COUNT(*) FROM real_tournaments WHERE status = 'registration_open')::int AS tournaments_registration_open,
         (SELECT COUNT(*) FROM real_entries)::int AS tournament_entries,
         (SELECT COUNT(*) FROM real_entries WHERE checked_in_at >= $1::timestamptz)::int AS tournament_checked_in_entries,
         (SELECT COUNT(*) FROM real_entries WHERE status IN ('checked_in', 'seeded', 'active', 'eliminated'))::int AS tournament_active_entries,
         (SELECT COUNT(*) FROM tournament_matches tm INNER JOIN real_tournaments t ON t.id = tm.tournament_id WHERE tm.created_at >= $1::timestamptz)::int AS tournament_matches_created,
         (SELECT COUNT(*) FROM tournament_matches tm INNER JOIN real_tournaments t ON t.id = tm.tournament_id WHERE tm.status = 'completed' AND tm.completed_at >= $1::timestamptz)::int AS tournament_matches_completed,
         (SELECT COUNT(*) FROM real_tournaments WHERE status = 'completed')::int AS tournaments_completed`,
      [activityStart]
    );

    const dailyResult = await db.query<Record<string, string | number>>(
      `WITH days AS (
         SELECT generate_series(
           date_trunc('day', NOW() - (($3::int - 1) || ' days')::interval),
           date_trunc('day', NOW()),
           interval '1 day'
         ) AS day
       )
       SELECT
         d.day::date::text AS day,
         COALESCE(ae.active_users, 0)::int AS active_users,
         COALESCE(ae.sessions, 0)::int AS sessions,
         COALESCE(ae.events, 0)::int AS events,
         COALESCE(rooms.count, 0)::int AS rooms_created,
         COALESCE(challenges.count, 0)::int AS challenges_created,
         COALESCE(entries.count, 0)::int AS tournament_entries,
         COALESCE(topups.amount_minor, 0)::bigint AS approved_player_funds_minor,
         COALESCE(match_commission.amount_minor, 0)::bigint + COALESCE(tournament_commission.amount_minor, 0)::bigint AS trusted_commission_minor
       FROM days d
       LEFT JOIN LATERAL (
         SELECT COUNT(DISTINCT ae.user_id) FILTER (WHERE ae.user_id IS NOT NULL)::int AS active_users,
                COUNT(DISTINCT COALESCE(ae.session_id, ae.id::text))::int AS sessions,
                COUNT(*)::int AS events
         FROM analytics_events ae
         LEFT JOIN app_users u ON u.id = ae.user_id
         WHERE ae.occurred_at >= GREATEST($1::timestamptz, d.day)
           AND ae.occurred_at < d.day + interval '1 day'
           AND (ae.user_id IS NULL OR (${realUserPredicate("u")}))
       ) ae ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM match_rooms mr INNER JOIN app_users u ON u.id = mr.created_by_user_id
         WHERE mr.created_at >= GREATEST($1::timestamptz, d.day)
           AND mr.created_at < d.day + interval '1 day'
           AND ${realUserPredicate("u")}
       ) rooms ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM match_challenges mc INNER JOIN app_users u ON u.id = mc.creator_user_id
         WHERE mc.created_at >= GREATEST($1::timestamptz, d.day)
           AND mc.created_at < d.day + interval '1 day'
           AND ${realUserPredicate("u")}
       ) challenges ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS count
         FROM tournament_entries te INNER JOIN app_users u ON u.id = te.captain_user_id
         WHERE te.created_at >= GREATEST($1::timestamptz, d.day)
           AND te.created_at < d.day + interval '1 day'
           AND ${realUserPredicate("u")}
       ) entries ON TRUE
       LEFT JOIN LATERAL (
         SELECT SUM(wt.amount_minor)::bigint AS amount_minor
         FROM wallet_topups wt INNER JOIN app_users u ON u.id = wt.user_id
         WHERE wt.reviewed_at >= GREATEST($2::timestamptz, d.day)
           AND wt.reviewed_at < d.day + interval '1 day'
           AND wt.status = 'approved'
           AND ${realUserPredicate("u")}
       ) topups ON TRUE
       LEFT JOIN LATERAL (
         SELECT SUM(ms.commission_minor)::bigint AS amount_minor
         FROM match_settlements ms INNER JOIN app_users u ON u.id = ms.winner_user_id
         WHERE ms.reserved_at >= GREATEST($2::timestamptz, d.day)
           AND ms.reserved_at < d.day + interval '1 day'
           AND ms.status IN ('reserved', 'payout_pending', 'completed')
           AND ${realUserPredicate("u")}
       ) match_commission ON TRUE
       LEFT JOIN LATERAL (
         SELECT SUM(ts.commission_minor)::bigint AS amount_minor
         FROM tournament_settlements ts
         WHERE ts.reserved_at >= GREATEST($2::timestamptz, d.day)
           AND ts.reserved_at < d.day + interval '1 day'
           AND ts.status IN ('payout_pending', 'completed')
       ) tournament_commission ON TRUE
       ORDER BY d.day ASC`,
      [activityStart, revenueStart, days]
    );

    const topEventsResult = await db.query<Record<string, string | number>>(
      `SELECT ae.event_name, COUNT(*)::int AS event_count, COUNT(DISTINCT ae.user_id)::int AS user_count
       FROM analytics_events ae
       LEFT JOIN app_users u ON u.id = ae.user_id
       WHERE ae.occurred_at >= GREATEST($1::timestamptz, NOW() - ($2::int || ' days')::interval)
         AND (ae.user_id IS NULL OR (${realUserPredicate("u")}))
       GROUP BY ae.event_name
       ORDER BY event_count DESC, ae.event_name ASC
       LIMIT 12`,
      [activityStart, days]
    );

    const recentEventsResult = await db.query<AnalyticsRecentEventRow>(
      `SELECT ae.id::text, ae.event_name, ae.platform, ae.screen, ae.path, ae.user_id, ae.occurred_at
       FROM analytics_events ae
       LEFT JOIN app_users u ON u.id = ae.user_id
       WHERE ae.occurred_at >= $1::timestamptz
         AND (ae.user_id IS NULL OR (${realUserPredicate("u")}))
       ORDER BY ae.occurred_at DESC, ae.id DESC
       LIMIT 20`,
      [activityStart]
    );

    const excludedUsersResult = await db.query<AnalyticsExcludedUserRow>(
      `SELECT
         aeu.user_id,
         u.email,
         u.display_name,
         u.role::text AS role,
         aeu.reason,
         aeu.created_by_user_id,
         aeu.created_at
       FROM analytics_excluded_users aeu
       LEFT JOIN app_users u ON u.id = aeu.user_id
       ORDER BY aeu.created_at DESC
       LIMIT 25`
    );

    const qualityResult = await db.query<Record<string, string | number>>(
      `SELECT
         (SELECT COUNT(*) FROM analytics_excluded_users)::int AS excluded_users_count,
         (
           SELECT COUNT(*)::int
           FROM analytics_events ae
           INNER JOIN analytics_excluded_users aeu ON aeu.user_id = ae.user_id
           WHERE ae.occurred_at >= NOW() - ($3::int || ' days')::interval
         ) AS explicitly_excluded_events,
         (
           SELECT COUNT(*)::int
           FROM analytics_events ae
           WHERE ae.occurred_at < $1::timestamptz
             AND ae.occurred_at >= NOW() - ($3::int || ' days')::interval
         ) AS pre_cutover_events,
         COALESCE((
           SELECT SUM(wt.amount_minor)
           FROM wallet_topups wt
           INNER JOIN app_users u ON u.id = wt.user_id
           WHERE wt.status = 'approved'
             AND wt.reviewed_at < $2::timestamptz
             AND wt.reviewed_at >= NOW() - ($3::int || ' days')::interval
             AND u.role = 'player'
         ), 0)::bigint AS pre_cutover_approved_player_funds_minor`,
      [activityStart, revenueStart, days]
    );

    return {
      settings,
      kpis: mapKpis(kpiResult.rows[0]),
      revenue: revenueResult.rows.map(mapRevenue),
      revenue_depth: revenueDepthResult.rows.map(mapRevenueDepth),
      transaction_windows: transactionWindowsResult.rows.map(mapTransactionWindow),
      visitor_conversion: mapVisitorConversion(visitorConversionResult.rows[0]),
      funnel: mapFunnel(funnelResult.rows[0]),
      funnel_depth: mapFunnelDepth(funnelDepthResult.rows[0]),
      daily: dailyResult.rows.map((row) => ({
        day: String(row.day),
        active_users: toInt(row.active_users),
        sessions: toInt(row.sessions),
        events: toInt(row.events),
        rooms_created: toInt(row.rooms_created),
        challenges_created: toInt(row.challenges_created),
        tournament_entries: toInt(row.tournament_entries),
        approved_player_funds_minor: toInt(row.approved_player_funds_minor),
        trusted_commission_minor: toInt(row.trusted_commission_minor)
      })),
      top_events: topEventsResult.rows.map((row) => ({
        event_name: String(row.event_name),
        event_count: toInt(row.event_count),
        user_count: toInt(row.user_count)
      })),
      recent_events: recentEventsResult.rows,
      excluded_users: excludedUsersResult.rows,
      quality: {
        excluded_users_count: toInt(qualityResult.rows[0]?.excluded_users_count),
        explicitly_excluded_events: toInt(qualityResult.rows[0]?.explicitly_excluded_events),
        pre_cutover_events: toInt(qualityResult.rows[0]?.pre_cutover_events),
        pre_cutover_approved_player_funds_minor: toInt(qualityResult.rows[0]?.pre_cutover_approved_player_funds_minor)
      }
    };
  }
};
