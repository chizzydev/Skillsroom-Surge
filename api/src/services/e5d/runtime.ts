import { createHash, createPrivateKey, sign } from "node:crypto";
import bs58 from "bs58";
import { Keypair, SystemInstruction, Transaction } from "@solana/web3.js";
import { dbPool } from "../../config/db.js";
import { DEVNET_GENESIS, type SurgeEconomicRuntime, type SurgeRpc } from "../surgeEconomicRuntime.js";
import { walletIdentityService } from "../network/walletIdentityService.js";
import type { AuthenticatedUser } from "../../types/auth.js";
export const economicTraces: Record<string, unknown>[][] = [];

// Network boundary double only. The database, signed bytes and service transactions are real.
export function controlledRuntime() {
  const payer = Keypair.generate(),
    recipient = Keypair.generate(), destination = recipient.publicKey.toBase58();
  const now = new Date("2026-12-11T12:00:00.000Z");
  const ledger = new Map<string, { hash: string; amounts: string[]; executed: boolean }>();
  const trace: Record<string, unknown>[] = [];
  economicTraces.push(trace);
  let sendCount = 0,
    signerCount = 0,
    rpcCount = 0,
    marketCount = 0;
  const controls = {
    price: "100",
    timestamp: Math.floor(now.getTime() / 1000),
    height: 100,
    confirmed: true,
    failAfterSend: false,
    mismatch: false,
    chainError: false,
    accountExists: true,
  };
  const rpc = {
    getGenesisHash: async () => {
      rpcCount++;
      return DEVNET_GENESIS;
    },
    getLatestBlockhash: async () => ({
      blockhash: Keypair.generate().publicKey.toBase58(),
      lastValidBlockHeight: 200,
    }),
    getAccountInfo: async () => (controls.accountExists ? {} : null),
    getMinimumBalanceForRentExemption: async () => 890880,
    getBalance: async () => 1_000_000_000,
    getBlockHeight: async () => controls.height,
    getSignatureStatuses: async (signatures: string[], options: unknown) => {
      trace.push({ operation: "history", signatures, options });
      return {
        context: { slot: 1 },
        value: signatures.map((sig) =>
          ledger.has(sig) && controls.confirmed
            ? {
                slot: 1,
                confirmations: 1,
                confirmationStatus: "confirmed",
                err: controls.chainError ? { InstructionError: [0, "Custom"] } : null,
              }
            : null,
        ),
      };
    },
    sendRawTransaction: async (bytes: Uint8Array) => {
      sendCount++;
      const raw = Buffer.from(bytes),
        tx = Transaction.from(raw),
        signature = bs58.encode(tx.signature!);
      if (!tx.verifySignatures()) throw new Error("Invalid signed transaction");
      const rawHash = createHash("sha256").update(raw).digest("hex");
      // A separate pool connection proves the reservation committed before network visibility.
      const row = (
        await dbPool.query("SELECT status,metadata FROM surge_reward_entitlements WHERE transaction_signature=$1", [
          signature,
        ])
      ).rows[0];
      if (
        row?.status !== "payout_pending" ||
        row.metadata.payout_raw_transaction_sha256 !== rawHash ||
        row.metadata.payout_broadcast_state !== "attempting"
      )
        throw new Error("Send before durable reservation/intent");
      const amounts = tx.instructions.map((ix) => String(SystemInstruction.decodeTransfer(ix).lamports));
      const previous = ledger.get(signature);
      if (previous && previous.hash !== rawHash) throw new Error("Signature reused with different bytes");
      ledger.set(signature, { hash: rawHash, amounts, executed: !controls.chainError });
      trace.push({ operation: "send", signature, rawHash, amounts });
      if (controls.failAfterSend) throw new Error("Accepted by chain; response lost");
      return controls.mismatch ? bs58.encode(new Uint8Array(64).fill(1)) : signature;
    },
  } as unknown as SurgeRpc;
  const runtime: SurgeEconomicRuntime = {
    now: () => now,
    market: async () => {
      marketCount++;
      return {
        priceUsd: controls.price,
        timestampKind: "last_updated_at",
        source: "coingecko_simple_price",
        marketTimestamp: controls.timestamp,
        observedAt: now.toISOString(),
      };
    },
    chain: () => rpc,
    payer: () => {
      signerCount++;
      return payer;
    },
    authorizeBroadcast: () => {},
    checkpoint: async (name, context) => {
      trace.push({ operation: name, ...context });
    },
  };
  return {
    runtime,
    controls,
    ledger,
    trace,
    destination,
    bind: async (actor: AuthenticatedUser) => {
      const challenge = await walletIdentityService.challenge({address:destination,chain:"solana:devnet",purpose:"link"},actor);
      const key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),Buffer.from(recipient.secretKey.subarray(0,32))]),format:'der',type:'pkcs8'});
      return walletIdentityService.verify({challengeId:challenge.id,signature:sign(null,Buffer.from(challenge.message),key).toString('base64'),recoveryToken:challenge.recovery_token},actor);
    },
    counts: () => ({ sendCount, signerCount, rpcCount, marketCount }),
  };
}
