import { access, readFile } from "node:fs/promises";
import path from "node:path";

type CheckStatus = "pass" | "warn" | "fail";

type DryRunCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  files?: string[];
};

async function pathExists(relativePath: string) {
  try {
    await access(path.join(process.cwd(), relativePath));
    return true;
  } catch {
    return false;
  }
}

async function readProjectFile(relativePath: string) {
  return readFile(path.join(process.cwd(), relativePath), "utf8");
}

async function fileCheck(id: string, label: string, files: string[]): Promise<DryRunCheck> {
  const missing = [];
  for (const file of files) {
    if (!(await pathExists(file))) missing.push(file);
  }

  return {
    id,
    label,
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Missing dry-run files: ${missing.join(", ")}` : "Dry-run files are present.",
    files
  };
}

async function scriptCheck(requiredScripts: string[]): Promise<DryRunCheck> {
  const packageJson = JSON.parse(await readProjectFile("package.json")) as { scripts?: Record<string, string> };
  const missing = requiredScripts.filter((script) => !packageJson.scripts?.[script]);

  return {
    id: "dry_run_scripts",
    label: "Dry-run verification scripts",
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Missing scripts: ${missing.join(", ")}` : "Dry-run verification scripts are registered.",
    files: ["package.json"]
  };
}

async function docCheck(id: string, label: string, file: string, requiredPhrases: string[]): Promise<DryRunCheck> {
  let source = "";
  try {
    source = await readProjectFile(file);
  } catch {
    return {
      id,
      label,
      status: "fail",
      detail: `Missing document: ${file}`,
      files: [file]
    };
  }

  const missing = requiredPhrases.filter((phrase) => !source.includes(phrase));

  return {
    id,
    label,
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Missing dry-run coverage: ${missing.join(", ")}` : "Required dry-run coverage is documented.",
    files: [file]
  };
}

async function main() {
  const checks = await Promise.all([
    scriptCheck(["tournament:operator-qa", "tournament:launch-checklist", "tournament:dry-run-check"]),
    fileCheck("dry_run_docs", "Live dry-run documents", [
      "docs/tournament-live-closed-beta-dry-run.md",
      "docs/tournament-closed-beta-launch-checklist.md",
      "docs/tournament-end-to-end-operator-qa.md",
      "docs/tournament-closed-beta-runbook.md"
    ]),
    docCheck("dry_run_api", "API dry-run coverage", "docs/tournament-live-closed-beta-dry-run.md", [
      "npm run db:migrate",
      "npm run db:verify",
      "GET /tournaments",
      "POST /tournaments/:id/structure",
      "POST /tournaments/:id/match-rooms",
      "POST /tournaments/:id/matches/:matchId/result-review",
      "POST /tournaments/:id/settlement"
    ]),
    docCheck("dry_run_money", "Money dry-run coverage", "docs/tournament-live-closed-beta-dry-run.md", [
      "manual reconciliation",
      "commission ledger",
      "payout/refund",
      "External payment automation remains disabled"
    ]),
    docCheck("dry_run_incident", "Incident dry-run coverage", "docs/tournament-live-closed-beta-dry-run.md", [
      "Stop advancing tournament state",
      "Preserve evidence",
      "Rollback/Stop Notes",
      "No-go"
    ])
  ]);

  const manualRunWarning: DryRunCheck = {
    id: "manual_mutation_rehearsal",
    label: "Manual mutation rehearsal required",
    status: "warn",
    detail: "This gate verifies the dry-run packet. Operators must still perform the rehearsal against the intended closed-beta database."
  };

  const allChecks = [...checks, manualRunWarning];
  const summary = allChecks.reduce(
    (totals, check) => {
      totals[check.status] += 1;
      return totals;
    },
    { pass: 0, warn: 0, fail: 0 } as Record<CheckStatus, number>
  );

  const report = {
    phase: "T44",
    name: "Live Closed Beta Tournament Dry Run",
    generated_at: new Date().toISOString(),
    verdict: summary.fail > 0 ? "blocked" : summary.warn > 0 ? "ready_for_manual_rehearsal" : "ready",
    summary,
    checks: allChecks
  };

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

  if (summary.fail > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
