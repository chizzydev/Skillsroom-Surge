import { dbPool } from "../config/db.js";

const CONFIRMATION = "delete-synthetic-test-accounts";
const SYNTHETIC_EMAIL_PREDICATE = `
  LOWER(COALESCE(email, '')) LIKE '%@skillrooms.local'
  OR LOWER(COALESCE(email, '')) LIKE '%@skillrooms.test'
  OR LOWER(COALESCE(email, '')) LIKE '%@example.com'
`;

type SummaryRow = {
  item: string;
  count: string;
};

function argValue(name: string) {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function hasFlag(name: string) {
  return process.argv.includes(`--${name}`);
}

const apply = hasFlag("apply");
const vacuum = hasFlag("vacuum");
const confirm = argValue("confirm");

const tablesToVacuum = [
  "app_users",
  "auth_sessions",
  "auth_login_attempts",
  "auth_password_credentials",
  "player_profiles",
  "realtime_events",
  "tournaments",
  "tournament_entries",
  "tournament_entry_members",
  "wallet_accounts"
];

async function summary(): Promise<SummaryRow[]> {
  const result = await dbPool.query<SummaryRow>(
    `WITH synthetic_users AS (
       SELECT id
       FROM app_users
       WHERE ${SYNTHETIC_EMAIL_PREDICATE}
     ),
     synthetic_tournaments AS (
       SELECT tournament.id
       FROM tournaments tournament
       WHERE tournament.metadata->>'source' = 'visual_qa_seed'
         AND EXISTS (
           SELECT 1 FROM tournament_entries entry
           WHERE entry.tournament_id = tournament.id
         )
         AND NOT EXISTS (
           SELECT 1
           FROM tournament_entries entry
           WHERE entry.tournament_id = tournament.id
             AND entry.captain_user_id NOT IN (SELECT id FROM synthetic_users)
         )
     )
     SELECT 'synthetic_accounts' AS item, COUNT(*)::text AS count FROM synthetic_users
     UNION ALL SELECT 'active_synthetic_accounts', COUNT(*)::text FROM app_users WHERE id IN (SELECT id FROM synthetic_users) AND status <> 'disabled'
     UNION ALL SELECT 'synthetic_auth_sessions', COUNT(*)::text FROM auth_sessions WHERE user_id IN (SELECT id FROM synthetic_users)
     UNION ALL SELECT 'synthetic_login_attempts', COUNT(*)::text FROM auth_login_attempts WHERE user_id IN (SELECT id FROM synthetic_users) OR ${SYNTHETIC_EMAIL_PREDICATE}
     UNION ALL SELECT 'synthetic_realtime_events', COUNT(*)::text FROM realtime_events WHERE user_id IN (SELECT id FROM synthetic_users) OR actor_user_id IN (SELECT id FROM synthetic_users)
     UNION ALL SELECT 'synthetic_wallet_accounts', COUNT(*)::text FROM wallet_accounts WHERE user_id IN (SELECT id FROM synthetic_users)
     UNION ALL SELECT 'synthetic_visual_qa_tournaments', COUNT(*)::text FROM synthetic_tournaments
     UNION ALL SELECT 'remaining_accounts', COUNT(*)::text FROM app_users WHERE id NOT IN (SELECT id FROM synthetic_users)`,
  );
  return result.rows;
}

async function syntheticAccountList() {
  const result = await dbPool.query(
    `SELECT id, email, role, status, created_at
     FROM app_users
     WHERE ${SYNTHETIC_EMAIL_PREDICATE}
     ORDER BY LOWER(email)`
  );
  return result.rows;
}

async function assertWalletsAreEmpty() {
  const result = await dbPool.query<{ count: string }>(
    `WITH synthetic_users AS (
       SELECT id FROM app_users WHERE ${SYNTHETIC_EMAIL_PREDICATE}
     )
     SELECT COUNT(*)::text AS count
     FROM wallet_accounts account
     WHERE account.user_id IN (SELECT id FROM synthetic_users)
       AND (
         account.available_balance_minor <> 0
         OR account.locked_balance_minor <> 0
         OR account.winnings_balance_minor <> 0
         OR EXISTS (SELECT 1 FROM wallet_ledger_entries entry WHERE entry.wallet_account_id = account.id)
         OR EXISTS (SELECT 1 FROM wallet_topups topup WHERE topup.wallet_account_id = account.id)
         OR EXISTS (SELECT 1 FROM wallet_holds hold WHERE hold.wallet_account_id = account.id)
         OR EXISTS (SELECT 1 FROM wallet_payout_requests payout WHERE payout.wallet_account_id = account.id)
         OR EXISTS (SELECT 1 FROM payment_intents intent WHERE intent.wallet_account_id = account.id)
       )`
  );

  if (Number.parseInt(result.rows[0]?.count ?? "0", 10) > 0) {
    throw new Error("Refusing to delete a synthetic account with wallet balances or payment history.");
  }
}

async function applyCleanup() {
  await assertWalletsAreEmpty();

  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '120s'");

    await client.query(
      `CREATE TEMP TABLE cleanup_synthetic_users ON COMMIT DROP AS
       SELECT id, email
       FROM app_users
       WHERE ${SYNTHETIC_EMAIL_PREDICATE}`
    );
    await client.query(
      `CREATE TEMP TABLE cleanup_synthetic_tournaments ON COMMIT DROP AS
       SELECT tournament.id
       FROM tournaments tournament
       WHERE tournament.metadata->>'source' = 'visual_qa_seed'
         AND EXISTS (
           SELECT 1 FROM tournament_entries entry
           WHERE entry.tournament_id = tournament.id
         )
         AND NOT EXISTS (
           SELECT 1
           FROM tournament_entries entry
           WHERE entry.tournament_id = tournament.id
             AND entry.captain_user_id NOT IN (SELECT id FROM cleanup_synthetic_users)
         )`
    );

    await client.query(
      `DELETE FROM realtime_events
       WHERE user_id IN (SELECT id FROM cleanup_synthetic_users)
          OR actor_user_id IN (SELECT id FROM cleanup_synthetic_users)`
    );
    await client.query(
      `DELETE FROM auth_login_attempts
       WHERE user_id IN (SELECT id FROM cleanup_synthetic_users)
          OR LOWER(COALESCE(email, '')) LIKE '%@skillrooms.local'
          OR LOWER(COALESCE(email, '')) LIKE '%@skillrooms.test'
          OR LOWER(COALESCE(email, '')) LIKE '%@example.com'`
    );
    await client.query("DELETE FROM tournaments WHERE id IN (SELECT id FROM cleanup_synthetic_tournaments)");
    await client.query("DELETE FROM wallet_accounts WHERE user_id IN (SELECT id FROM cleanup_synthetic_users)");
    await client.query("DELETE FROM app_users WHERE id IN (SELECT id FROM cleanup_synthetic_users)");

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
  console.log(apply ? "Mode: APPLY" : "Mode: DRY RUN");
  console.log("Synthetic account domains: skillrooms.local, skillrooms.test, example.com");
  console.log("Matching accounts:");
  console.table(await syntheticAccountList());
  console.log("Cleanup summary:");
  console.table(await summary());

  if (!apply) {
    console.log(`Dry run only. Re-run with --apply --confirm=${CONFIRMATION} to delete synthetic accounts and their test data.`);
    return;
  }
  if (confirm !== CONFIRMATION) {
    throw new Error(`Refusing to delete synthetic accounts without --confirm=${CONFIRMATION}.`);
  }

  await applyCleanup();
  console.log("After cleanup:");
  console.table(await summary());

  if (vacuum) {
    await vacuumTables();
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
