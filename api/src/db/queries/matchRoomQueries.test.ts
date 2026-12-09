import { describe, expect, it, vi } from "vitest";
import { matchRoomQueries } from "./matchRoomQueries.js";
import type { Queryable } from "../dbTypes.js";

function mockDb() {
  const query = vi.fn(async (_sql: string, _params?: unknown[]) => ({ rows: [], rowCount: 0 }));
  return { db: { query } as unknown as Queryable, query };
}

function sqlFrom(query: ReturnType<typeof mockDb>["query"]) {
  return String(query.mock.calls[0]?.[0] ?? "");
}

function paramsFrom(query: ReturnType<typeof mockDb>["query"]) {
  return query.mock.calls[0]?.[1] as unknown[] | undefined;
}

describe("matchRoomQueries open room expiry guards", () => {
  it("keeps expired open rooms out of Home playable previews", async () => {
    const { db, query } = mockDb();

    await matchRoomQueries.listOpenPlayablePreviews("user-1", 4, db);

    expect(sqlFrom(query)).toContain("mr.status = 'open'");
    expect(sqlFrom(query)).toContain("mr.expires_at IS NULL OR mr.expires_at > NOW()");
  });

  it("keeps expired open rooms out of user action previews", async () => {
    const { db, query } = mockDb();

    await matchRoomQueries.listUserActionPreviews("user-1", 6, db);

    expect(sqlFrom(query)).toContain("mr.status <> 'open'");
    expect(sqlFrom(query)).toContain("mr.expires_at IS NULL");
    expect(sqlFrom(query)).toContain("mr.expires_at > NOW()");
  });

  it("keeps the user's expired H2H challenge rooms available in paged lobby history", async () => {
    const { db, query } = mockDb();

    await matchRoomQueries.listLobbySummaryPage({ actorUserId: "user-1", limit: 10 }, db);

    expect(sqlFrom(query)).toContain("mr.status <> 'open'");
    expect(sqlFrom(query)).toContain("mr.expires_at IS NULL");
    expect(sqlFrom(query)).toContain("mr.expires_at > NOW()");
    expect(sqlFrom(query)).toContain("mr.metadata->>'product_surface' = 'challenge_marketplace'");
    expect(sqlFrom(query)).toContain("mr.created_by_user_id = $2");
    expect(paramsFrom(query)?.at(6)).toBe(true);
  });

  it("keeps explicit Open lobby filters limited to active joinable rooms", async () => {
    const { db, query } = mockDb();

    await matchRoomQueries.listLobbySummaryPage({ actorUserId: "user-1", status: "open", limit: 10 }, db);

    expect(sqlFrom(query)).toContain("$7::boolean");
    expect(paramsFrom(query)?.at(6)).toBe(false);
  });
});
