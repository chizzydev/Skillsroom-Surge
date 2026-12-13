import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import express from "express";
import request from "supertest";
vi.mock("../services/ownedAuthService.js", () => ({
  ownedAuthService: {
    completeEmailVerification: vi.fn(async () => ({ email_verified: true })),
    completePasswordReset: vi.fn(async () => {}),
  },
}));
import { ownedAuthService } from "../services/ownedAuthService.js";
import { authLandingRouter } from "./authLanding.js";
import { trustedOrigin } from "../middleware/trustedOrigin.js";
import { env } from "../config/env.js";
import { errorHandler } from "../middleware/errorHandler.js";
const origin = "https://surge-api.example";
const original = { node: env.NODE_ENV, api: env.API_BASE_URL, web: env.WEB_APP_ORIGIN };
const app = express();
app.use(trustedOrigin);
app.use(authLandingRouter);
app.use(errorHandler);
beforeEach(() => {
  vi.clearAllMocks();
  env.NODE_ENV = "production";
  env.API_BASE_URL = origin;
  env.WEB_APP_ORIGIN = origin;
});
afterEach(() => {
  env.NODE_ENV = original.node;
  env.API_BASE_URL = original.api;
  env.WEB_APP_ORIGIN = original.web;
});
describe("hosted verification and password-reset landing", () => {
  it("does not consume a capability on GET, including email-scanner visits", async () => {
    const token = "v".repeat(40);
    const r = await request(app).get("/verify-email").query({ token });
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["referrer-policy"]).toBe("same-origin");
    expect(r.text).toContain('method="post"');
    expect(ownedAuthService.completeEmailVerification).not.toHaveBeenCalled();
  });
  it("escapes query text and rejects missing tokens", async () => {
    expect((await request(app).get("/verify-email")).status).toBe(400);
    const r = await request(app)
      .get("/verify-email")
      .query({ token: "x".repeat(40) + '"><script>alert(1)</script>' });
    expect(r.text).not.toContain("<script>");
  });
  it("validates and consumes only an explicit POST confirmation", async () => {
    const token = "v".repeat(40);
    expect(
      (await request(app).post("/verify-email").set("Origin", origin).type("form").send({ token }))
        .status,
    ).toBe(200);
    expect(ownedAuthService.completeEmailVerification).toHaveBeenCalledOnce();
    expect(
      (
        await request(app)
          .post("/reset-password")
          .set("Origin", origin)
          .type("form")
          .send({ token, password: "short" })
      ).status,
    ).toBe(400);
    expect(ownedAuthService.completePasswordReset).not.toHaveBeenCalled();
  });
  it("keeps external and provenance-free confirmations blocked before consuming a token", async () => {
    for (const path of ["/verify-email", "/reset-password"]) {
      for (const source of ["null", "https://outside.example"]) {
        const response = await request(app).post(path).set("Origin", source).type("form")
          .send({ token: "v".repeat(40), password: "A-New-Test-Password!2026" });
        expect(response.status).toBe(403);
        expect(response.body.error?.code).toBe("CROSS_ORIGIN_MUTATION_BLOCKED");
      }
    }
    expect(ownedAuthService.completeEmailVerification).not.toHaveBeenCalled();
    expect(ownedAuthService.completePasswordReset).not.toHaveBeenCalled();
  });
  it("accepts same-origin form provenance and valid password-reset confirmation", async () => {
    const token = "v".repeat(40);
    expect((await request(app).post("/verify-email").set("Origin", "null")
      .set("Referer", origin + "/verify-email?token=" + token).type("form").send({ token })).status).toBe(200);
    expect((await request(app).post("/reset-password").set("Origin", origin).type("form")
      .send({ token, password: "A-New-Test-Password!2026" })).status).toBe(200);
    expect(ownedAuthService.completeEmailVerification).toHaveBeenCalledOnce();
    expect(ownedAuthService.completePasswordReset).toHaveBeenCalledOnce();
  });
});
