import { AppError } from "../utils/AppError.js";

// Preserve the provider's decimal token before JSON number conversion can round it.
export function coingeckoSolSnapshot(raw: string) {
  let body: { solana?: { usd?: unknown; last_updated_at?: unknown } };
  try {
    body = JSON.parse(raw);
  } catch {
    throw new AppError("CoinGecko returned an invalid price snapshot.", 502, "SURGE_COINGECKO_PRICE_INVALID");
  }
  const prices = [
    ...raw.matchAll(/"usd"\s*:\s*(?:"(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)"|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?))\s*[,}]/g),
  ];
  if (!body?.solana || !["string", "number"].includes(typeof body.solana.usd) || prices.length !== 1)
    throw new AppError("CoinGecko returned no unambiguous SOL/USD price.", 502, "SURGE_COINGECKO_PRICE_INVALID");
  return {
    priceUsd: prices[0]![1] ?? prices[0]![2]!,
    marketTimestamp: Number(body.solana.last_updated_at),
    timestampKind: "last_updated_at" as const,
    source: "coingecko_simple_price" as const,
  };
}
