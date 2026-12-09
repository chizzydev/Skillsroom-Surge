import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import bs58 from "bs58";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction
} from "@solana/web3.js";
import { dbPool } from "../config/db.js";
import { surgeRewardEntitlementQueries, type SurgeRewardEntitlement } from "../db/queries/surgeRewardEntitlementQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";
import { lockedRewardLamports } from "./surgeRewardPayoutPolicy.js";

const DEFAULT_DEVNET_RPC = "https://api.devnet.solana.com";
const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const E0_WALLET_RELATIVE_PATH = path.join("Skillsroom-Surge-E0-v0.1.4", "surge-proxy", "reward-wallet.json");

type PayoutMetadata = Record<string, unknown> & {
  payout_raw_transaction_base64?: string;
  payout_blockhash?: string;
  payout_last_valid_block_height?: number;
  payout_bootstrap_lamports?: number;
  payout_attempt_id?: string;
};

function rpcUrl() {
  return process.env.SURGE_SOLANA_RPC_URL?.trim() || DEFAULT_DEVNET_RPC;
}

function rewardWalletPath() {
  return process.env.SURGE_REWARD_WALLET_PATH?.trim() || path.join(os.homedir(), E0_WALLET_RELATIVE_PATH);
}

function parseSecretArray(raw: string) {
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length < 64) throw new Error("Reward payer secret must be a JSON byte array.");
  return Uint8Array.from(parsed.map((value) => Number(value)));
}

function loadPayer() {
  try {
    const inline = process.env.SURGE_REWARD_SECRET_KEY?.trim();
    if (inline) return Keypair.fromSecretKey(parseSecretArray(inline));
    const file = rewardWalletPath();
    if (!fs.existsSync(file)) {
      throw new Error(`Reward payer file not found: ${file}`);
    }
    return Keypair.fromSecretKey(parseSecretArray(fs.readFileSync(file, "utf8")));
  } catch (error) {
    throw new AppError(
      `Solana reward payer is not configured: ${error instanceof Error ? error.message : String(error)}`,
      503,
      "SURGE_SOLANA_PAYER_NOT_CONFIGURED"
    );
  }
}

function payoutConnection() {
  return new Connection(rpcUrl(), "confirmed");
}

async function assertDevnet(connection: Connection) {
  const genesis = await connection.getGenesisHash();
  if (genesis !== DEVNET_GENESIS_HASH) {
    throw new AppError("Surge E4 payout is locked to Solana devnet for this competition build.", 503, "SURGE_SOLANA_CLUSTER_NOT_DEVNET");
  }
}

function parseWallet(walletAddress: string) {
  try {
    return new PublicKey(walletAddress.trim());
  } catch {
    throw new AppError("A valid Solana payout wallet is required.", 400, "SURGE_PAYOUT_WALLET_INVALID");
  }
}

function metadataOf(entitlement: SurgeRewardEntitlement) {
  return (entitlement.metadata ?? {}) as PayoutMetadata;
}

async function markPaid(entitlement: SurgeRewardEntitlement, actor: AuthenticatedUser) {
  const client = await dbPool.connect();
  try {
    await client.query("BEGIN");
    const paid = await surgeRewardEntitlementQueries.markPaidIfPending(
      {
        entitlementId: entitlement.id,
        transactionSignature: entitlement.transaction_signature!,
        metadata: {
          payout_confirmed_commitment: "confirmed",
          payout_confirmed_at: new Date().toISOString(),
          payout_exact_locked_lamports: entitlement.reward_lamports
        }
      },
      client
    );
    if (!paid) {
      const current = await surgeRewardEntitlementQueries.findByIdForRecipientForUpdate(entitlement.id, actor.id, client);
      if (current?.status === "paid" && current.transaction_signature === entitlement.transaction_signature) {
        await client.query("COMMIT");
        return current;
      }
      throw new AppError("Payout confirmation could not be finalized.", 409, "SURGE_PAYOUT_FINALIZE_RACE");
    }
    await realtimeEventService.emitMatchRoomEvent(
      paid.match_room_id,
      {
        eventType: "surge.reward.paid",
        entityType: "surge_reward_entitlement",
        entityId: paid.id,
        actorUserId: actor.id,
        payload: {
          reward_lamports: paid.reward_lamports,
          wallet_address: paid.wallet_address,
          transaction_signature: paid.transaction_signature,
          paid_at: paid.paid_at,
          cluster: "devnet"
        }
      },
      client
    );
    await client.query("COMMIT");
    await securityEventService.record({
      event: "surge.reward.paid",
      actor,
      message: "Locked Surge reward paid on Solana devnet.",
      metadata: {
        surge_reward_entitlement_id: paid.id,
        match_room_id: paid.match_room_id,
        reward_lamports: paid.reward_lamports,
        wallet_address: paid.wallet_address,
        transaction_signature: paid.transaction_signature,
        cluster: "devnet"
      }
    });
    return paid;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function resumeReservedPayout(entitlement: SurgeRewardEntitlement, actor: AuthenticatedUser) {
  if (!entitlement.transaction_signature || !entitlement.wallet_address) {
    throw new AppError("Reserved payout is missing transaction identity.", 409, "SURGE_PAYOUT_RESERVATION_INVALID");
  }
  const metadata = metadataOf(entitlement);
  const rawBase64 = typeof metadata.payout_raw_transaction_base64 === "string" ? metadata.payout_raw_transaction_base64 : null;
  const blockhash = typeof metadata.payout_blockhash === "string" ? metadata.payout_blockhash : null;
  const lastValidBlockHeight = Number(metadata.payout_last_valid_block_height);
  if (!rawBase64 || !blockhash || !Number.isFinite(lastValidBlockHeight)) {
    throw new AppError("Reserved payout is missing its signed transaction witness.", 409, "SURGE_PAYOUT_RESERVATION_INVALID");
  }

  const connection = payoutConnection();
  await assertDevnet(connection);
  const signature = entitlement.transaction_signature;
  const existing = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0];
  if (existing?.err) throw new AppError("Reserved Solana payout failed on-chain.", 502, "SURGE_PAYOUT_CHAIN_FAILED");
  if (existing?.confirmationStatus === "confirmed" || existing?.confirmationStatus === "finalized") {
    return { entitlement: await markPaid(entitlement, actor), reused: true, broadcast: false };
  }

  const currentHeight = await connection.getBlockHeight("confirmed");
  if (currentHeight > lastValidBlockHeight) {
    throw new AppError(
      "The reserved payout transaction expired before confirmation. Recovery is required before creating a replacement transaction.",
      409,
      "SURGE_PAYOUT_BLOCKHASH_EXPIRED"
    );
  }

  const raw = Buffer.from(rawBase64, "base64");
  let sentSignature: string;
  try {
    sentSignature = await connection.sendRawTransaction(raw, {
      skipPreflight: false,
      preflightCommitment: "confirmed",
      maxRetries: 5
    });
  } catch (error) {
    const afterError = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0];
    if (!(afterError?.confirmationStatus === "confirmed" || afterError?.confirmationStatus === "finalized")) {
      throw new AppError(
        `Solana payout broadcast failed: ${error instanceof Error ? error.message : String(error)}`,
        502,
        "SURGE_PAYOUT_BROADCAST_FAILED"
      );
    }
    sentSignature = signature;
  }
  if (sentSignature !== signature) {
    throw new AppError("Solana returned a different signature for the reserved transaction.", 502, "SURGE_PAYOUT_SIGNATURE_MISMATCH");
  }

  const confirmation = await connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    "confirmed"
  );
  if (confirmation.value.err) throw new AppError("Solana payout transaction failed.", 502, "SURGE_PAYOUT_CHAIN_FAILED");
  return { entitlement: await markPaid(entitlement, actor), reused: true, broadcast: true };
}

export const surgeRewardPayoutService = {
  payEntitlement: async (entitlementId: string, walletAddress: string, actor: AuthenticatedUser) => {
    const requestedWallet = parseWallet(walletAddress).toBase58();
    const before = await surgeRewardEntitlementQueries.findByIdForRecipient(entitlementId, actor.id);
    if (!before) throw new AppError("Reward entitlement was not found.", 404, "SURGE_REWARD_ENTITLEMENT_NOT_FOUND");

    if (before.status === "paid") {
      if (before.wallet_address !== requestedWallet) {
        throw new AppError("This reward was already paid to its bound wallet.", 409, "SURGE_PAYOUT_WALLET_ALREADY_BOUND");
      }
      return { entitlement: before, reused: true, broadcast: false };
    }
    if (before.status === "payout_pending") {
      if (before.wallet_address !== requestedWallet) {
        throw new AppError("A payout transaction is already bound to a different wallet.", 409, "SURGE_PAYOUT_WALLET_ALREADY_BOUND");
      }
      return resumeReservedPayout(before, actor);
    }
    if (before.status !== "quoted") {
      throw new AppError("CoinGecko must lock the reward amount before Solana payout.", 409, "SURGE_PAYOUT_NOT_QUOTED");
    }
    if (!before.quote_price_usd || !before.quote_timestamp || !before.reward_lamports) {
      throw new AppError("The quoted entitlement is missing its immutable CoinGecko snapshot.", 409, "SURGE_PAYOUT_QUOTE_INCOMPLETE");
    }

    const rewardLamports = lockedRewardLamports(before.reward_lamports);
    const connection = payoutConnection();
    await assertDevnet(connection);
    const payer = loadPayer();
    const recipient = new PublicKey(requestedWallet);
    const latest = await connection.getLatestBlockhash("confirmed");
    const recipientInfo = await connection.getAccountInfo(recipient, "confirmed");
    const bootstrapLamports = recipientInfo ? 0 : await connection.getMinimumBalanceForRentExemption(0, "confirmed");
    const payerBalance = await connection.getBalance(payer.publicKey, "confirmed");
    const conservativeFeeLamports = 10_000;
    if (payerBalance < rewardLamports + bootstrapLamports + conservativeFeeLamports) {
      throw new AppError("The Surge devnet reward payer has insufficient SOL.", 503, "SURGE_PAYOUT_PAYER_INSUFFICIENT");
    }

    const transaction = new Transaction({
      feePayer: payer.publicKey,
      recentBlockhash: latest.blockhash
    });
    if (bootstrapLamports > 0) {
      transaction.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: recipient, lamports: bootstrapLamports }));
    }
    transaction.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: recipient, lamports: rewardLamports }));
    transaction.sign(payer);
    const signatureBytes = transaction.signatures[0]?.signature;
    if (!signatureBytes) throw new AppError("Could not sign the Solana payout transaction.", 500, "SURGE_PAYOUT_SIGN_FAILED");
    const signature = bs58.encode(signatureBytes);
    const rawTransaction = transaction.serialize().toString("base64");
    const attemptId = randomUUID();

    const client = await dbPool.connect();
    let reserved: SurgeRewardEntitlement | null = null;
    let concurrentState: SurgeRewardEntitlement | null = null;
    try {
      await client.query("BEGIN");
      const locked = await surgeRewardEntitlementQueries.findByIdForRecipientForUpdate(entitlementId, actor.id, client);
      if (!locked) throw new AppError("Reward entitlement was not found.", 404, "SURGE_REWARD_ENTITLEMENT_NOT_FOUND");
      if (locked.status !== "quoted") {
        if (locked.status !== "payout_pending" && locked.status !== "paid") {
          throw new AppError("Reward is not available for payout.", 409, "SURGE_PAYOUT_NOT_AVAILABLE");
        }
        if (locked.wallet_address !== requestedWallet) {
          throw new AppError("Payout is already bound to a different wallet.", 409, "SURGE_PAYOUT_WALLET_ALREADY_BOUND");
        }
        concurrentState = locked;
        await client.query("COMMIT");
      } else {
        if (locked.reward_lamports !== before.reward_lamports) {
          throw new AppError("Locked reward amount changed unexpectedly.", 409, "SURGE_PAYOUT_LOCK_MISMATCH");
        }

        reserved = await surgeRewardEntitlementQueries.reservePayoutIfQuoted(
        {
          entitlementId,
          walletAddress: requestedWallet,
          transactionSignature: signature,
          metadata: {
            payout_attempt_id: attemptId,
            payout_cluster: "devnet",
            payout_rpc_url_redacted: new URL(rpcUrl()).host,
            payout_payer: payer.publicKey.toBase58(),
            payout_exact_locked_lamports: String(rewardLamports),
            payout_bootstrap_lamports: bootstrapLamports,
            payout_blockhash: latest.blockhash,
            payout_last_valid_block_height: latest.lastValidBlockHeight,
            payout_raw_transaction_base64: rawTransaction,
            payout_idempotency_law: "persist_signed_transaction_before_broadcast"
          }
        },
        client
      );
        if (!reserved) throw new AppError("Payout reservation lost a concurrent race.", 409, "SURGE_PAYOUT_RESERVATION_RACE");
        await realtimeEventService.emitMatchRoomEvent(
          reserved.match_room_id,
          {
            eventType: "surge.reward.payout.reserved",
            entityType: "surge_reward_entitlement",
            entityId: reserved.id,
            actorUserId: actor.id,
            payload: {
              reward_lamports: reserved.reward_lamports,
              wallet_address: reserved.wallet_address,
              transaction_signature: reserved.transaction_signature,
              payout_attempt_id: attemptId,
              cluster: "devnet"
            }
          },
          client
        );
        await client.query("COMMIT");
      }
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    if (concurrentState) {
      return concurrentState.status === "paid"
        ? { entitlement: concurrentState, reused: true, broadcast: false }
        : resumeReservedPayout(concurrentState, actor);
    }
    if (!reserved) throw new AppError("Payout reservation was not created.", 409, "SURGE_PAYOUT_RESERVATION_RACE");
    return resumeReservedPayout(reserved, actor);
  }
};
