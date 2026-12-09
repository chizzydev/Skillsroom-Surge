import { createHash } from "node:crypto";
import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dbPool } from "../config/db.js";
import { logger } from "../utils/logger.js";

const compiledMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), "migrations");
const fallbackMigrationsDir = resolve(process.cwd(), "src", "db", "migrations");

async function resolveMigrationsDir() {
  for (const candidate of [compiledMigrationsDir, fallbackMigrationsDir]) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }

  throw new Error(
    `Migration directory not found. Checked: ${compiledMigrationsDir}, ${fallbackMigrationsDir}`
  );
}

function normalizedSql(file: string, sql: string) {
  if (file === "019_realtime_events.sql") {
    return sql
      .replace("match_room_id TEXT REFERENCES match_rooms(id),", "match_room_id UUID REFERENCES match_rooms(id),")
      .replace("tournament_id TEXT REFERENCES tournaments(id),", "tournament_id UUID REFERENCES tournaments(id),");
  }

  return sql;
}

function checksum(sql: string) {
  return createHash("sha256").update(sql).digest("hex");
}

async function ensureMigrationTable() {
  await dbPool.query(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function appliedMigrations() {
  const result = await dbPool.query<{ id: string; checksum: string }>(
    "SELECT id, checksum FROM schema_migrations ORDER BY id ASC"
  );

  return new Map(result.rows.map((row) => [row.id, row.checksum]));
}

export async function runMigrations() {
  const migrationsDir = await resolveMigrationsDir();
  await ensureMigrationTable();
  const applied = await appliedMigrations();
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith(".sql"))
    .sort((left, right) => left.localeCompare(right));

  for (const file of files) {
    const sql = await readFile(join(migrationsDir, file), "utf8");
    const executableSql = normalizedSql(file, sql);
    const currentChecksum = checksum(sql);
    const existingChecksum = applied.get(file);

    if (existingChecksum) {
      if (existingChecksum !== currentChecksum) {
        throw new Error(`Migration checksum mismatch for ${file}. Create a new migration instead of editing history.`);
      }
      continue;
    }

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await client.query(executableSql);
      await client.query(
        "INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)",
        [file, currentChecksum]
      );
      await client.query("COMMIT");
      logger.info({ migration: file }, "Migration applied");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  logger.info({ count: files.length }, "Migrations complete");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigrations()
    .catch((error) => {
      logger.error({ err: error }, "Migration failed");
      process.exitCode = 1;
    })
    .finally(async () => {
      await dbPool.end();
    });
}
