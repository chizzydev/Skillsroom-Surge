import { dbPool } from "../config/db.js";

const CONFIRMATION = "delete-chat-heavy-fixture";
const DEFAULT_FIXTURE_SLUG = "chat_load_lab";

type CleanupSummaryRow = {
  item: string;
  count: string;
};

type SizeRow = {
  table_name: string;
  total_size: string;
  table_size: string;
  index_size: string;
};

function argValue(name: string) {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function hasFlag(name: string) {
  return process.argv.includes(`--${name}`);
}

const fixtureSlug = argValue("fixture-slug") ?? process.env.CHAT_HEAVY_FIXTURE_SLUG ?? DEFAULT_FIXTURE_SLUG;
const apply = hasFlag("apply");
const vacuum = hasFlag("vacuum");
const confirm = argValue("confirm");

const tablesToMeasure = [
  "chat_messages",
  "realtime_events",
  "chat_message_reactions",
  "chat_attachments",
  "chat_polls",
  "chat_poll_options",
  "chat_poll_votes",
  "chat_message_bookmarks",
  "chat_memberships",
  "chat_presence",
  "chat_channels",
  "app_users",
  "player_profiles",
  "auth_password_credentials"
];

const tablesToVacuum = [
  "chat_messages",
  "realtime_events",
  "chat_message_reactions",
  "chat_attachments",
  "chat_polls",
  "chat_poll_options",
  "chat_poll_votes",
  "chat_message_bookmarks",
  "chat_memberships",
  "chat_presence",
  "chat_channels",
  "app_users",
  "player_profiles",
  "auth_password_credentials"
];

async function sizeReport(): Promise<SizeRow[]> {
  const result = await dbPool.query<SizeRow>(
    `SELECT
       table_name,
       pg_size_pretty(pg_total_relation_size(format('public.%I', table_name)::regclass)) AS total_size,
       pg_size_pretty(pg_relation_size(format('public.%I', table_name)::regclass)) AS table_size,
       pg_size_pretty(pg_indexes_size(format('public.%I', table_name)::regclass)) AS index_size
     FROM unnest($1::text[]) AS table_name
     ORDER BY pg_total_relation_size(format('public.%I', table_name)::regclass) DESC`,
    [tablesToMeasure]
  );
  return result.rows;
}

async function fixtureSummary(): Promise<CleanupSummaryRow[]> {
  const result = await dbPool.query<CleanupSummaryRow>(
    `WITH fixture_channels AS (
       SELECT id
       FROM chat_channels
       WHERE slug = $1 OR metadata->>'fixture' = 'chat-heavy'
     ),
     fixture_users AS (
       SELECT id
       FROM app_users
       WHERE id LIKE 'chat-load-user-%'
          OR email LIKE 'chat-load-%@skillsroom.local'
     ),
     fixture_messages AS (
       SELECT id
       FROM chat_messages
       WHERE metadata->>'fixture' = 'chat-heavy'
          OR channel_id IN (SELECT id FROM fixture_channels)
          OR sender_user_id IN (SELECT id FROM fixture_users)
     ),
     fixture_polls AS (
       SELECT id
       FROM chat_polls
       WHERE metadata->>'fixture' = 'chat-heavy'
          OR channel_id IN (SELECT id FROM fixture_channels)
     )
     SELECT 'fixture_channels' AS item, COUNT(*)::text AS count FROM fixture_channels
     UNION ALL SELECT 'fixture_messages', COUNT(*)::text FROM fixture_messages
     UNION ALL SELECT 'fixture_reactions', COUNT(*)::text FROM chat_message_reactions WHERE metadata->>'fixture' = 'chat-heavy' OR message_id IN (SELECT id FROM fixture_messages)
     UNION ALL SELECT 'fixture_attachments', COUNT(*)::text FROM chat_attachments WHERE metadata->>'fixture' = 'chat-heavy' OR channel_id IN (SELECT id FROM fixture_channels)
     UNION ALL SELECT 'fixture_polls', COUNT(*)::text FROM fixture_polls
     UNION ALL SELECT 'fixture_poll_options', COUNT(*)::text FROM chat_poll_options WHERE poll_id IN (SELECT id FROM fixture_polls)
     UNION ALL SELECT 'fixture_poll_votes', COUNT(*)::text FROM chat_poll_votes WHERE poll_id IN (SELECT id FROM fixture_polls)
     UNION ALL SELECT 'fixture_bookmarks', COUNT(*)::text FROM chat_message_bookmarks WHERE channel_id IN (SELECT id FROM fixture_channels) OR message_id IN (SELECT id FROM fixture_messages)
     UNION ALL SELECT 'fixture_presence', COUNT(*)::text FROM chat_presence WHERE metadata->>'fixture' = 'chat-heavy' OR channel_id IN (SELECT id FROM fixture_channels)
     UNION ALL SELECT 'fixture_memberships', COUNT(*)::text FROM chat_memberships WHERE metadata->>'fixture' = 'chat-heavy' OR channel_id IN (SELECT id FROM fixture_channels) OR user_id IN (SELECT id FROM fixture_users)
     UNION ALL SELECT 'fixture_realtime_events', COUNT(*)::text FROM realtime_events WHERE payload->>'fixture' = 'chat-heavy' OR payload->>'channel_id' IN (SELECT id::text FROM fixture_channels) OR user_id IN (SELECT id FROM fixture_users) OR actor_user_id IN (SELECT id FROM fixture_users) OR entity_id IN (SELECT id::text FROM fixture_messages)
     UNION ALL SELECT 'fixture_users', COUNT(*)::text FROM fixture_users
     UNION ALL SELECT 'fixture_profiles', COUNT(*)::text FROM player_profiles WHERE metadata->>'fixture' = 'chat-heavy' OR user_id IN (SELECT id FROM fixture_users)
     UNION ALL SELECT 'fixture_password_credentials', COUNT(*)::text FROM auth_password_credentials WHERE user_id IN (SELECT id FROM fixture_users)`,
    [fixtureSlug]
  );
  return result.rows;
}

async function nonFixtureSummary() {
  const result = await dbPool.query(
    `WITH fixture_channels AS (
       SELECT id
       FROM chat_channels
       WHERE slug = $1 OR metadata->>'fixture' = 'chat-heavy'
     ),
     fixture_users AS (
       SELECT id
       FROM app_users
       WHERE id LIKE 'chat-load-user-%'
          OR email LIKE 'chat-load-%@skillsroom.local'
     )
     SELECT
       (SELECT COUNT(*)::int FROM chat_messages WHERE NOT (metadata->>'fixture' = 'chat-heavy' OR channel_id IN (SELECT id FROM fixture_channels) OR sender_user_id IN (SELECT id FROM fixture_users))) AS non_fixture_messages,
       (SELECT COUNT(*)::int FROM chat_channels WHERE NOT (slug = $1 OR metadata->>'fixture' = 'chat-heavy')) AS non_fixture_channels,
       (SELECT COUNT(*)::int FROM app_users WHERE id NOT IN (SELECT id FROM fixture_users)) AS non_fixture_users`,
    [fixtureSlug]
  );
  return result.rows;
}

async function applyCleanup() {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '120s'");

    await client.query(
      `CREATE TEMP TABLE cleanup_fixture_channels ON COMMIT DROP AS
       SELECT id
       FROM chat_channels
       WHERE slug = $1 OR metadata->>'fixture' = 'chat-heavy'`,
      [fixtureSlug]
    );
    await client.query(
      `CREATE TEMP TABLE cleanup_fixture_users ON COMMIT DROP AS
       SELECT id
       FROM app_users
       WHERE id LIKE 'chat-load-user-%'
          OR email LIKE 'chat-load-%@skillsroom.local'`
    );
    await client.query(
      `CREATE TEMP TABLE cleanup_fixture_messages ON COMMIT DROP AS
       SELECT id
       FROM chat_messages
       WHERE metadata->>'fixture' = 'chat-heavy'
          OR channel_id IN (SELECT id FROM cleanup_fixture_channels)
          OR sender_user_id IN (SELECT id FROM cleanup_fixture_users)`
    );

    await client.query(
      `DELETE FROM realtime_events
       WHERE payload->>'fixture' = 'chat-heavy'
          OR payload->>'channel_id' IN (SELECT id::text FROM cleanup_fixture_channels)
          OR user_id IN (SELECT id FROM cleanup_fixture_users)
          OR actor_user_id IN (SELECT id FROM cleanup_fixture_users)
          OR entity_id IN (SELECT id::text FROM cleanup_fixture_messages)`
    );
    await client.query(
      `UPDATE chat_channels
       SET last_message_id = NULL,
           updated_at = NOW()
       WHERE id IN (SELECT id FROM cleanup_fixture_channels)`
    );
    await client.query(
      `UPDATE chat_memberships
       SET last_read_message_id = NULL,
           updated_at = NOW()
       WHERE channel_id IN (SELECT id FROM cleanup_fixture_channels)
          OR last_read_message_id IN (SELECT id FROM cleanup_fixture_messages)`
    );
    await client.query("DELETE FROM chat_messages WHERE id IN (SELECT id FROM cleanup_fixture_messages)");
    await client.query("DELETE FROM security_events WHERE actor_user_id IN (SELECT id FROM cleanup_fixture_users) OR target_user_id IN (SELECT id FROM cleanup_fixture_users)");
    await client.query("DELETE FROM activity_feed_items WHERE actor_user_id IN (SELECT id FROM cleanup_fixture_users) OR subject_user_id IN (SELECT id FROM cleanup_fixture_users)");
    await client.query("DELETE FROM chat_channels WHERE id IN (SELECT id FROM cleanup_fixture_channels)");
    await client.query(
      `DELETE FROM wallet_accounts account
       WHERE account.user_id IN (SELECT id FROM cleanup_fixture_users)
         AND NOT EXISTS (SELECT 1 FROM wallet_ledger_entries entry WHERE entry.wallet_account_id = account.id)
         AND NOT EXISTS (SELECT 1 FROM wallet_topups topup WHERE topup.wallet_account_id = account.id)
         AND NOT EXISTS (SELECT 1 FROM wallet_holds hold WHERE hold.wallet_account_id = account.id)
         AND NOT EXISTS (SELECT 1 FROM wallet_payout_requests payout WHERE payout.wallet_account_id = account.id)
         AND NOT EXISTS (SELECT 1 FROM payment_intents intent WHERE intent.wallet_account_id = account.id)`
    );
    await client.query("DELETE FROM auth_password_credentials WHERE user_id IN (SELECT id FROM cleanup_fixture_users)");
    await client.query("DELETE FROM player_profiles WHERE user_id IN (SELECT id FROM cleanup_fixture_users)");
    await client.query(
      `DELETE FROM app_users fixture_user
       WHERE fixture_user.id IN (SELECT id FROM cleanup_fixture_users)
         AND NOT EXISTS (SELECT 1 FROM wallet_accounts account WHERE account.user_id = fixture_user.id)`
    );

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function vacuumTables() {
  for (const table of tablesToVacuum) {
    console.log(`Vacuuming ${table}...`);
    await dbPool.query(`VACUUM (FULL, ANALYZE) ${table}`);
  }
}

async function main() {
  console.log(`Fixture cleanup target: ${fixtureSlug}`);
  console.log(apply ? "Mode: APPLY" : "Mode: DRY RUN");

  console.log("Before cleanup counts:");
  console.table(await fixtureSummary());
  console.log("Non-fixture safety check:");
  console.table(await nonFixtureSummary());
  console.log("Before cleanup sizes:");
  console.table(await sizeReport());

  if (!apply) {
    console.log(`Dry run only. Re-run with --apply --confirm=${CONFIRMATION} to delete fixture rows.`);
    return;
  }

  if (confirm !== CONFIRMATION) {
    throw new Error(`Refusing to delete fixture data without --confirm=${CONFIRMATION}.`);
  }

  await applyCleanup();

  console.log("After delete counts:");
  console.table(await fixtureSummary());

  if (vacuum) {
    await vacuumTables();
    console.log("After vacuum sizes:");
    console.table(await sizeReport());
  } else {
    console.log("Rows were deleted. Run again with --vacuum if the database size report needs immediate physical shrinkage.");
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await dbPool.end();
  });
