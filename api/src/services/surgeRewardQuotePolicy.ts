export const LAMPORTS_PER_SOL = 1_000_000_000;

export function calculateRewardLamports(referenceRewardUsd: number, solPriceUsd: number) {
  if (!Number.isFinite(referenceRewardUsd) || referenceRewardUsd <= 0) {
    throw new Error("Reference reward must be a positive USD amount.");
  }
  if (!Number.isFinite(solPriceUsd) || solPriceUsd <= 0) {
    throw new Error("SOL price must be positive.");
  }
  const lamports = Math.floor((referenceRewardUsd / solPriceUsd) * LAMPORTS_PER_SOL);
  if (!Number.isSafeInteger(lamports) || lamports <= 0) {
    throw new Error("Quoted reward produced an invalid lamport amount.");
  }
  return lamports;
}

export function shouldReuseLockedQuote(status: string, quotePriceUsd: string | null, rewardLamports: string | null) {
  return status !== "pending_quote" && Boolean(quotePriceUsd && rewardLamports);
}
