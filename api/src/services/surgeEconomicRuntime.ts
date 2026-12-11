import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { Connection, Keypair } from "@solana/web3.js";
import { env } from "../config/env.js";
import { dbPool } from "../config/db.js";
import { AppError } from "../utils/AppError.js";
import { coingeckoSolSnapshot } from "./coingeckoSolSnapshot.js";

export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export type SurgeMarket = {
  priceUsd: string | number;
  marketTimestamp: number;
  timestampKind: "last_trade_timestamp" | "last_updated_at";
  source: "coingecko_onchain" | "coingecko_simple_price";
  observedAt: string;
  h24VolumeUsd?: number | null;
  totalReserveUsd?: number | null;
};
export type SurgeRpc = Pick<
  Connection,
  | "getGenesisHash"
  | "getLatestBlockhash"
  | "getAccountInfo"
  | "getMinimumBalanceForRentExemption"
  | "getBalance"
  | "getSignatureStatuses"
  | "getBlockHeight"
  | "sendRawTransaction"
>;
export type SurgeEconomicRuntime = {
  now: () => Date;
  market: () => Promise<SurgeMarket>;
  chain: () => SurgeRpc;
  payer: () => Keypair;
  authorizeBroadcast: (payerPublicKey: string) => void | Promise<void>;
  checkpoint: (name: string, context: { entitlementId: string; signature?: string; rawHash?: string }) => Promise<void>;
};

export function assertFreshSurgeMarket(market: SurgeMarket, now: Date) {
  const timestamp = market.marketTimestamp,
    seconds = Math.floor(now.getTime() / 1000);
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > seconds || seconds - timestamp > 900)
    throw new AppError(
      "CoinGecko must supply a current, non-future market observation.",
      502,
      "SURGE_COINGECKO_MARKET_STALE",
    );
}

function loadExplicitE5Payer() {
  const db = new URL(env.DATABASE_URL);
  if (db.hostname !== "127.0.0.1" || db.port !== "55433" || db.pathname !== "/skillsroom_surge_e5_dev")
    throw new AppError(
      "Live E5 payout requires the isolated E5 development database.",
      503,
      "SURGE_E5_RESOURCE_BOUNDARY",
    );
  const rootValue = process.env.SURGE_E5_RESOURCE_ROOT,
    keyValue = process.env.SURGE_REWARD_WALLET_PATH,
    receiptValue = process.env.SURGE_E5D_HARDENING_RECEIPT;
  if (process.env.SURGE_PAYOUT_ENABLED !== "true" || !rootValue || !keyValue || !receiptValue)
    throw new AppError(
      "Live payout is disabled until E5D hardening and a dedicated signer are configured.",
      503,
      "SURGE_E5D_GATE_REQUIRED",
    );
  const root = fs.realpathSync(rootValue),
    key = fs.realpathSync(keyValue),
    receiptPath = fs.realpathSync(receiptValue);
  const allowedRoot = path.resolve(process.cwd(), "..", "evidence", "e5d", "private");
  if (!root.startsWith(allowedRoot + path.sep))
    throw new AppError(
      "Signing resources must be freshly provisioned under the private E5D resource tree.",
      503,
      "SURGE_E5_RESOURCE_BOUNDARY",
    );
  for (const file of [key, receiptPath])
    if (!file.startsWith(root + path.sep))
      throw new AppError(
        "E5 signing resources must remain inside their isolated private directory.",
        503,
        "SURGE_E5_RESOURCE_BOUNDARY",
      );
  const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8"));
  const requiredSources = [
    "src/services/surgeRewardPayoutService.ts",
    "src/services/surgeRewardQuoteService.ts",
    "src/services/surgeRewardQuotePolicy.ts",
    "src/services/surgeEconomicLock.ts",
    "src/services/surgeEconomicRuntime.ts",
    "src/services/coingeckoSolSnapshot.ts",
    "src/services/resultReviewService.ts",
    "src/services/settlementService.ts",
    "src/services/matchFormation.ts",
    "src/services/matchRoomService.ts",
    "src/services/surgeService.ts",
    "src/db/queries/surgeQualificationQueries.ts",
    "src/db/queries/surgeRewardEntitlementQueries.ts",
    "src/db/migrations/079_e5d_economic_guards.sql",
    "src/db/migrations/080_e5d_quote_observation.sql",
    "src/db/migrations/081_e5d_required_result_image.sql",
    "src/validators/resultValidator.ts",
  ];
  if (
    receipt.result !== "PASS" ||
    receipt.signerCreatedFor !== "E5D" ||
    !Array.isArray(receipt.forbiddenSignerPublicKeys) ||
    !receipt.forbiddenSignerPublicKeys.length ||
    !Array.isArray(receipt.sources) ||
    requiredSources.some((required) => !receipt.sources.some((source: { path: string }) => source.path === required))
  )
    throw new AppError("The E5D hardening receipt is incomplete.", 503, "SURGE_E5D_GATE_REQUIRED");
  const apiRoot = path.resolve(process.cwd());
  for (const source of receipt.sources) {
    const file = path.resolve(apiRoot, source.path);
    if (
      !file.startsWith(apiRoot + path.sep) ||
      createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== source.sha256
    )
      throw new AppError("Economic source changed after the hardening gate.", 503, "SURGE_E5D_GATE_STALE");
  }
  const bytes = JSON.parse(fs.readFileSync(key, "utf8"));
  if (
    !Array.isArray(bytes) ||
    bytes.length !== 64 ||
    bytes.some((value) => !Number.isInteger(value) || value < 0 || value > 255)
  )
    throw new AppError("The dedicated E5 signer file is invalid.", 503, "SURGE_SOLANA_PAYER_NOT_CONFIGURED");
  const payer = Keypair.fromSecretKey(Uint8Array.from(bytes));
  if (
    payer.publicKey.toBase58() !== receipt.signerPublicKey ||
    receipt.forbiddenSignerPublicKeys?.includes(payer.publicKey.toBase58())
  )
    throw new AppError(
      "The signer does not match the isolated E5 hardening receipt.",
      503,
      "SURGE_E5_RESOURCE_BOUNDARY",
    );
  return payer;
}

export const surgeEconomicRuntime: SurgeEconomicRuntime = {
  now: () => new Date(),
  chain: () => new Connection(process.env.SURGE_SOLANA_RPC_URL?.trim() || "https://api.devnet.solana.com", "confirmed"),
  payer: loadExplicitE5Payer,
  authorizeBroadcast: async (payerPublicKey) => {
    const identity = (await dbPool.query("SELECT current_database() name,current_setting('data_directory') root"))
      .rows[0];
    if (
      identity?.name !== "skillsroom_surge_e5_dev" ||
      identity.root.replaceAll("\\", "/").toLowerCase() !== "c:/users/hp/skillsroom-surge/infra/postgres-e5/data"
    )
      throw new AppError("Live E5 database identity failed verification.", 503, "SURGE_E5_RESOURCE_BOUNDARY");
    if (loadExplicitE5Payer().publicKey.toBase58() !== payerPublicKey)
      throw new AppError("Reserved signer does not match the isolated E5 signer.", 503, "SURGE_E5_RESOURCE_BOUNDARY");
  },
  checkpoint: async () => {},
  market: async () => {
    const key = process.env.COINGECKO_API_KEY?.trim();
    if (!key || key.includes("replace_me"))
      throw new AppError("CoinGecko pricing is not configured.", 503, "SURGE_COINGECKO_NOT_CONFIGURED");
    const url =
      "https://pro-api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_last_updated_at=true&precision=full";
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { accept: "application/json", "x-cg-pro-api-key": key },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new AppError("CoinGecko pricing request failed.", 502, "SURGE_COINGECKO_REQUEST_FAILED");
    }
    if (!response.ok)
      throw new AppError("CoinGecko pricing is temporarily unavailable.", 502, "SURGE_COINGECKO_HTTP_ERROR");
    const market: SurgeMarket = {
      ...coingeckoSolSnapshot(await response.text()),
      observedAt: new Date().toISOString(),
    };
    assertFreshSurgeMarket(market, new Date());
    return market;
  },
};
