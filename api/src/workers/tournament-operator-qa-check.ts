import { access, readFile } from "node:fs/promises";
import path from "node:path";

type CheckStatus = "pass" | "fail";

type OperatorQaCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  files?: string[];
  endpoints?: string[];
};

type SourceProbe = {
  id: string;
  label: string;
  sourceFile: string;
  symbols: string[];
  endpoints?: string[];
};

async function pathExists(relativePath: string) {
  try {
    await access(path.join(process.cwd(), relativePath));
    return true;
  } catch {
    return false;
  }
}

async function readSource(relativePath: string) {
  return readFile(path.join(process.cwd(), relativePath), "utf8");
}

async function fileCheck(id: string, label: string, files: string[]): Promise<OperatorQaCheck> {
  const missing = [];
  for (const file of files) {
    if (!(await pathExists(file))) missing.push(file);
  }

  return {
    id,
    label,
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Missing files: ${missing.join(", ")}` : "Expected files are present.",
    files
  };
}

async function sourceCheck(probe: SourceProbe): Promise<OperatorQaCheck> {
  let source = "";
  try {
    source = await readSource(probe.sourceFile);
  } catch {
    return {
      id: probe.id,
      label: probe.label,
      status: "fail",
      detail: `Missing source: ${probe.sourceFile}`,
      files: [probe.sourceFile],
      endpoints: probe.endpoints
    };
  }

  const missing = probe.symbols.filter((symbol) => !source.includes(symbol));

  return {
    id: probe.id,
    label: probe.label,
    status: missing.length ? "fail" : "pass",
    detail: missing.length ? `Missing symbols/routes: ${missing.join(", ")}` : "Expected operator surface is wired.",
    files: [probe.sourceFile],
    endpoints: probe.endpoints
  };
}

async function main() {
  const checks = await Promise.all([
    fileCheck("schema", "Tournament database schema coverage", [
      "src/db/migrations/011_tournament_engine_phase_1.sql",
      "src/db/migrations/012_tournament_engine_money_and_scoring_hardening.sql",
      "src/db/migrations/013_tournament_format_expansion.sql",
      "src/db/migrations/014_tournament_match_workspace.sql",
      "src/db/migrations/015_tournament_result_review.sql",
      "src/db/migrations/016_tournament_settlement.sql",
      "src/db/migrations/017_tournament_hosts.sql",
      "src/db/migrations/018_tournament_security_abuse_hardening.sql"
    ]),
    sourceCheck({
      id: "routes",
      label: "Tournament route surface",
      sourceFile: "src/routes/tournaments.ts",
      symbols: [
        '"/"',
        '"/:id"',
        '"/:id/register"',
        '"/:id/check-in"',
        '"/:id/contributions"',
        '"/:id/seeding"',
        '"/:id/structure"',
        '"/:id/match-rooms"',
        '"/:id/cumulative-scores"',
        '"/:id/matches/:matchId/result-review"',
        '"/:id/settlement"',
        '"/:id/refunds"',
        '"/:id/hosts"',
        '"/:id/host-event"',
        '"/admin/contributions"',
        '"/admin/contributions/:id/review"'
      ],
      endpoints: [
        "GET /tournaments",
        "POST /tournaments",
        "GET /tournaments/:id",
        "POST /tournaments/:id/register",
        "POST /tournaments/:id/check-in",
        "POST /tournaments/:id/contributions",
        "POST /tournaments/:id/seeding",
        "POST /tournaments/:id/structure",
        "POST /tournaments/:id/match-rooms",
        "POST /tournaments/:id/cumulative-scores",
        "POST /tournaments/:id/matches/:matchId/result-review",
        "POST /tournaments/:id/settlement",
        "POST /tournaments/:id/refunds",
        "GET /tournaments/:id/hosts",
        "POST /tournaments/:id/hosts",
        "PATCH /tournaments/:id/host-event",
        "GET /tournaments/admin/contributions",
        "POST /tournaments/admin/contributions/:id/review"
      ]
    }),
    sourceCheck({
      id: "controller",
      label: "Tournament controller workflows",
      sourceFile: "src/controllers/tournamentController.ts",
      symbols: [
        "list:",
        "create:",
        "detail:",
        "transition:",
        "register:",
        "checkIn:",
        "submitContribution:",
        "reviewContribution:",
        "seed:",
        "generateStructure:",
        "linkMatchRooms:",
        "applyCumulativeScores:",
        "reviewMatchResult:",
        "reserveSettlement:",
        "reserveRefunds:",
        "listHosts:",
        "grantHost:",
        "updateHostEvent:"
      ]
    }),
    sourceCheck({
      id: "service",
      label: "Tournament service operator lifecycle",
      sourceFile: "src/services/tournamentService.ts",
      symbols: [
        "single_elimination",
        "double_elimination",
        "round_robin",
        "swiss",
        "group_stage_playoffs",
        "league",
        "season",
        "free_for_all",
        "leaderboard",
        "race",
        "time_trial",
        "grand_prix",
        "register:",
        "checkIn:",
        "submitContribution:",
        "reviewContribution:",
        "seed:",
        "generateStructure:",
        "linkMatchRooms:",
        "applyCumulativeScores:",
        "reviewMatchResult:",
        "reserveSettlement:",
        "reserveRefunds:",
        "grantHost:",
        "updateHostManagedEvent:"
      ]
    }),
    sourceCheck({
      id: "validators",
      label: "Tournament validation coverage",
      sourceFile: "src/validators/tournamentValidator.ts",
      symbols: [
        "createTournamentSchema",
        "registerTournamentSchema",
        "submitTournamentContributionSchema",
        "seedTournamentSchema",
        "generateTournamentStructureSchema",
        "linkTournamentMatchRoomsSchema",
        "applyTournamentCumulativeScoresSchema",
        "reviewTournamentMatchResultSchema",
        "reserveTournamentSettlementSchema",
        "reserveTournamentRefundsSchema",
        "grantTournamentHostSchema",
        "updateTournamentHostEventSchema"
      ]
    })
  ]);

  const summary = checks.reduce(
    (totals, check) => {
      totals[check.status] += 1;
      return totals;
    },
    { pass: 0, fail: 0 } as Record<CheckStatus, number>
  );

  const report = {
    phase: "T42",
    name: "Tournament End-to-End Operator QA",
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
