import { describe, expect, it } from "vitest";
import { assertTournamentTransition, listAllowedTournamentTransitions } from "./tournamentStateMachine.js";

describe("tournamentStateMachine", () => {
  it("allows registration to move into seeding through a locked state", () => {
    expect(() => assertTournamentTransition("registration_locked", "seeding")).not.toThrow();
  });

  it("allows admin review to return a tournament to live play", () => {
    expect(() => assertTournamentTransition("under_review", "in_progress")).not.toThrow();
  });

  it("allows accepted results to move toward settlement", () => {
    expect(() => assertTournamentTransition("awaiting_results", "settlement_pending")).not.toThrow();
  });

  it("rejects skipped lifecycle transitions", () => {
    expect(() => assertTournamentTransition("draft", "completed")).toThrow("Cannot transition tournament");
  });

  it("keeps terminal states closed", () => {
    expect(listAllowedTournamentTransitions("completed")).toEqual([]);
    expect(listAllowedTournamentTransitions("cancelled")).toEqual([]);
    expect(listAllowedTournamentTransitions("voided")).toEqual([]);
  });
});
