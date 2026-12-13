import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import { AppError } from "../../utils/AppError.js";

export const settlementEnvelope = z.object({
  maxReferenceMicrousd: z.number().int().positive().max(500000).default(500000),
  maxRewardLamports: z.number().int().positive().max(20000000).default(20000000),
  allowanceLamports: z.number().int().positive().max(200000000).default(200000000),
  maxSettlements: z.number().int().positive().max(20).default(20),
  maxPerUser: z.literal(1).default(1),
  maxPerWallet: z.literal(1).default(1),
  ancillaryReserveLamports: z.number().int().min(10000).max(1000000).default(1000000),
}).strict();
export type SettlementEnvelope = z.infer<typeof settlementEnvelope>;
export const prohibitedSettlementSigners = new Set([
  "Gs4CGRTTpKM8bjBkUsLeXj3tecL1MRAd4R5BX7KtnUCo",
  "AYpyHiPv4PHNLWWbNTUgQqD2TvdULYUNUj8rysdSUAV6",
  "AuuVc1ibjhopLhAENp3wgpYvf7bFh13H5WmCTPfVQav2",
]);
export function settlementAddress(value: string) {
  let address: string;
  try {
    const key = new PublicKey(value);
    if (!PublicKey.isOnCurve(key.toBytes())) throw Error();
    address = key.toBase58();
  } catch {
    throw new AppError("A fresh devnet settlement signer is required.", 400, "SETTLEMENT_SIGNER_INVALID");
  }
  if (prohibitedSettlementSigners.has(address))
    throw new AppError("Historical and reserve signers cannot be used for autonomous settlement.", 409, "SETTLEMENT_SIGNER_PROTECTED");
  return address;
}
export function settlementAmount(reward: string, reference: string, policy: {
  max_reward_lamports: string; max_reference_microusd: string; ancillary_reserve_lamports: string;
}) {
  if (!/^\d+$/.test(reward)) throw new AppError("The locked amount is unavailable.", 409, "SETTLEMENT_QUOTE_REQUIRED");
  const [whole, fraction = ""] = reference.split(".");
  if (!/^\d+$/.test(whole!) || !/^\d{0,6}$/.test(fraction))
    throw new AppError("The reference obligation is invalid.", 409, "SETTLEMENT_REFERENCE_INVALID");
  const micros = BigInt(whole!) * 1000000n + BigInt(fraction.padEnd(6, "0"));
  if (micros <= 0n || micros > BigInt(policy.max_reference_microusd))
    throw new AppError("The reference obligation exceeds campaign policy.", 409, "SETTLEMENT_REFERENCE_CEILING");
  if (BigInt(reward) <= 0n || BigInt(reward) > BigInt(policy.max_reward_lamports))
    throw new AppError("The exact locked reward exceeds the SOL safety ceiling. It has not been reduced.", 409, "SETTLEMENT_AMOUNT_CEILING");
  return BigInt(reward) + BigInt(policy.ancillary_reserve_lamports);
}
