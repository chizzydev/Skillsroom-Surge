export const LAMPORTS_PER_SOL = 1_000_000_000;

export function lockedRewardLamports(value: string | number | bigint | null | undefined) {
  if (value == null || value === "") throw new Error("Locked reward lamports are required.");
  const parsed = typeof value === "bigint" ? value : BigInt(String(value));
  if (parsed <= 0n) throw new Error("Locked reward lamports must be positive.");
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Locked reward lamports exceed safe transaction bounds.");
  return Number(parsed);
}

export function payoutCanStart(status: string, rewardLamports: string | null, transactionSignature: string | null) {
  return status === "quoted" && Boolean(rewardLamports) && !transactionSignature;
}

export function payoutCanResume(status: string, transactionSignature: string | null) {
  return status === "payout_pending" && Boolean(transactionSignature);
}

export function payoutIsFinal(status: string, transactionSignature: string | null, paidAt: string | null) {
  return status === "paid" && Boolean(transactionSignature && paidAt);
}
