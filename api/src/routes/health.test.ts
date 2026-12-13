import { beforeEach, describe, it, expect, vi } from "vitest";
import express from "express";
import request from "supertest";
vi.mock("../config/db.js", () => ({ dbPool: { query: vi.fn() } }));
vi.mock("../db/migrate.js", () => ({
  verifyMigrationCompatibility: vi.fn(async () => ({
    count: 101,
    latest: "099_release_operations.sql",
  })),
}));
import { dbPool } from "../config/db.js";
import { healthRouter } from "./health.js";
const app = express();
app.use("/health", healthRouter);
beforeEach(() => vi.clearAllMocks());
describe("release liveness and readiness", () => {
  it("liveness survives a database outage without querying the database", async () => {
    vi.mocked(dbPool.query).mockRejectedValue(Error("DB outage"));
    expect((await request(app).get("/health/live")).status).toBe(200);
    expect(dbPool.query).not.toHaveBeenCalled();
  });
  it("readiness rejects a database outage without leaking connection details", async () => {
    vi.mocked(dbPool.query).mockRejectedValue(
      Error("private connection details"),
    );
    const r = await request(app).get("/health/ready");
    expect(r.status).toBe(503);
    expect(r.text).not.toContain("private connection");
  });
  it("reports observed worker degradation separately from healthy DB/schema serving", async () => {
    vi.mocked(dbPool.query).mockResolvedValue({ rows: [] } as never);
    const r = await request(app).get("/health/ready");
    expect(r.status).toBe(200);
    expect((r.body.data as { workerState: string }).workerState).toBe(
      "degraded",
    );
  });
});
