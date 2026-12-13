import { randomUUID } from "node:crypto";
import { dbPool } from "../config/db.js";
import { env } from "../config/env.js";
import { seedCoreDomain } from "./seed.js";
import { hashPassword } from "../services/passwordService.js";

// Deployment-only bootstrap. No gameplay, claims, quotes or payments are seeded.
async function bootstrap() {
  if (env.NODE_ENV !== "production" || env.SERVICE_ROLE !== "api")
    throw new Error("RELEASE_BOOTSTRAP_ONLY");
  await seedCoreDomain();
  const password = process.env.RELEASE_BOOTSTRAP_ADMIN_PASSWORD;
  if (!password || password.length < 32)
    throw new Error("RELEASE_BOOTSTRAP_ADMIN_PASSWORD_REQUIRED");
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1949345072)");
    const exists = (
      await client.query(
        "SELECT 1 FROM team_members WHERE is_platform_owner=TRUE",
      )
    ).rowCount;
    if (!exists) {
      const id = randomUUID();
      await client.query(
        "INSERT INTO app_users(id,email,email_verified,display_name,role,status) VALUES($1,'release-operator@skillsroom.local',TRUE,'Release operator','owner','active')",
        [id],
      );
      await client.query(
        "INSERT INTO auth_password_credentials(user_id,password_hash) VALUES($1,$2)",
        [id, await hashPassword(password)],
      );
      await client.query(
        "INSERT INTO team_members(user_id,role,status,is_platform_owner,ownership_percentage,activated_at) VALUES($1,'owner','active',TRUE,100,clock_timestamp())",
        [id],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
void bootstrap()
  .catch(() => {
    process.stderr.write(
      "Release catalog/operator bootstrap failed; details withheld.\n",
    );
    process.exitCode = 1;
  })
  .finally(() => dbPool.end());
