import { describe, expect, it } from "vitest";
import {
  applyTournamentCumulativeScoresSchema,
  createTournamentSchema,
  generateTournamentStructureSchema,
  linkTournamentMatchRoomsSchema,
  seedTournamentSchema,
  submitTournamentContributionSchema,
  transitionTournamentSchema
} from "./tournamentValidator.js";

const proofFileUrl = "/api/evidence-files/evidence-v1_tournament123_user456_11111111-1111-4111-8111-111111111111.png";

describe("tournamentValidator", () => {
  it("accepts an advanced hybrid team tournament", () => {
    const parsed = createTournamentSchema.parse({
      title: "Lagos Mobile Masters",
      game_slug: "cod-mobile",
      ruleset_slug: "cod-mobile-1v1-beta",
      format: "group_stage_playoffs",
      entry_type: "team",
      fee_mode: "hybrid",
      scoring_mode: "points",
      prize_distribution_mode: "custom_percentage",
      entry_fee_amount_minor: 100000,
      sponsored_prize_pool_minor: 5000000,
      max_entries: 32,
      team_size_min: 4,
      team_size_max: 6
    });

    expect(parsed.format).toBe("group_stage_playoffs");
    expect(parsed.fee_mode).toBe("hybrid");
  });

  it("accepts cumulative scoring formats", () => {
    const parsed = createTournamentSchema.parse({
      title: "Battle Royale Kill Race",
      game_slug: "cod-mobile",
      format: "free_for_all",
      scoring_mode: "cumulative_score",
      max_entries: 100
    });

    expect(parsed.scoring_mode).toBe("cumulative_score");
  });

  it("rejects paid tournaments without an entry fee", () => {
    expect(() =>
      createTournamentSchema.parse({
        title: "Paid Cup",
        game_slug: "cod-mobile",
        format: "single_elimination",
        fee_mode: "paid",
        max_entries: 16
      })
    ).toThrow();
  });

  it("rejects solo tournaments with team sizing", () => {
    expect(() =>
      createTournamentSchema.parse({
        title: "Solo Cup",
        game_slug: "cod-mobile",
        format: "single_elimination",
        entry_type: "solo",
        max_entries: 16,
        team_size_min: 2,
        team_size_max: 2
      })
    ).toThrow();
  });

  it("validates transition payloads", () => {
    const parsed = transitionTournamentSchema.parse({
      to_status: "registration_open",
      reason: "registration window opened"
    });

    expect(parsed.to_status).toBe("registration_open");
  });

  it("accepts automated seed modes", () => {
    const parsed = seedTournamentSchema.parse({
      mode: "reputation",
      reason: "seed by captain reputation"
    });

    expect(parsed.mode).toBe("reputation");
  });

  it("requires manual seed entry IDs", () => {
    expect(() =>
      seedTournamentSchema.parse({
        mode: "manual",
        reason: "manual bracket correction"
      })
    ).toThrow();
  });

  it("validates structure generation payloads", () => {
    const parsed = generateTournamentStructureSchema.parse({
      force: "true",
      reason: "generate bracket structure"
    });

    expect(parsed.force).toBe(true);
  });

  it("validates match room linking payloads", () => {
    const parsed = linkTournamentMatchRoomsSchema.parse({
      reason: "link first round match rooms"
    });

    expect(parsed.reason).toBe("link first round match rooms");
  });

  it("validates cumulative scoring payloads", () => {
    const parsed = applyTournamentCumulativeScoresSchema.parse({
      match_id: "11111111-1111-4111-8111-111111111111",
      results: [
        {
          entry_id: "22222222-2222-4222-8222-222222222222",
          placement: 1,
          score: 45,
          kills: 12,
          time_ms: 76543
        },
        {
          entry_id: "33333333-3333-4333-8333-333333333333",
          placement: 2,
          score: 32,
          kills: 7
        }
      ]
    });

    expect(parsed.results).toHaveLength(2);
    expect(parsed.reason).toBe("cumulative_scores_applied");
  });

  it("accepts hardened tournament contribution proof files", () => {
    const parsed = submitTournamentContributionSchema.parse({
      source: "sponsor_contribution",
      amount_minor: 500000,
      collection_bank_name: "Opay",
      collection_account_number: "8134979631",
      collection_account_name: "Chizaram Anthony Chukwuka",
      proof_url: proofFileUrl
    });

    expect(parsed.proof_url).toBe(proofFileUrl);
  });

  it("rejects loose tournament contribution proof paths", () => {
    expect(() =>
      submitTournamentContributionSchema.parse({
        source: "sponsor_contribution",
        amount_minor: 500000,
        proof_url: "/api/evidence-files/tournament-proof.png"
      })
    ).toThrow();
  });
});
