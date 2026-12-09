import { describe, expect, it, vi } from "vitest";
import { communityMessagingQueries } from "./communityMessagingQueries.js";
import type { Queryable } from "../dbTypes.js";

function mockDb(rows: unknown[] = []) {
  const query = vi.fn(async (_sql: string, _params?: unknown[]) => ({ rows, rowCount: rows.length }));
  return { db: { query } as unknown as Queryable, query };
}

function sqlFrom(query: ReturnType<typeof mockDb>["query"]) {
  return String(query.mock.calls[0]?.[0] ?? "");
}

function paramsFrom(query: ReturnType<typeof mockDb>["query"]) {
  return query.mock.calls[0]?.[1] as unknown[] | undefined;
}

describe("communityMessagingQueries mobile push recipients", () => {
  it("selects only eligible mobile chat push recipients", async () => {
    const { db, query } = mockDb([{ user_id: "recipient-1" }]);

    const rows = await communityMessagingQueries.listMobilePushRecipientsForMessage(
      {
        channelId: "channel-1",
        channelType: "group",
        senderUserId: "sender-1",
        mentionedUserIds: ["recipient-1"],
        activeChannelSuppressionSeconds: 75
      },
      db
    );

    const sql = sqlFrom(query);
    expect(rows).toEqual([{ user_id: "recipient-1" }]);
    expect(sql).toContain("INNER JOIN mobile_push_devices device");
    expect(sql).toContain("device.enabled = true");
    expect(sql).toContain("membership.mobile_push_enabled = true");
    expect(sql).toContain("membership.user_id <> $2");
    expect(sql).toContain("active_presence.user_id IS NULL");
    expect(sql).toContain("membership.last_seen_at IS NULL");
    expect(sql).toContain("membership.last_seen_at < NOW()");
    expect(sql).toContain("membership.notification_level");
    expect(sql).toContain("membership.dm_notification_level");
    expect(sql).toContain("OR membership.user_id = ANY($4::text[])");
    expect(paramsFrom(query)).toEqual(["channel-1", "sender-1", "group", ["recipient-1"], 75]);
  });

  it("selects only browser-enabled web chat push recipients", async () => {
    const { db, query } = mockDb([{ endpoint: "https://push.example.test/1", keys: {}, notification_user_id: "recipient-1" }]);

    await communityMessagingQueries.listPushRecipientsForMessage(
      {
        channelId: "channel-1",
        channelType: "group",
        senderUserId: "sender-1",
        mentionedUserIds: []
      },
      db
    );

    expect(sqlFrom(query)).toContain("membership.browser_push_enabled = true");
    expect(sqlFrom(query)).not.toContain("membership.mobile_push_enabled = true");
  });

  it("clamps invalid active-channel suppression windows before querying", async () => {
    const { db, query } = mockDb();

    await communityMessagingQueries.listMobilePushRecipientsForMessage(
      {
        channelId: "channel-1",
        channelType: "dm",
        senderUserId: "sender-1",
        mentionedUserIds: [],
        activeChannelSuppressionSeconds: -10
      },
      db
    );

    expect(paramsFrom(query)?.at(4)).toBe(0);
  });
});
