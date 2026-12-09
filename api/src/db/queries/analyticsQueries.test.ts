import { describe, expect, it, vi } from "vitest";
import { analyticsQueries } from "./analyticsQueries.js";
import type { Queryable } from "../dbTypes.js";

function emptyFunnelRow() {
  return {
    room_created: 0,
    challenge_created: 0,
    challenge_accepted: 0,
    room_joined: 0,
    funding_submitted: 0,
    funding_approved: 0,
    room_active: 0,
    result_submitted: 0,
    result_disputed: 0,
    result_admin_approved: 0,
    settlement_reserved: 0,
    settlement_completed: 0,
    tournament_created: 0,
    tournament_published: 0,
    tournament_entries: 0,
    tournament_check_ins: 0,
    tournament_completed: 0
  };
}

function emptyFunnelDepthRow() {
  return {
    rooms_created: 0,
    possible_player_slots: 0,
    joined_players: 0,
    funded_players: 0,
    active_rooms: 0,
    completed_rooms: 0,
    challenges_created: 0,
    challenges_open: 0,
    challenges_accepted: 0,
    challenges_expired: 0,
    challenges_cancelled: 0,
    tournaments_created: 0,
    tournaments_published: 0,
    tournaments_registration_open: 0,
    tournament_entries: 0,
    tournament_checked_in_entries: 0,
    tournament_active_entries: 0,
    tournament_matches_created: 0,
    tournament_matches_completed: 0,
    tournaments_completed: 0
  };
}

function mockAnalyticsDb() {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.includes("FROM analytics_reporting_settings")) {
      return {
        rows: [{
          production_activity_starts_at: "2026-07-29T00:00:00.000Z",
          production_revenue_starts_at: "2026-07-29T01:00:00.000Z",
          note: "Production reporting starts after launch.",
          updated_at: "2026-07-29T00:00:00.000Z"
        }],
        rowCount: 1
      };
    }
    if (sql.includes("AS room_created")) return { rows: [emptyFunnelRow()], rowCount: 1 };
    if (sql.includes("WITH real_rooms AS")) return { rows: [emptyFunnelDepthRow()], rowCount: 1 };
    if (sql.includes("AS excluded_users_count")) {
      return {
        rows: [{
          excluded_users_count: 0,
          explicitly_excluded_events: 0,
          pre_cutover_events: 0,
          pre_cutover_approved_player_funds_minor: 0
        }],
        rowCount: 1
      };
    }
    return { rows: [], rowCount: 0 };
  });

  return { db: { query } as unknown as Queryable, query };
}

function sqlCalls(query: ReturnType<typeof mockAnalyticsDb>["query"]) {
  return query.mock.calls.map((call) => String(call[0]));
}

function paramsCalls(query: ReturnType<typeof mockAnalyticsDb>["query"]) {
  return query.mock.calls.map((call) => call[1]);
}

describe("analyticsQueries", () => {
  it("stores analytics events with JSON metadata and optional entity links", async () => {
    const query = vi.fn(async (_sql: string, _params?: unknown[]) => ({ rows: [{ id: "event-1" }], rowCount: 1 }));
    const db = { query } as unknown as Queryable;

    await analyticsQueries.trackEvent({
      eventName: "wallet.topup_submitted",
      platform: "android",
      userId: "player-1",
      sessionId: "session-123",
      metadata: { surface: "wallet", entry_type: "manual_transfer" },
      occurredAt: "2026-07-29T08:00:00.000Z"
    }, db);

    const call = query.mock.calls[0];
    expect(call).toBeDefined();
    const sql = String(call?.[0]);
    const params = call?.[1] ?? [];
    expect(sql).toContain("INSERT INTO analytics_events");
    expect(params[0]).toBe("wallet.topup_submitted");
    expect(params[2]).toBe("player-1");
    expect(params[11]).toBe(JSON.stringify({ surface: "wallet", entry_type: "manual_transfer" }));
    expect(params[12]).toBe("2026-07-29T08:00:00.000Z");
  });

  it("filters admin, internal, inactive, and explicitly excluded users from activity reporting", async () => {
    const { db, query } = mockAnalyticsDb();

    await analyticsQueries.summary({ days: 28 }, db);

    const allSql = sqlCalls(query).join("\n");
    expect(allSql).toContain("NOT EXISTS (SELECT 1 FROM analytics_excluded_users aeu WHERE aeu.user_id = u.id)");
    expect(allSql).toContain("u.role = 'player'");
    expect(allSql).toContain("u.status = 'active'");
    expect(allSql).toContain("COUNT(DISTINCT session_id) FILTER (WHERE platform = 'web' AND session_id IS NOT NULL)::int AS web_visitors");
    expect(allSql).toContain("COUNT(DISTINCT session_id) FILTER (WHERE platform = 'web' AND user_id IS NULL AND session_id IS NOT NULL)::int AS anonymous_web_visitors");
  });

  it("reports account growth and real production user counts from app users", async () => {
    const { db, query } = mockAnalyticsDb();

    await analyticsQueries.summary({ days: 28 }, db);

    const kpiSql = sqlCalls(query).find((sql) => sql.includes("AS total_users")) ?? "";
    expect(kpiSql).toContain("account_counts AS");
    expect(kpiSql).toContain("COUNT(*)::int AS total_users");
    expect(kpiSql).toContain("COUNT(*) FILTER (WHERE role = 'player')::int AS total_players");
    expect(kpiSql).toContain("created_at >= GREATEST($1::timestamptz");
    expect(kpiSql).toContain("real_users AS");
    expect(kpiSql).toContain("AS real_production_users");
    expect(kpiSql).toContain("NOT EXISTS (SELECT 1 FROM analytics_excluded_users aeu WHERE aeu.user_id = u.id)");
  });

  it("uses production cutover dates for activity and revenue windows", async () => {
    const { db, query } = mockAnalyticsDb();

    await analyticsQueries.summary({ days: 120 }, db);

    const params = paramsCalls(query);
    expect(params[1]).toEqual([
      "2026-07-29T00:00:00.000Z",
      "2026-07-29T01:00:00.000Z",
      90
    ]);
    expect(params[2]).toEqual(["2026-07-29T01:00:00.000Z"]);
    expect(params.filter((callParams) => Array.isArray(callParams) && callParams.length === 3)).toContainEqual([
      "2026-07-29T00:00:00.000Z",
      "2026-07-29T01:00:00.000Z",
      90
    ]);
  });

  it("reports excluded and pre-cutover activity as quality controls", async () => {
    const { db, query } = mockAnalyticsDb();

    await analyticsQueries.summary({ days: 14 }, db);

    const qualitySql = sqlCalls(query).find((sql) => sql.includes("AS excluded_users_count")) ?? "";
    expect(qualitySql).toContain("INNER JOIN analytics_excluded_users aeu ON aeu.user_id = ae.user_id");
    expect(qualitySql).toContain("ae.occurred_at < $1::timestamptz");
    expect(qualitySql).toContain("wt.reviewed_at < $2::timestamptz");
  });

  it("searches admin analytics user candidates across account, profile, and game handle fields", async () => {
    const query = vi.fn(async (_sql: string, _params?: unknown[]) => ({
      rows: [{
        user_id: "player-1",
        email: "player@example.com",
        display_name: "Player One",
        username: "playerone",
        role: "player",
        status: "active",
        moderation_status: "clear",
        primary_game_handle: "P1Handle",
        primary_game_status: "verified",
        analytics_excluded: false
      }],
      rowCount: 1
    }));
    const db = { query } as unknown as Queryable;

    const rows = await analyticsQueries.searchUserCandidates({ query: "player", limit: 8 }, db);

    const sql = String(query.mock.calls[0]?.[0] ?? "");
    expect(sql).toContain("LEFT JOIN player_profiles pp ON pp.user_id = u.id");
    expect(sql).toContain("LEFT JOIN analytics_excluded_users aeu ON aeu.user_id = u.id");
    expect(sql).toContain("FROM user_game_accounts");
    expect(sql).toContain("ga.handle ILIKE");
    expect(query.mock.calls[0]?.[1]).toEqual(["player", 8]);
    expect(rows[0]?.primary_game_handle).toBe("P1Handle");
  });

  it("derives revenue from trusted payment and settlement records instead of analytics events", async () => {
    const { db, query } = mockAnalyticsDb();

    await analyticsQueries.summary({ days: 28 }, db);

    const revenueSql = sqlCalls(query).find((sql) => sql.includes("approved_player_funds_minor")) ?? "";
    expect(revenueSql).toContain("FROM wallet_topups wt");
    expect(revenueSql).toContain("wt.status = 'approved'");
    expect(revenueSql).toContain("FROM provider_transactions pt");
    expect(revenueSql).toContain("pt.status = 'successful'");
    expect(revenueSql).toContain("FROM match_settlements ms");
    expect(revenueSql).toContain("FROM tournament_settlements ts");
    expect(revenueSql).not.toContain("FROM analytics_events");
  });

  it("builds transaction windows from trusted payment records only", async () => {
    const { db, query } = mockAnalyticsDb();

    await analyticsQueries.summary({ days: 28 }, db);

    const transactionSql = sqlCalls(query).find((sql) => sql.includes("AS transaction_count")) ?? "";
    expect(transactionSql).toContain("'today'::text");
    expect(transactionSql).toContain("'seven_days'::text");
    expect(transactionSql).toContain("'thirty_days'::text");
    expect(transactionSql).toContain("FROM wallet_topups wt");
    expect(transactionSql).toContain("wt.status IN ('approved', 'rejected')");
    expect(transactionSql).toContain("FROM provider_transactions pt");
    expect(transactionSql).toContain("pt.status = 'successful'");
    expect(transactionSql).toContain("FROM wallet_payout_requests wpr");
    expect(transactionSql).toContain("FROM match_payouts mp");
    expect(transactionSql).toContain("FROM tournament_payouts tp");
    expect(transactionSql).toContain("FROM match_refunds mr");
    expect(transactionSql).toContain("FROM tournament_refunds tr");
    expect(transactionSql).toContain("FROM match_settlements ms");
    expect(transactionSql).toContain("FROM tournament_settlements ts");
    expect(transactionSql).toContain("FROM tournament_prize_contributions tpc");
    expect(transactionSql).not.toContain("FROM analytics_events");
  });

  it("builds visitor to signup conversion from web sessions, users, profiles, and first product actions", async () => {
    const { db, query } = mockAnalyticsDb();

    await analyticsQueries.summary({ days: 28 }, db);

    const conversionSql = sqlCalls(query).find((sql) => sql.includes("AS profile_ready_users")) ?? "";
    expect(conversionSql).toContain("COUNT(DISTINCT ae.session_id)::int");
    expect(conversionSql).toContain("FROM app_users u, bounds b");
    expect(conversionSql).toContain("new_production_players AS");
    expect(conversionSql).toContain("INNER JOIN player_profiles pp ON pp.user_id = u.id");
    expect(conversionSql).toContain("pp.profile_completed_at IS NOT NULL");
    expect(conversionSql).toContain("first_action_users AS");
    expect(conversionSql).toContain("ae.event_name <> 'screen.viewed'");
    expect(conversionSql).toContain("FROM match_rooms mr");
    expect(conversionSql).toContain("FROM match_challenges mc");
    expect(conversionSql).toContain("FROM match_participants mp");
    expect(conversionSql).toContain("FROM tournament_entries te");
    expect(conversionSql).toContain("FROM wallet_topups wt");
    expect(conversionSql).toContain("FROM match_result_claims mrc");
    expect(conversionSql).toContain("NOT EXISTS (SELECT 1 FROM analytics_excluded_users aeu WHERE aeu.user_id = u.id)");
  });
});
