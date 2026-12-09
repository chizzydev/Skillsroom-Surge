import { access, readFile } from "node:fs/promises";
import path from "node:path";

type CheckStatus = "pass" | "fail";

type LaunchCheck = {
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

async function fileCheck(id: string, label: string, files: string[]): Promise<LaunchCheck> {
  const missing = [];
  for (const file of files) {
    if (!(await pathExists(file))) missing.push(file);
  }

  return {
    id,
    label,
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Missing launch files: ${missing.join(", ")}` : "Launch files are present.",
    files
  };
}

async function packageScriptCheck(requiredScripts: string[]): Promise<LaunchCheck> {
  const packageJson = JSON.parse(await readProjectFile("package.json")) as { scripts?: Record<string, string> };
  const missing = requiredScripts.filter((script) => !packageJson.scripts?.[script]);

  return {
    id: "launch_scripts",
    label: "Launch verification scripts",
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Missing scripts: ${missing.join(", ")}` : "All launch verification scripts are registered.",
    files: ["package.json"]
  };
}

async function docContentCheck(id: string, label: string, file: string, requiredPhrases: string[]): Promise<LaunchCheck> {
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
    detail: missing.length ? `Missing launch checklist coverage: ${missing.join(", ")}` : "Required launch checklist coverage is documented.",
    files: [file]
  };
}

async function main() {
  const checks = await Promise.all([
    packageScriptCheck([
      "typecheck",
      "lint",
      "test",
      "build",
      "db:migrate",
      "db:verify",
      "launch:check",
      "tournament:operator-qa",
      "tournament:launch-checklist"
    ]),
    fileCheck("launch_docs", "Closed-beta launch documents", [
      "docs/tournament-closed-beta-launch-checklist.md",
      "docs/tournament-closed-beta-runbook.md",
      "docs/tournament-end-to-end-operator-qa.md",
      "docs/evidence-retention-policy.md"
    ]),
    docContentCheck("launch_signoffs", "Launch sign-off coverage", "docs/tournament-closed-beta-launch-checklist.md", [
      "Product/Ops sign-off",
      "Risk/Evidence sign-off",
      "Money/Reconciliation sign-off",
      "Technical sign-off",
      "Go/No-Go Decision"
    ]),
    docContentCheck("launch_database", "Database launch coverage", "docs/tournament-closed-beta-launch-checklist.md", [
      "npm run db:migrate",
      "npm run db:verify",
      "tournament schema migrations",
      "rollback"
    ]),
    docContentCheck("launch_money", "Manual money launch coverage", "docs/tournament-closed-beta-launch-checklist.md", [
      "External payment automation remains disabled",
      "manual reconciliation",
      "commission ledger",
      "payout/refund"
    ]),
    docContentCheck("launch_incidents", "Incident launch coverage", "docs/tournament-closed-beta-launch-checklist.md", [
      "Stop advancing tournament state",
      "Preserve evidence",
      "No-go"
    ])
  ]);

  const summary = checks.reduce(
    (totals, check) => {
      totals[check.status] += 1;
      return totals;
    },
    { pass: 0, fail: 0 } as Record<CheckStatus, number>
  );

  const report = {
    phase: "T43",
    name: "Closed Beta Tournament Launch Checklist",
    generated_at: new Date().toISOString(),
    verdict: summary.fail > 0 ? "blocked" : "ready",
    summary,
    checks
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
