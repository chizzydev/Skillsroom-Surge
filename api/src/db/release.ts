import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// One executable release command: platform launchers need not interpret shell operators.
for (const name of ["migrate.js", "bootstrapRelease.js"]) {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(name, import.meta.url))], {
    env: process.env,
    stdio: "inherit",
    timeout: 240000,
  });
  if (result.error || result.status !== 0) {
    process.stderr.write(`Release step failed: ${name}\n`);
    process.exit(result.status || 1);
  }
}
