import { describe, expect, it } from "vitest";
import { createDevAccessToken, verifyDevAccessToken } from "./devAuthTokenService.js";

describe("devAuthTokenService", () => {
  it("creates and verifies a development token", () => {
    const token = createDevAccessToken({
      id: "player-1",
      email: "player@example.com",
      role: "player"
    });

    expect(verifyDevAccessToken(token)).toMatchObject({
      id: "player-1",
      email: "player@example.com",
      role: "player",
      status: "active"
    });
  });

  it("rejects tampered tokens", () => {
    const token = createDevAccessToken({ id: "player-1", role: "player" });
    expect(() => verifyDevAccessToken(`${token}x`)).toThrow("Access token is invalid");
  });
});
