import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorHandler } from "./errorHandler.js";
import { validateRequest } from "./validateRequest.js";

function testApp() {
  const app = express();
  app.get(
    "/rooms",
    validateRequest({
      query: z.object({
        status: z.enum(["open", "pending"]).optional()
      })
    }),
    (_req, res) => res.json({ ok: true })
  );
  app.use(errorHandler);
  return app;
}

describe("validateRequest", () => {
  it("validates GET query params without mutating Express query internals", async () => {
    const response = await request(testApp()).get("/rooms?status=open");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it("returns validation details for invalid query params", async () => {
    const response = await request(testApp()).get("/rooms?status=closed");

    expect(response.status).toBe(400);
    expect(response.body.ok).toBe(false);
    expect(response.body.error?.code).toBe("VALIDATION_ERROR");
    expect(response.body.error?.details?.issues?.[0]?.path).toEqual(["status"]);
  });
});
