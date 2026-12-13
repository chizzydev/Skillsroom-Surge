import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { dbPool } from "../../config/db.js";
import type { Queryable } from "../../db/dbTypes.js";
import { AppError } from "../../utils/AppError.js";
import { coingeckoSolSnapshot } from "../coingeckoSolSnapshot.js";
import { canonicalQuotePrice } from "../surgeRewardQuotePolicy.js";
import {
  DEVNET_GENESIS,
  releaseDevnetConnection,
} from "../surgeSolanaNetwork.js";
import { networkTransaction } from "./networkDb.js";
import { nativeCoverage } from "./networkPolicy.js";

const denied = (message: string, code: string) =>
  new AppError(message, 503, code);
export function validateNetworkMarket(raw: string, now: Date) {
  const market = coingeckoSolSnapshot(raw),
    age = now.getTime() - market.marketTimestamp * 1000;
  if (!Number.isSafeInteger(market.marketTimestamp) || age < 0 || age > 300000)
    throw denied(
      "CoinGecko timestamp is stale or future.",
      "NETWORK_MARKET_STALE",
    );
  try {
    return { ...market, priceUsd: canonicalQuotePrice(market.priceUsd) };
  } catch {
    throw denied(
      "CoinGecko price is outside supported precision bounds.",
      "NETWORK_MARKET_PRICE_INVALID",
    );
  }
}
export const marketTreasuryService = {
  async ingest(existingDb?: Queryable) {
    return networkTransaction(async (db) => {
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('network-market-ingest',0))",
      );
      const cached = (
        await db.query(
          "SELECT * FROM network_market_observations WHERE observed_at<=clock_timestamp() AND market_timestamp<=clock_timestamp() AND observed_at>clock_timestamp()-INTERVAL '30 seconds' AND market_timestamp>clock_timestamp()-INTERVAL '5 minutes' ORDER BY observed_at DESC LIMIT 1",
        )
      ).rows[0];
      if (cached) return cached;
      const key = process.env.COINGECKO_API_KEY;
      if (!key)
        throw denied(
          "The dedicated CoinGecko resource is not configured.",
          "NETWORK_MARKET_NOT_CONFIGURED",
        );
      const endpoint =
        "https://pro-api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_last_updated_at=true&precision=full";
      const response = await fetch(endpoint, {
        headers: { "x-cg-pro-api-key": key },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok)
        throw denied(
          `CoinGecko snapshot unavailable (${response.status}).`,
          "NETWORK_MARKET_UNAVAILABLE",
        );
      const raw = await response.text(),
        market = validateNetworkMarket(raw, new Date()),
        price = market.priceUsd;
      return (
        await db.query(
          `INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,source,response_sha256,endpoint)
    VALUES('solana',$1,$2,'coingecko_simple_price',$3,$4) RETURNING *`,
          [
            price,
            new Date(market.marketTimestamp * 1000),
            createHash("sha256").update(raw).digest("hex"),
            endpoint,
          ],
        )
      ).rows[0];
    }, existingDb);
  },
  async observeTreasury(expectedAddress = process.env.NETWORK_E5_TREASURY_ADDRESS) {
    const address = expectedAddress;
    if (!address || address === "Gs4CGRTTpKM8bjBkUsLeXj3tecL1MRAd4R5BX7KtnUCo")
      throw denied(
        "A non-witness E5 treasury address is required.",
        "NETWORK_TREASURY_NOT_CONFIGURED",
      );
    const rpc = releaseDevnetConnection();
    const genesis = await rpc.getGenesisHash();
    if (genesis !== DEVNET_GENESIS)
      throw denied(
        "Treasury is restricted to devnet.",
        "NETWORK_TREASURY_CLUSTER",
      );
    const account = await rpc.getBalanceAndContext(
      new PublicKey(address),
      "confirmed",
    );
    return (
      await dbPool.query(
        `INSERT INTO network_treasury_observations(address,chain,genesis_hash,balance_lamports,slot) VALUES($1,'solana:devnet',$2,$3,$4) RETURNING *`,
        [address, genesis, account.value, account.context.slot],
      )
    ).rows[0];
  },
  async coverage(
    db: Queryable = dbPool,
    additionalMicros = 0n,
    additionalFee = 0n,
    expectedAddress: string | undefined = process.env.NETWORK_E5_TREASURY_ADDRESS,
  ) {
    const market = (
      await db.query(
        "SELECT *,market_timestamp<=clock_timestamp() AND observed_at<=clock_timestamp() AND observed_at>clock_timestamp()-INTERVAL '60 seconds' AND market_timestamp>clock_timestamp()-INTERVAL '5 minutes' AS fresh FROM network_market_observations ORDER BY observed_at DESC LIMIT 1",
      )
    ).rows[0];
    const treasury = (
      await db.query(
        "SELECT *,observed_at<=clock_timestamp() AND observed_at>clock_timestamp()-INTERVAL '60 seconds' AS fresh FROM network_treasury_observations WHERE ($1::text IS NULL OR address=$1) ORDER BY observed_at DESC LIMIT 1",
        [expectedAddress ?? null],
      )
    ).rows[0];
    if (!market?.fresh)
      throw denied(
        "A fresh authoritative CoinGecko snapshot is required.",
        "NETWORK_MARKET_STALE",
      );
    if (!treasury?.fresh)
      throw denied(
        "A fresh isolated payer balance is required.",
        "NETWORK_TREASURY_STALE",
      );
    const previous = (
      await db.query(
        "SELECT MIN(price_usd) minimum_price_usd,MAX(price_usd) maximum_price_usd,MAX(price_usd)>MIN(price_usd)*1.2 AS volatile FROM network_market_observations WHERE observed_at<=(SELECT observed_at FROM network_market_observations WHERE id=$1) AND observed_at>clock_timestamp()-INTERVAL '15 minutes'",
        [market.id],
      )
    ).rows[0];
    const volatile = Boolean(previous?.volatile);
    const totals = (
      await db.query(`SELECT COALESCE(SUM(r.reference_microusd) FILTER(WHERE r.state IN ('offered','accepted','qualified')),0)::text AS unquoted,
   COALESCE(SUM(r.locked_lamports) FILTER(WHERE r.state IN ('quoted','pending')),0)::text AS locked,
   COALESCE(SUM(r.fee_reserve_lamports) FILTER(WHERE r.state NOT IN ('paid','released')),0)::text AS fees
   FROM network_reservations r LEFT JOIN network_campaign_settlement_policies p ON p.campaign_id=r.campaign_id
   LEFT JOIN network_settlement_treasuries t ON t.id=p.treasury_id
   WHERE ($1::text IS NULL OR COALESCE(t.address,$2::text)=$1)`,[expectedAddress??null,process.env.NETWORK_E5_TREASURY_ADDRESS??null])
    ).rows[0];
    // Existing E5 entitlements share this payer but have no network reservation.
    const legacy = (
      await db.query(`SELECT COALESCE(SUM(reference_reward_usd*1000000) FILTER(WHERE e.status='pending_quote'),0)::bigint::text unquoted,
    COALESCE(SUM(reward_lamports) FILTER(WHERE e.status IN ('quoted','payout_pending')),0)::text locked,
    COUNT(*) FILTER(WHERE e.status NOT IN ('paid','cancelled'))::text count
    FROM surge_reward_entitlements e WHERE NOT EXISTS(SELECT 1 FROM network_reservations r WHERE r.entitlement_id=e.id)
    AND ($1::text IS NULL OR $1::text=$2::text)`,[expectedAddress??null,process.env.NETWORK_E5_TREASURY_ADDRESS??null])
    ).rows[0];
    const unquoted =
      BigInt(totals.unquoted) + BigInt(legacy.unquoted) + additionalMicros;
    const locked = BigInt(totals.locked) + BigInt(legacy.locked),
      fees =
        BigInt(totals.fees) + BigInt(legacy.count) * 900880n + additionalFee;
    // An older balance cannot free already-spent funds merely because a pending liability became paid.
    const since = (
      await db.query(
        `SELECT COALESCE(SUM(reward_lamports+COALESCE((metadata->>'payout_bootstrap_lamports')::bigint,0)+10000),0)::text spent
    FROM surge_reward_entitlements WHERE status='paid' AND ($3::text IS NULL OR metadata->>'payout_payer'=$3) AND
     (CASE WHEN metadata->>'payout_confirmed_slot' IS NOT NULL THEN (metadata->>'payout_confirmed_slot')::bigint>$2::bigint ELSE paid_at>=(SELECT observed_at FROM network_treasury_observations WHERE id=$1) END)`,
        [treasury.id, treasury.slot, expectedAddress??null],
      )
    ).rows[0];
    const spentSince = BigInt(since.spent),
      required =
        nativeCoverage(String(market.price_usd), unquoted) + locked + fees,
      balance = BigInt(treasury.balance_lamports) - spentSince;
    const priceUnits = BigInt(String(market.price_usd).replace(".", ""));
    return {
      market_observation_id: market.id,
      treasury_observation_id: treasury.id,
      treasury_address: treasury.address,
      reference_valuation_only: true,
      market_timestamp: market.market_timestamp,
      price_usd: market.price_usd,
      balance_lamports: String(balance),
      balance_observed_lamports: String(treasury.balance_lamports),
      spent_since_balance_observation_lamports: String(spentSince),
      treasury_reference_microusd: String(
        (balance * priceUnits) / 10000000000000n,
      ),
      required_lamports: String(required),
      available_lamports: String(balance - required),
      available_reference_microusd: String(
        ((balance - required) * priceUnits) / 10000000000000n,
      ),
      quoted_pending_lamports: String(locked),
      fee_bootstrap_reserve_lamports: String(fees),
      unquoted_microusd: String(unquoted),
      volatile: Boolean(volatile),
      volatility_window_minutes: 15,
      minimum_price_usd: previous?.minimum_price_usd,
      maximum_price_usd: previous?.maximum_price_usd,
      covered: balance >= required && !volatile,
    };
  },
};
