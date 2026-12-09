import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../middleware/errorHandler.js";
import { authAdapter } from "../services/authAdapter.js";
import { profileService } from "../services/profileService.js";
import { profilesRouter } from "./profiles.js";

vi.mock("../services/authAdapter.js", () => ({
  authAdapter: {
    verifyAccessToken: vi.fn()
  }
}));

vi.mock("../services/profileService.js", () => ({
  profileService: {
    reviewGameAccount: vi.fn()
  }
}));

function testApp() {
  const app = express();
  app.use(express.json());
  app.use("/profiles", profilesRouter);
  app.use(errorHandler);
  return app;
}

function user(role: "player" | "support" | "moderator" | "admin" | "owner") {
  return {
    id: `${role}-1`,
    email: `${role}@example.com`,
    role,
    status: "active"
  };
}

describe("profile admin routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows moderators to review game handles without admin step-up", async () => {
    vi.mocked(authAdapter.verifyAccessToken).mockResolvedValue(user("moderator") as never);
    vi.mocked(profileService.reviewGameAccount).mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      user_id: "player-1",
      status: "verified"
    } as never);

    const response = await request(testApp())
      .patch("/profiles/admin/game-accounts/11111111-1111-4111-8111-111111111111")
      .set("Authorization", "Bearer moderator-token")
      .send({
        status: "verified",
        verification_notes: "Lobby proof matched the saved handle."
      });

    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
    expect(profileService.reviewGameAccount).toHaveBeenCalledWith(
      expect.objectContaining({ id: "moderator-1", role: "moderator" }),
      {
        accountId: "11111111-1111-4111-8111-111111111111",
        status: "verified",
        verificationNotes: "Lobby proof matched the saved handle."
      }
    );
  });

  it("blocks support users from changing game handle review status", async () => {
    vi.mocked(authAdapter.verifyAccessToken).mockResolvedValue(user("support") as never);

    const response = await request(testApp())
      .patch("/profiles/admin/game-accounts/11111111-1111-4111-8111-111111111111")
      .set("Authorization", "Bearer support-token")
      .send({ status: "verified" });

    expect(response.status).toBe(403);
    expect(response.body.error?.code).toBe("FORBIDDEN");
    expect(profileService.reviewGameAccount).not.toHaveBeenCalled();
  });
});
