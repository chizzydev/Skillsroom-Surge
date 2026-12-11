import type { AuthenticatedUser } from "../types/auth.js";
import { surgeRewardEntitlementQueries } from "../db/queries/surgeRewardEntitlementQueries.js";
import { assertSurgePayable, withSurgeEconomicLock } from "./surgeEconomicLock.js";
import { canonicalQuotePrice, calculateRewardLamports } from "./surgeRewardQuotePolicy.js";
import { assertFreshSurgeMarket, surgeEconomicRuntime, type SurgeEconomicRuntime } from "./surgeEconomicRuntime.js";
import { AppError } from "../utils/AppError.js";
import { realtimeEventService } from "./realtimeEventService.js";

export function createSurgeRewardQuoteService(runtime: SurgeEconomicRuntime = surgeEconomicRuntime) {
  return {
    quoteEntitlement: async (id: string, actor: AuthenticatedUser) =>
      withSurgeEconomicLock(id, actor.id, async (client) => {
        await runtime.checkpoint("quote.locked", { entitlementId: id });
        const before = (await surgeRewardEntitlementQueries.findByIdForRecipient(id, actor.id, client))!;
        if (before.status !== "paid") await assertSurgePayable(id, actor.id, client);
        if (before.status !== "pending_quote") {
          if (before.status !== "cancelled" && before.quote_price_usd && before.reward_lamports)
            return { entitlement: before, quote_locked: false, reused: true };
          throw new AppError(
            "This reward cannot be quoted in its current state.",
            409,
            "SURGE_REWARD_QUOTE_NOT_AVAILABLE",
          );
        }
        const market = await runtime.market(client);
        assertFreshSurgeMarket(market, runtime.now());
        let price: string, lamports: number;
        try {
          price = canonicalQuotePrice(market.priceUsd);
          lamports = calculateRewardLamports(before.reference_reward_usd, price);
        } catch {
          throw new AppError("CoinGecko returned an invalid quote amount.", 502, "SURGE_COINGECKO_PRICE_INVALID");
        }
        await client.query("BEGIN");
        await assertSurgePayable(id, actor.id, client);
        const quoted = await surgeRewardEntitlementQueries.lockQuoteIfPending(
          {
            entitlementId: id,
            priceUsd: price,
            quoteTimestamp: runtime.now().toISOString(),
            rewardLamports: lamports,
            metadata: {
              quote_source: market.source,
              quote_network: "solana",
              quote_mint: "So11111111111111111111111111111111111111112",
              coingecko_market_timestamp: market.marketTimestamp,
              coingecko_timestamp_kind: market.timestampKind,
              coingecko_coin_id: "solana",
              coingecko_observed_at: market.observedAt,
              quote_precision: "numeric_24_10_half_up_then_integer_floor",
              ...(market.marketObservationId ? {network_market_observation_id:market.marketObservationId} : {}),
            },
          },
          client,
        );
        if (!quoted) throw new AppError("Quote reservation conflict.", 409, "SURGE_REWARD_QUOTE_RACE");
        await realtimeEventService.emitMatchRoomEvent(
          quoted.match_room_id,
          {
            eventType: "surge.reward.quote.locked",
            entityType: "surge_reward_entitlement",
            entityId: id,
            actorUserId: actor.id,
            payload: {
              reward_lamports: quoted.reward_lamports,
              quote_price_usd: quoted.quote_price_usd,
            },
          },
          client,
        );
        await client.query("COMMIT");
        await runtime.checkpoint("quote.committed", { entitlementId: id });
        return { entitlement: quoted, quote_locked: true, reused: false };
      }),
  };
}
export const surgeRewardQuoteService = createSurgeRewardQuoteService();
