import { dbPool } from "../config/db.js";
import { surgeRewardEntitlementQueries } from "../db/queries/surgeRewardEntitlementQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";
import { calculateRewardLamports } from "./surgeRewardQuotePolicy.js";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const COINGECKO_NETWORK = "solana";
const MAX_TRADE_AGE_SECONDS = 15 * 60;

type CoinGeckoTokenPriceAttributes = {
  token_prices?: Record<string, string | number | null>;
  last_trade_timestamp?: Record<string, string | number | null>;
  h24_volume_usd?: Record<string, string | number | null>;
  total_reserve_in_usd?: Record<string, string | number | null>;
};

type CoinGeckoTokenPriceResponse = {
  status?: { error_message?: string };
  data?: { attributes?: CoinGeckoTokenPriceAttributes };
};

function coinGeckoKey() {
  const value = process.env.COINGECKO_API_KEY?.trim() ?? "";
  if (!value || value.includes("replace_me")) {
    throw new AppError("CoinGecko pricing is not configured on the server.", 503, "SURGE_COINGECKO_NOT_CONFIGURED");
  }
  return value;
}

async function fetchCoinGeckoSolQuote() {
  const url = new URL(`https://pro-api.coingecko.com/api/v3/onchain/simple/networks/${COINGECKO_NETWORK}/token_price/${SOL_MINT}`);
  url.searchParams.set("include_24hr_vol", "true");
  url.searchParams.set("include_total_reserve_in_usd", "true");

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { accept: "application/json", "x-cg-pro-api-key": coinGeckoKey() },
      signal: AbortSignal.timeout(15_000)
    });
  } catch (error) {
    throw new AppError(
      `CoinGecko pricing request failed: ${error instanceof Error ? error.message : String(error)}`,
      502,
      "SURGE_COINGECKO_REQUEST_FAILED"
    );
  }

  const body = (await response.json().catch(() => ({}))) as CoinGeckoTokenPriceResponse;
  if (!response.ok) {
    const message = body?.status?.error_message ?? `CoinGecko returned HTTP ${response.status}.`;
    throw new AppError(message, 502, "SURGE_COINGECKO_HTTP_ERROR");
  }

  const attributes = body?.data?.attributes ?? {};
  const priceUsd = Number(attributes?.token_prices?.[SOL_MINT]);
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    throw new AppError("CoinGecko returned no usable SOL price.", 502, "SURGE_COINGECKO_PRICE_INVALID");
  }

  const lastTradeRaw = attributes?.last_trade_timestamp?.[SOL_MINT];
  const lastTradeTimestamp = lastTradeRaw == null ? null : Number(lastTradeRaw);
  const lastTradeAgeSeconds = lastTradeTimestamp && Number.isFinite(lastTradeTimestamp)
    ? Math.max(0, Math.floor(Date.now() / 1000 - lastTradeTimestamp))
    : null;
  if (lastTradeAgeSeconds != null && lastTradeAgeSeconds > MAX_TRADE_AGE_SECONDS) {
    throw new AppError(
      `CoinGecko market observation is stale: last trade ${lastTradeAgeSeconds}s ago.`,
      502,
      "SURGE_COINGECKO_MARKET_STALE"
    );
  }

  const volumeRaw = attributes?.h24_volume_usd?.[SOL_MINT];
  const reserveRaw = attributes?.total_reserve_in_usd?.[SOL_MINT];
  return {
    priceUsd,
    observedAt: new Date().toISOString(),
    h24VolumeUsd: volumeRaw == null || !Number.isFinite(Number(volumeRaw)) ? null : Number(volumeRaw),
    totalReserveUsd: reserveRaw == null || !Number.isFinite(Number(reserveRaw)) ? null : Number(reserveRaw),
    lastTradeTimestamp: lastTradeTimestamp && Number.isFinite(lastTradeTimestamp) ? lastTradeTimestamp : null,
    lastTradeAgeSeconds
  };
}

export const surgeRewardQuoteService = {
  quoteEntitlement: async (entitlementId: string, actor: AuthenticatedUser) => {
    const before = await surgeRewardEntitlementQueries.findByIdForRecipient(entitlementId, actor.id);
    if (!before) throw new AppError("Reward entitlement was not found.", 404, "SURGE_REWARD_ENTITLEMENT_NOT_FOUND");
    if (before.status !== "pending_quote") {
      if (before.quote_price_usd && before.reward_lamports) {
        return { entitlement: before, quote_locked: false, reused: true };
      }
      throw new AppError("This reward entitlement cannot be quoted in its current state.", 409, "SURGE_REWARD_QUOTE_NOT_AVAILABLE");
    }

    const market = await fetchCoinGeckoSolQuote();
    const referenceRewardUsd = Number(before.reference_reward_usd);
    const rewardLamports = calculateRewardLamports(referenceRewardUsd, market.priceUsd);

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const locked = await surgeRewardEntitlementQueries.findByIdForRecipientForUpdate(entitlementId, actor.id, client);
      if (!locked) throw new AppError("Reward entitlement was not found.", 404, "SURGE_REWARD_ENTITLEMENT_NOT_FOUND");
      if (locked.status !== "pending_quote") {
        await client.query("COMMIT");
        if (locked.quote_price_usd && locked.reward_lamports) {
          return { entitlement: locked, quote_locked: false, reused: true };
        }
        throw new AppError("This reward entitlement cannot be quoted in its current state.", 409, "SURGE_REWARD_QUOTE_NOT_AVAILABLE");
      }

      const quoted = await surgeRewardEntitlementQueries.lockQuoteIfPending(
        {
          entitlementId: locked.id,
          priceUsd: market.priceUsd,
          quoteTimestamp: market.observedAt,
          rewardLamports,
          metadata: {
            quote_source: "coingecko_onchain",
            quote_network: COINGECKO_NETWORK,
            quote_mint: SOL_MINT,
            coingecko_h24_volume_usd: market.h24VolumeUsd,
            coingecko_total_reserve_usd: market.totalReserveUsd,
            coingecko_last_trade_timestamp: market.lastTradeTimestamp,
            coingecko_last_trade_age_seconds: market.lastTradeAgeSeconds,
            quote_lock_law: "first_successful_quote_is_immutable"
          }
        },
        client
      );
      if (!quoted) throw new AppError("Reward quote could not be locked.", 409, "SURGE_REWARD_QUOTE_RACE");

      await realtimeEventService.emitMatchRoomEvent(
        quoted.match_room_id,
        {
          eventType: "surge.reward.quote.locked",
          entityType: "surge_reward_entitlement",
          entityId: quoted.id,
          actorUserId: actor.id,
          payload: {
            reference_reward_usd: quoted.reference_reward_usd,
            quote_price_usd: quoted.quote_price_usd,
            quote_timestamp: quoted.quote_timestamp,
            reward_lamports: quoted.reward_lamports,
            coin_id: quoted.coin_id,
            status: quoted.status,
            quote_source: "coingecko_onchain"
          }
        },
        client
      );
      await client.query("COMMIT");

      await securityEventService.record({
        event: "surge.reward.quote.locked",
        actor,
        message: "CoinGecko reward quote locked.",
        metadata: {
          surge_reward_entitlement_id: quoted.id,
          match_room_id: quoted.match_room_id,
          reference_reward_usd: quoted.reference_reward_usd,
          quote_price_usd: quoted.quote_price_usd,
          reward_lamports: quoted.reward_lamports,
          quote_source: "coingecko_onchain"
        }
      });
      return { entitlement: quoted, quote_locked: true, reused: false };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
};
