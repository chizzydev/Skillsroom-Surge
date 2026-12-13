import { createHash, randomUUID } from "node:crypto";
import bs58 from "bs58";
import { PublicKey, SystemInstruction, SystemProgram, Transaction } from "@solana/web3.js";
import type { PoolClient } from "pg";
import type { AuthenticatedUser } from "../types/auth.js";
import { dbPool } from "../config/db.js";
import {
  surgeRewardEntitlementQueries as queries,
  type SurgeRewardEntitlement,
} from "../db/queries/surgeRewardEntitlementQueries.js";
import { AppError } from "../utils/AppError.js";
import { assertSurgePayable, withSurgeEconomicLock } from "./surgeEconomicLock.js";
import {
  DEVNET_GENESIS,
  surgeEconomicRuntime,
  type SurgeEconomicRuntime,
  type SurgeRpc,
} from "./surgeEconomicRuntime.js";
import { lockedRewardLamports } from "./surgeRewardPayoutPolicy.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { walletIdentityService } from "./network/walletIdentityService.js";
import { networkTrustService } from "./network/trustService.js";

const hash = (raw: Uint8Array) => createHash("sha256").update(raw).digest("hex");
function wallet(value: string) {
  try {
    return new PublicKey(value.trim()).toBase58();
  } catch {
    throw new AppError("A valid Solana payout wallet is required.", 400, "SURGE_PAYOUT_WALLET_INVALID");
  }
}
function checkedReservation(e: SurgeRewardEntitlement) {
  const m = e.metadata;
  if (
    !e.transaction_signature ||
    !e.wallet_address ||
    typeof m.payout_raw_transaction_base64 !== "string" ||
    typeof m.payout_blockhash !== "string" ||
    !Number.isSafeInteger(m.payout_last_valid_block_height)
  )
    throw new AppError("Payout needs transaction-identity reconciliation.", 409, "SURGE_PAYOUT_RESERVATION_INVALID");
  try {
    const raw = Buffer.from(m.payout_raw_transaction_base64, "base64"),
      tx = Transaction.from(raw);
    const signature = tx.signature && bs58.encode(tx.signature);
    const reward = lockedRewardLamports(e.reward_lamports);
    const bootstrap = Number(m.payout_bootstrap_lamports ?? 0);
    if (
      !Number.isSafeInteger(bootstrap) ||
      bootstrap < 0 ||
      !tx.verifySignatures() ||
      signature !== e.transaction_signature ||
      hash(raw) !== m.payout_raw_transaction_sha256 ||
      tx.recentBlockhash !== m.payout_blockhash ||
      tx.feePayer?.toBase58() !== m.payout_payer
    )
      throw new Error("identity");
    if (tx.instructions.length !== (bootstrap > 0 ? 2 : 1)) throw new Error("instruction count");
    tx.instructions.forEach((instruction, index) => {
      const transfer = SystemInstruction.decodeTransfer(instruction);
      const amount = bootstrap > 0 && index === 0 ? bootstrap : reward;
      if (
        transfer.fromPubkey.toBase58() !== m.payout_payer ||
        transfer.toPubkey.toBase58() !== e.wallet_address ||
        BigInt(transfer.lamports) !== BigInt(amount)
      )
        throw new Error("transfer");
    });
    return {
      raw,
      rawHash: hash(raw),
      signature: e.transaction_signature,
      lastValidHeight: Number(m.payout_last_valid_block_height),
    };
  } catch {
    throw new AppError(
      "Reserved transaction does not match the locked reward.",
      409,
      "SURGE_PAYOUT_RESERVATION_INVALID",
    );
  }
}

export function createSurgeRewardPayoutService(runtime: SurgeEconomicRuntime = surgeEconomicRuntime) {
  async function inspectTrust(client:PoolClient,id:string){
    await client.query('BEGIN');await networkTrustService.inspectEntitlement(id,client);await client.query('COMMIT');
  }
  async function metadata(client: PoolClient, e: SurgeRewardEntitlement, patch: Record<string, unknown>) {
    const updated = (
      await client.query<SurgeRewardEntitlement>(
        "UPDATE surge_reward_entitlements SET metadata=metadata||$2::jsonb,updated_at=NOW() WHERE id=$1 RETURNING *",
        [e.id, JSON.stringify(patch)],
      )
    ).rows[0];
    if (!updated) throw new AppError("Reserved entitlement disappeared.", 409, "SURGE_PAYOUT_RESERVATION_INVALID");
    return updated;
  }
  async function finalize(client: PoolClient, e: SurgeRewardEntitlement, commitment: string, actor: AuthenticatedUser,slot:number) {
    await client.query("BEGIN");
    const paid = await queries.markPaidIfPending(
      {
        entitlementId: e.id,
        transactionSignature: e.transaction_signature!,
        metadata: {
          payout_confirmed_commitment: commitment,
          payout_confirmed_at: runtime.now().toISOString(),
          payout_confirmed_slot:slot,
          payout_reconciliation_state: "confirmed",
          payout_exact_locked_lamports: e.reward_lamports,
        },
      },
      client,
    );
    if (!paid) throw new AppError("Payout confirmation conflict.", 409, "SURGE_PAYOUT_FINALIZE_RACE");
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
          commitment,
        },
      },
      client,
    );
    await client.query("COMMIT");
    await runtime.checkpoint("payout.paidCommitted", {
      entitlementId: e.id,
      signature: e.transaction_signature!,
    });
    return paid;
  }
  async function reconcile(client: PoolClient, e: SurgeRewardEntitlement, rpc: SurgeRpc, actor: AuthenticatedUser) {
    const status = (
      await rpc.getSignatureStatuses([e.transaction_signature!], {
        searchTransactionHistory: true,
      })
    ).value[0];
    if (status?.err) {
      e = await metadata(client, e, {
        payout_reconciliation_state: "chain_failed",
        payout_chain_error: status.err,
      });
      return { e, final: false, terminal: true };
    }
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") {
      await runtime.checkpoint("payout.confirmedObserved", {
        entitlementId: e.id,
        signature: e.transaction_signature!,
      });
      return {
        e: await finalize(client, e, status.confirmationStatus, actor,status.slot),
        final: true,
        terminal: false,
      };
    }
    const height = await rpc.getBlockHeight("confirmed");
    e = await metadata(client, e, {
      payout_reconciliation_state:
        height > Number(e.metadata.payout_last_valid_block_height) ? "expired_unknown" : "awaiting_confirmation",
      payout_last_observed_height: height,
      payout_last_reconciled_at: runtime.now().toISOString(),
    });
    return {
      e,
      final: false,
      terminal: height > Number(e.metadata.payout_last_valid_block_height),
    };
  }
  async function execute(id: string, walletAddress: string | undefined, actor: AuthenticatedUser, queryOnly: boolean) {
    await runtime.checkpoint("payout.beforeLock", { entitlementId: id });
    return withSurgeEconomicLock(id, actor.id, async (client) => {
      let e = (await queries.findByIdForRecipient(id, actor.id, client))!;
      let requested = walletAddress === undefined ? e.wallet_address : wallet(walletAddress);
      if ((e.status === "paid" || e.status === "payout_pending") && requested && e.wallet_address !== requested)
        throw new AppError("This payout is bound to another wallet.", 409, "SURGE_PAYOUT_WALLET_ALREADY_BOUND");
      if (e.status === "paid") return { entitlement: e, reused: true, broadcast: false };
      if (e.status !== "quoted" && e.status !== "payout_pending")
        throw new AppError("A locked quote is required before payout.", 409, "SURGE_PAYOUT_NOT_QUOTED");
      const reused = e.status === "payout_pending";
      if (e.status === "quoted") {
        await inspectTrust(client,id);
        await assertSurgePayable(id, actor.id, client);
        if (queryOnly) return { entitlement: e, reused: true, broadcast: false };
        const verified = await walletIdentityService.destination(actor, "solana:devnet", client);
        if (requested && requested !== verified) throw new AppError("The requested wallet does not match this verified session.",403,"WALLET_DESTINATION_MISMATCH");
        requested = verified;
        if (!e.quote_price_usd || !e.quote_timestamp || !e.reward_lamports)
          throw new AppError("Locked quote is incomplete.", 409, "SURGE_PAYOUT_QUOTE_INCOMPLETE");
      }
      const rpc = runtime.chain();
      if ((await rpc.getGenesisHash()) !== DEVNET_GENESIS)
        throw new AppError("Payout is restricted to Solana devnet.", 503, "SURGE_SOLANA_CLUSTER_NOT_DEVNET");
      if (e.status === "quoted") {
        const payer = runtime.payer(),
          recipient = new PublicKey(requested!),
          amount = lockedRewardLamports(e.reward_lamports);
        const latest = await rpc.getLatestBlockhash("confirmed");
        const bootstrap = (await rpc.getAccountInfo(recipient, "confirmed"))
          ? 0
          : await rpc.getMinimumBalanceForRentExemption(0, "confirmed");
        if ((await rpc.getBalance(payer.publicKey, "confirmed")) < amount + bootstrap + 10_000)
          throw new AppError(
            "The isolated E5 signer has insufficient devnet SOL.",
            503,
            "SURGE_PAYOUT_PAYER_INSUFFICIENT",
          );
        const tx = new Transaction({
          feePayer: payer.publicKey,
          recentBlockhash: latest.blockhash,
        });
        if (bootstrap > 0)
          tx.add(
            SystemProgram.transfer({
              fromPubkey: payer.publicKey,
              toPubkey: recipient,
              lamports: bootstrap,
            }),
          );
        tx.add(
          SystemProgram.transfer({
            fromPubkey: payer.publicKey,
            toPubkey: recipient,
            lamports: amount,
          }),
        );
        await runtime.beforeSign?.({
          entitlementId: id, actor, payerPublicKey: payer.publicKey.toBase58(),
          rewardLamports: amount, bootstrapLamports: bootstrap, transaction: tx, db: client,
        });
        tx.sign(payer);
        const raw = tx.serialize(),
          signature = bs58.encode(tx.signature!);
        await runtime.checkpoint("payout.signed", {
          entitlementId: id,
          signature,
          rawHash: hash(raw),
        });
        await client.query("BEGIN");
        await assertSurgePayable(id, actor.id, client);
        const reserved = await queries.reservePayoutIfQuoted(
          {
            entitlementId: id,
            walletAddress: requested!,
            transactionSignature: signature,
            metadata: {
              payout_attempt_id: randomUUID(),
              payout_cluster: "devnet",
              payout_payer: payer.publicKey.toBase58(),
              payout_exact_locked_lamports: String(amount),
              payout_bootstrap_lamports: bootstrap,
              payout_blockhash: latest.blockhash,
              payout_last_valid_block_height: latest.lastValidBlockHeight,
              payout_raw_transaction_base64: raw.toString("base64"),
              payout_raw_transaction_sha256: hash(raw),
              payout_broadcast_state: "reserved",
            },
          },
          client,
        );
        if (!reserved) throw new AppError("Payout reservation conflict.", 409, "SURGE_PAYOUT_RESERVATION_RACE");
        await runtime.checkpoint("payout.reservationWritten", { entitlementId: id, signature, rawHash: hash(raw) });
        await client.query("COMMIT");
        e = reserved;
        await runtime.checkpoint("payout.reserved", {
          entitlementId: id,
          signature,
          rawHash: hash(raw),
        });
      }
      const reservation = checkedReservation(e);
      const prior = await reconcile(client, e, rpc, actor);
      e = prior.e;
      if (prior.final) return { entitlement: e, reused: true, broadcast: false };
      if (queryOnly) return {entitlement:e,reused:true,broadcast:false};
      // A discovered historical effect may finalize even after revocation; no new effect is authorized.
      try {
        await assertSurgePayable(id, actor.id, client);
      } catch (error) {
        await metadata(client, e, {
          payout_reconciliation_state: "authorization_held",
        });
        throw error;
      }
      if (prior.terminal || (e.metadata.payout_broadcast_state !== "reserved" && !runtime.allowReservedRebroadcast))
        return { entitlement: e, reused: true, broadcast: false };
      const sends = Number(e.metadata.payout_broadcast_attempts ?? 0);
      if (!Number.isSafeInteger(sends) || sends >= 5)
        return { entitlement: e, reused: true, broadcast: false };
      await inspectTrust(client,id);
      await assertSurgePayable(id,actor.id,client);
      if (await walletIdentityService.destination(actor, "solana:devnet", client) !== e.wallet_address)
        throw new AppError("The reserved destination is no longer authorized by this session.",403,"WALLET_DESTINATION_MISMATCH");
      await runtime.authorizeBroadcast(String(e.metadata.payout_payer),client);
      // Persist ambiguity BEFORE sending, while the same session lock excludes revocation.
      e = await metadata(client, e, {
        payout_broadcast_state: "attempting",
        payout_broadcast_attempts: sends + 1,
        payout_broadcast_started_at: runtime.now().toISOString(),
      });
      await runtime.checkpoint("payout.broadcastIntentCommitted", {
        entitlementId: id,
        signature: reservation.signature,
        rawHash: reservation.rawHash,
      });
      let returned: string;
      try {
        returned = await rpc.sendRawTransaction(reservation.raw, {
          skipPreflight: false,
          preflightCommitment: "confirmed",
          maxRetries: 0,
        });
      } catch {
        const recovered = await reconcile(client, e, rpc, actor);
        if (recovered.final) return { entitlement: recovered.e, reused, broadcast: true };
        throw new AppError(
          "Broadcast outcome is uncertain. Reconcile this reserved signature; do not create another payment.",
          502,
          "SURGE_PAYOUT_RECONCILIATION_REQUIRED",
        );
      }
      await runtime.checkpoint("payout.broadcastReturned", {
        entitlementId: id,
        signature: reservation.signature,
        rawHash: reservation.rawHash,
      });
      if (returned !== reservation.signature) {
        await metadata(client, e, {
          payout_reconciliation_state: "signature_mismatch",
        });
        throw new AppError(
          "RPC returned a different signature. Reconcile the original reserved identity.",
          502,
          "SURGE_PAYOUT_SIGNATURE_MISMATCH",
        );
      }
      e = await metadata(client, e, { payout_broadcast_state: "submitted" });
      const result = await reconcile(client, e, rpc, actor);
      return { entitlement: result.e, reused, broadcast: true };
    }, runtime.releaseBroadcast);
  }
  return {
    payEntitlement: (id: string, destination: string | undefined, actor: AuthenticatedUser) =>
      execute(id, destination, actor, false),
    reconcileEntitlement: async (id: string, actor: AuthenticatedUser) => {
      const e = await queries.findByIdForRecipient(id, actor.id);
      if (!e?.wallet_address) throw new AppError("No reserved payout exists.", 409, "SURGE_PAYOUT_NOT_RESERVED");
      return execute(id, e.wallet_address, actor, true);
    },
    reconcilePending: async (limit = 20) => {
      const rows = (
        await dbPool.query<SurgeRewardEntitlement>(
          "SELECT * FROM surge_reward_entitlements WHERE status='payout_pending' ORDER BY updated_at LIMIT $1",
          [Math.min(100, Math.max(1, limit))],
        )
      ).rows;
      const results = [];
      for (const row of rows) {
        try {
          results.push(
            await execute(
              row.id,
              row.wallet_address!,
              {
                id: row.recipient_user_id,
                role: "player",
                status: "active",
                provider: "system",
                emailVerified: true,
              },
              true,
            ),
          );
        } catch {
          results.push({ id: row.id, reconciliation: "held" });
        }
      }
      return results;
    },
  };
}
export const surgeRewardPayoutService = createSurgeRewardPayoutService();
