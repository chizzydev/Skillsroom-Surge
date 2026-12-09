import { dbPool } from "../config/db.js";
import { logger } from "../utils/logger.js";
import { pathToFileURL } from "node:url";

const requiredTables = [
  "schema_migrations",
  "security_events",
  "admin_step_up_events",
  "games",
  "match_rulesets",
  "app_users",
  "player_profiles",
  "match_rooms",
  "manual_funding_submissions",
  "manual_funding_reviews",
  "ledger_entries",
  "match_result_claims",
  "match_evidence_items",
  "match_result_responses",
  "match_result_reviews",
  "match_start_confirmations",
  "match_settlements",
  "match_payouts",
  "match_refunds",
  "user_risk_flags",
  "moderation_actions",
  "room_moderation_holds",
  "user_notifications",
  "notification_preferences",
  "mobile_push_devices",
  "mobile_push_outbox",
  "room_invites",
  "activity_feed_items",
  "community_clans",
  "community_clan_members",
  "community_announcements",
  "community_livestream_links",
  "streaming_connected_accounts",
  "streaming_oauth_states",
  "tournament_official_streamers",
  "community_referral_codes",
  "community_referrals",
  "community_referral_events",
  "auth_password_credentials",
  "auth_sessions",
  "auth_google_identities",
  "auth_email_verification_tokens",
  "auth_password_reset_tokens",
  "auth_login_attempts",
  "auth_audit_events",
  "wallet_accounts",
  "wallet_ledger_entries",
  "wallet_topups",
  "wallet_holds",
  "wallet_payout_requests",
  "payment_intents",
  "provider_transactions",
  "payment_webhook_events",
  "player_ladder_snapshots",
  "player_ladder_snapshot_entries",
  "internal_jobs",
  "tournaments",
  "tournament_state_events",
  "tournament_entries",
  "tournament_entry_members",
  "tournament_hosts",
  "tournament_stages",
  "tournament_rounds",
  "tournament_matches",
  "tournament_match_sides",
  "tournament_match_check_ins",
  "tournament_match_result_reviews",
  "tournament_standings",
  "tournament_prize_allocations",
  "tournament_prize_contributions",
  "tournament_settlements",
  "tournament_payouts",
  "tournament_refunds",
  "realtime_events"
];

export async function verifyDatabase() {
  const [tablesResult, gamesResult, migrationsResult] = await Promise.all([
    dbPool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [requiredTables]
    ),
    dbPool.query<{ slug: string; name: string; platform: string; status: string; catalog_order: number }>(
      `SELECT slug, name, platform, status, catalog_order
       FROM games
       ORDER BY catalog_order ASC, slug ASC`
    ),
    dbPool.query<{ id: string }>(
      `SELECT id
       FROM schema_migrations
       ORDER BY id`
    )
  ]);

  const tables = tablesResult.rows.map((row) => row.table_name);
  const missingTables = requiredTables.filter((table) => !tables.includes(table));
  const requiredGameSlugs = ["free-fire", "cod-mobile"];
  const missingGames = requiredGameSlugs.filter((slug) => !gamesResult.rows.some((game) => game.slug === slug));

  if (missingTables.length || missingGames.length) {
    logger.error(
      {
        missing_tables: missingTables,
        missing_games: missingGames,
        games: gamesResult.rows,
        migrations: migrationsResult.rows.map((row) => row.id)
      },
      "Database verification failed"
    );
    process.exitCode = 1;
    return;
  }

  logger.info(
    {
      tables,
      games: gamesResult.rows,
      migrations: migrationsResult.rows.map((row) => row.id)
    },
    "Database verification passed"
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verifyDatabase()
    .catch((error) => {
      logger.error({ err: error }, "Database verification failed");
      process.exitCode = 1;
    })
    .finally(async () => {
      await dbPool.end();
    });
}
