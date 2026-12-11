import { describe, it, expect } from "vitest";
import { coingeckoSolSnapshot } from "./coingeckoSolSnapshot.js";
import { assertFreshSurgeMarket } from "./surgeEconomicRuntime.js";
describe("CoinGecko timestamped SOL/USD snapshots", () => {
  it("preserves the exact decimal token rather than an IEEE number", () => {
    const snapshot = coingeckoSolSnapshot('{"solana":{"usd":57.599860404162461234,"last_updated_at":1796958404}}');
    expect(snapshot.priceUsd).toBe("57.599860404162461234");
    expect(snapshot.source).toBe("coingecko_simple_price");
    expect(snapshot.timestampKind).toBe("last_updated_at");
  });
  it.each(["{}", "null", '{"solana":{"usd":-1}}', '{"solana":{"usd":1,"usd":2}}', "broken"])(
    "rejects malformed or ambiguous snapshot %s",
    (raw) => {
      expect(() => coingeckoSolSnapshot(raw)).toThrow();
    },
  );
  it.each(['{"solana":{"usd":57}}', '{"solana":{"usd":57,"last_updated_at":0}}'])(
    "never invents a missing market timestamp",
    (raw) => {
      const market = { ...coingeckoSolSnapshot(raw), observedAt: "2026-12-11T03:07:19.000Z" };
      expect(() => assertFreshSurgeMarket(market, new Date("2026-12-11T03:07:19.000Z"))).toThrow("current, non-future");
    },
  );
});
