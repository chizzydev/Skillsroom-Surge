import {
  Connection,
  Transaction,
  SystemInstruction,
  Message,
} from "@solana/web3.js";
import { dbPool } from "../../config/db.js";
import { AppError } from "../../utils/AppError.js";
import { DEVNET_GENESIS } from "../surgeSolanaNetwork.js";
import { networkTransaction, networkAudit } from "./networkDb.js";
import type { AuthenticatedUser } from "../../types/auth.js";
type ReadRpc = Pick<
  Connection,
  "getGenesisHash" | "getTransaction" | "getSignatureStatuses"
>;
export function createChainReceiptService(
  rpc: ReadRpc = new Connection("https://api.devnet.solana.com", "confirmed"),
) {
  return {
    async observe(id: string, actor?: AuthenticatedUser) {
      const e = (
        await dbPool.query(
          "SELECT * FROM surge_reward_entitlements WHERE id=$1",
          [id],
        )
      ).rows[0];
      if (!e?.transaction_signature)
        throw new AppError(
          "No reserved signature exists.",
          409,
          "NETWORK_CHAIN_NOT_RESERVED",
        );
      if ((await rpc.getGenesisHash()) !== DEVNET_GENESIS)
        throw new AppError(
          "Receipt observation is restricted to devnet.",
          503,
          "NETWORK_CHAIN_CLUSTER",
        );
      const [observed, statuses] = await Promise.all([
        rpc.getTransaction(e.transaction_signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        }),
        rpc.getSignatureStatuses([e.transaction_signature], {
          searchTransactionHistory: true,
        }),
      ]);
      const status = statuses.value[0];
      if (
        !observed ||
        !status ||
        !["confirmed", "finalized"].includes(status.confirmationStatus ?? "")
      )
        return { observed: false, reason: "not_confirmed" };
      if (
        observed.meta?.err ||
        status.err ||
        !(observed.transaction.message instanceof Message) ||
        !observed.meta ||
        observed.transaction.signatures[0] !== e.transaction_signature
      )
        throw new AppError(
          "Chain effect does not match a successful reserved transfer.",
          409,
          "NETWORK_CHAIN_MISMATCH",
        );
      const tx = Transaction.populate(
          observed.transaction.message,
          observed.transaction.signatures,
        ),
        bootstrap = Number(e.metadata.payout_bootstrap_lamports ?? 0);
      if (
        !tx.verifySignatures() ||
        tx.feePayer?.toBase58() !== e.metadata.payout_payer ||
        tx.instructions.length !== (bootstrap > 0 ? 2 : 1)
      )
        throw new AppError(
          "Chain transaction identity differs from its reservation.",
          409,
          "NETWORK_CHAIN_MISMATCH",
        );
      for (const [index, ix] of tx.instructions.entries()) {
        const transfer = SystemInstruction.decodeTransfer(ix),
          amount = bootstrap > 0 && index === 0 ? bootstrap : e.reward_lamports;
        if (
          transfer.fromPubkey.toBase58() !== e.metadata.payout_payer ||
          transfer.toPubkey.toBase58() !== e.wallet_address ||
          BigInt(transfer.lamports) !== BigInt(amount)
        )
          throw new AppError(
            "Chain transfer differs from exact reserved units.",
            409,
            "NETWORK_CHAIN_MISMATCH",
          );
      }
      return networkTransaction(async (db) => {
        const receipt =
          (
            await db.query(
              `INSERT INTO network_chain_receipts(entitlement_id,transaction_signature,chain,slot,commitment,reward_lamports,bootstrap_lamports,fee_lamports,payer,recipient)
    VALUES($1,$2,'solana:devnet',$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(transaction_signature,commitment) DO NOTHING RETURNING *`,
              [
                id,
                e.transaction_signature,
                observed.slot,
                status.confirmationStatus,
                e.reward_lamports,
                bootstrap,
                observed.meta!.fee,
                e.metadata.payout_payer,
                e.wallet_address,
              ],
            )
          ).rows[0] ??
          (
            await db.query(
              "SELECT * FROM network_chain_receipts WHERE transaction_signature=$1 AND commitment=$2",
              [e.transaction_signature, status.confirmationStatus],
            )
          ).rows[0];
        await networkAudit(db, {
          event: "chain.receipt_observed",
          type: "entitlement",
          id,
          actor,
          details: {
            receipt_id: receipt.id,
            signature: e.transaction_signature,
            slot: observed.slot,
            commitment: status.confirmationStatus,
            fee_lamports: observed.meta!.fee,
          },
        });
        return { observed: true, receipt };
      });
    },
  };
}
export const chainReceiptService = createChainReceiptService();
