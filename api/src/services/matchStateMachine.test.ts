import { describe, expect, it } from "vitest";
import { assertMatchTransition, listAllowedMatchTransitions } from "./matchStateMachine.js";

describe("matchStateMachine", () => {
  it("allows valid transitions", () => {
    expect(() => assertMatchTransition("draft", "open")).not.toThrow();
  });

  it("rejects invalid transitions", () => {
    expect(() => assertMatchTransition("draft", "completed")).toThrow("Cannot transition");
  });

  it("returns allowed transitions for a state", () => {
    expect(listAllowedMatchTransitions("funded")).toContain("active");
  });
});
