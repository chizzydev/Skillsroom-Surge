export const LAMPORTS_PER_SOL = 1_000_000_000;

function decimal(value: string | number) {
  const match = String(value).match(/^(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/);
  if (!match || String(value).length > 100) throw new Error("A finite positive decimal is required.");
  const exponent = Number(match[3] ?? 0);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 30)
    throw new Error("Decimal exponent exceeds supported bounds.");
  let numerator = BigInt(match[1] + (match[2] ?? ""));
  const scale = (match[2]?.length ?? 0) - exponent;
  if (scale < 0) numerator *= 10n ** BigInt(-scale);
  const denominator = scale > 0 ? 10n ** BigInt(scale) : 1n;
  if (numerator <= 0n) throw new Error("A positive decimal is required.");
  return { numerator, denominator };
}

export function canonicalQuotePrice(value: string | number) {
  const { numerator, denominator } = decimal(value);
  const units = (numerator * 10n ** 10n * 2n + denominator) / (denominator * 2n);
  if (units <= 0n || units >= 10n ** 24n) throw new Error("SOL price exceeds quote precision bounds.");
  return `${units / 10n ** 10n}.${(units % 10n ** 10n).toString().padStart(10, "0")}`;
}

export function calculateRewardLamports(referenceRewardUsd: string | number, solPriceUsd: string | number) {
  const reference = decimal(referenceRewardUsd),
    price = decimal(solPriceUsd);
  const lamports =
    (reference.numerator * price.denominator * 1_000_000_000n) / (reference.denominator * price.numerator);
  if (lamports <= 0n || lamports > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Quoted reward produced an invalid lamport amount.");
  return Number(lamports);
}

export function shouldReuseLockedQuote(status: string, quotePriceUsd: string | null, rewardLamports: string | null) {
  return status !== "pending_quote" && Boolean(quotePriceUsd && rewardLamports);
}
