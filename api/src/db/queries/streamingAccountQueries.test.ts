import { describe, expect, it } from "vitest";
import { streamingAccountQueries } from "./streamingAccountQueries.js";
import type { Queryable } from "../dbTypes.js";

describe("streaming account queries", () => {
  it("ignores revoked accounts when checking channel ownership", async () => {
    let sql = "";
    const db: Queryable = {
      query: (async (text: unknown) => {
        sql = String(text);
        return { rows: [] };
      }) as Queryable["query"]
    };

    const account = await streamingAccountQueries.findByProviderAccount("youtube", "manual:skillsroom", db);

    expect(account).toBeNull();
    expect(sql).toContain("status <> 'revoked'");
  });
});
