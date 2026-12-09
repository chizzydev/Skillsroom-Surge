import { describe, expect, it } from "vitest";
import { createStepUpToken, verifyStepUpToken } from "./adminStepUpService.js";

const admin = {
  id: "admin-1",
  role: "admin" as const,
  status: "active" as const,
  email: "admin@example.com",
  sessionId: "session-1"
};

describe("adminStepUpService", () => {
  it("verifies a fresh step-up token", () => {
    const token = createStepUpToken(admin);
    expect(() => verifyStepUpToken(admin, token)).not.toThrow();
  });

  it("rejects a token signed for another admin", () => {
    const token = createStepUpToken(admin);
    expect(() => verifyStepUpToken({ ...admin, id: "admin-2" }, token)).toThrow("invalid");
  });

  it("rejects a token signed for another session", () => {
    const token = createStepUpToken(admin);
    expect(() => verifyStepUpToken({ ...admin, sessionId: "session-2" }, token)).toThrow("invalid");
  });
});
