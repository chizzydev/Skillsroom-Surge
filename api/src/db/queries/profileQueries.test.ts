import { describe, expect, it, vi } from "vitest";
import { profileQueries } from "./profileQueries.js";
import type { Queryable } from "../dbTypes.js";

describe("profileQueries", () => {
  it("casts game account review status consistently as the enum type", async () => {
    const query = vi.fn(async (_sql: string, _params?: unknown[]) => ({
      rows: [{
        id: "11111111-1111-4111-8111-111111111111",
        user_id: "player-1",
        status: "verified"
      }],
      rowCount: 1
    }));
    const db = { query } as unknown as Queryable;

    await profileQueries.updateGameAccountStatus({
      accountId: "11111111-1111-4111-8111-111111111111",
      status: "verified",
      verificationNotes: "Lobby proof matched.",
      verifiedByUserId: "moderator-1"
    }, db);

    const sql = String(query.mock.calls[0]?.[0] ?? "");
    expect(sql).toContain("status = $2::game_account_status");
    expect(sql).toContain("CASE WHEN $2::game_account_status = 'verified'");
  });
});
