import { describe, expect, it } from "vitest";
import { buildPlayerMissions } from "./playerHomeService.js";

describe("buildPlayerMissions", () => {
  it("turns player activity into clear mission progress", () => {
    const missions = buildPlayerMissions({
      profileComplete: true,
      completedMatches: 1,
      tournamentEntries: 0,
      verifiedMatchWins: 2,
      invitesSent: 1
    });

    expect(missions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: "complete_profile", progress: 1, target: 1, completed: true }),
        expect.objectContaining({ key: "finish_first_match", progress: 1, target: 1, completed: true }),
        expect.objectContaining({ key: "join_tournament", progress: 0, target: 1, completed: false }),
        expect.objectContaining({ key: "win_3_verified_matches", progress: 2, target: 3, completed: false }),
        expect.objectContaining({ key: "invite_player", progress: 1, target: 1, completed: true })
      ])
    );
  });

  it("caps progress at the mission target", () => {
    const mission = buildPlayerMissions({
      profileComplete: true,
      completedMatches: 7,
      tournamentEntries: 3,
      verifiedMatchWins: 10,
      invitesSent: 4
    }).find((item) => item.key === "win_3_verified_matches");

    expect(mission).toMatchObject({ progress: 3, target: 3, completed: true });
  });
});
