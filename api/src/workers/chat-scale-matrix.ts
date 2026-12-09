import { mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";

type MatrixStep = {
  message_count: number;
  seed_exit_code: number | null;
  load_exit_code: number | null;
  ok: boolean;
};

const messageCounts = (process.env.CHAT_SCALE_MESSAGE_COUNTS ?? "5000,20000,100000")
  .split(",")
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isInteger(value) && value > 0);
const reportDir = process.env.CHAT_SCALE_REPORT_DIR ?? path.join(process.cwd(), "docs", "load-tests");
const durationMs = process.env.CHAT_SCALE_DURATION_MS ?? process.env.CHAT_LOAD_DURATION_MS ?? "10000";
const concurrency = process.env.CHAT_SCALE_CONCURRENCY ?? process.env.CHAT_LOAD_CONCURRENCY ?? "4";
const sseClients = process.env.CHAT_SCALE_SSE_CLIENTS ?? process.env.CHAT_LOAD_SSE_CLIENTS ?? "2";
const mutationPressure = process.env.CHAT_SCALE_MUTATION_PRESSURE ?? process.env.CHAT_LOAD_MUTATION_PRESSURE ?? "off";
const tsxCliPath = path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");

function runTsx(scriptPath: string, env: NodeJS.ProcessEnv) {
  return new Promise<number | null>((resolve) => {
    const child = spawn(process.execPath, [tsxCliPath, scriptPath], {
      cwd: process.cwd(),
      env: { ...process.env, ...env },
      stdio: "inherit"
    });
    child.on("exit", (code) => resolve(code));
  });
}

async function main() {
  if (!messageCounts.length) throw new Error("CHAT_SCALE_MESSAGE_COUNTS must contain at least one positive integer.");

  const steps: MatrixStep[] = [];
  for (const messageCount of messageCounts) {
    console.log(`Chat scale matrix: seeding ${messageCount} messages.`);
    const seedExitCode = await runTsx("src/workers/chat-heavy-fixture.ts", {
      CHAT_HEAVY_MESSAGE_COUNT: String(messageCount)
    });
    if (seedExitCode !== 0) {
      steps.push({ message_count: messageCount, seed_exit_code: seedExitCode, load_exit_code: null, ok: false });
      break;
    }

    console.log(`Chat scale matrix: running load harness against ${messageCount} messages.`);
    const loadExitCode = await runTsx("src/workers/chat-load-harness.ts", {
      CHAT_LOAD_CONCURRENCY: concurrency,
      CHAT_LOAD_DURATION_MS: durationMs,
      CHAT_LOAD_EXPECTED_MESSAGES: String(messageCount),
      CHAT_LOAD_MUTATION_PRESSURE: mutationPressure,
      CHAT_LOAD_SSE_CLIENTS: sseClients
    });
    steps.push({ message_count: messageCount, seed_exit_code: seedExitCode, load_exit_code: loadExitCode, ok: loadExitCode === 0 });
    if (loadExitCode !== 0) break;
  }

  await mkdir(reportDir, { recursive: true });
  const report = {
    started_at: new Date().toISOString(),
    duration_ms: Number(durationMs),
    concurrency: Number(concurrency),
    mutation_pressure: mutationPressure,
    sse_clients: Number(sseClients),
    message_counts: messageCounts,
    steps,
    ok: steps.length === messageCounts.length && steps.every((step) => step.ok)
  };
  const reportPath = path.join(reportDir, `chat-scale-matrix-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await writeFile(path.join(reportDir, "chat-scale-matrix-latest.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`Saved chat scale matrix report: ${reportPath}`);
  if (!report.ok) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
