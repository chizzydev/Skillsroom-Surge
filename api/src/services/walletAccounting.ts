import type { JsonRecord, WalletBalanceBucket, WalletLedgerDirection } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";

export type WalletBalances = {
  availableBalanceMinor: number;
  lockedBalanceMinor: number;
  winningsBalanceMinor: number;
};

export type WalletDelta = {
  bucket: WalletBalanceBucket;
  direction: WalletLedgerDirection;
  amountMinor: number;
};

export type EntryFundingSplit = {
  availableMinor: number;
  winningsMinor: number;
};

export type EntryFundingReservation = {
  deltas: WalletDelta[];
  split: EntryFundingSplit;
};

function assertPositiveWalletAmount(amountMinor: number) {
  if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
    throw new AppError("Wallet ledger amount must be a positive integer.", 500, "WALLET_LEDGER_AMOUNT_INVALID");
  }
}

function positiveDelta(bucket: WalletBalanceBucket, direction: WalletLedgerDirection, amountMinor: number): WalletDelta | null {
  if (amountMinor <= 0) return null;
  return { bucket, direction, amountMinor };
}

function bucketKey(bucket: WalletBalanceBucket): keyof WalletBalances {
  if (bucket === "available") return "availableBalanceMinor";
  if (bucket === "locked") return "lockedBalanceMinor";
  return "winningsBalanceMinor";
}

function metadataNumber(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function splitFromMetadata(amountMinor: number, metadata?: JsonRecord | null): EntryFundingSplit {
  const rawSplit = metadata?.funding_split_minor;
  if (rawSplit && typeof rawSplit === "object" && !Array.isArray(rawSplit)) {
    const split = rawSplit as Record<string, unknown>;
    const availableMinor = metadataNumber(split.available);
    const winningsMinor = metadataNumber(split.winnings);
    if (
      availableMinor !== null &&
      winningsMinor !== null &&
      availableMinor + winningsMinor === amountMinor
    ) {
      return { availableMinor, winningsMinor };
    }
  }

  return { availableMinor: amountMinor, winningsMinor: 0 };
}

export function entryFundingReservationDeltas(
  balances: Pick<WalletBalances, "availableBalanceMinor" | "winningsBalanceMinor">,
  amountMinor: number
): EntryFundingReservation {
  assertPositiveWalletAmount(amountMinor);
  const playableBalanceMinor = balances.availableBalanceMinor + balances.winningsBalanceMinor;
  if (playableBalanceMinor < amountMinor) {
    throw new AppError("Your Skillsroom Balance is not enough for this entry.", 409, "WALLET_INSUFFICIENT_BALANCE", {
      available_balance_minor: balances.availableBalanceMinor,
      winnings_balance_minor: balances.winningsBalanceMinor,
      playable_balance_minor: playableBalanceMinor,
      required_amount_minor: amountMinor
    });
  }

  const availableMinor = Math.min(balances.availableBalanceMinor, amountMinor);
  const winningsMinor = amountMinor - availableMinor;
  const deltas = [
    positiveDelta("available", "debit", availableMinor),
    positiveDelta("winnings", "debit", winningsMinor),
    { bucket: "locked", direction: "credit", amountMinor }
  ].filter((delta): delta is WalletDelta => delta !== null);

  return { deltas, split: { availableMinor, winningsMinor } };
}

export function holdReleaseDeltas(amountMinor: number, metadata?: JsonRecord | null): WalletDelta[] {
  assertPositiveWalletAmount(amountMinor);
  const split = splitFromMetadata(amountMinor, metadata);
  return [
    { bucket: "locked", direction: "debit", amountMinor },
    positiveDelta("available", "credit", split.availableMinor),
    positiveDelta("winnings", "credit", split.winningsMinor)
  ].filter((delta): delta is WalletDelta => delta !== null);
}

export function payoutReservationDeltas(amountMinor: number): WalletDelta[] {
  assertPositiveWalletAmount(amountMinor);
  return [
    { bucket: "winnings", direction: "debit", amountMinor },
    { bucket: "locked", direction: "credit", amountMinor }
  ];
}

export function payoutRejectionDeltas(amountMinor: number): WalletDelta[] {
  assertPositiveWalletAmount(amountMinor);
  return [
    { bucket: "locked", direction: "debit", amountMinor },
    { bucket: "winnings", direction: "credit", amountMinor }
  ];
}

export function payoutCompletionDeltas(amountMinor: number): WalletDelta[] {
  assertPositiveWalletAmount(amountMinor);
  return [{ bucket: "locked", direction: "debit", amountMinor }];
}

export function applyWalletDeltas(current: WalletBalances, deltas: WalletDelta[]): WalletBalances {
  if (!deltas.length) {
    throw new AppError("Wallet transaction must include at least one ledger entry.", 500, "WALLET_LEDGER_EMPTY");
  }

  const next = { ...current };

  for (const delta of deltas) {
    assertPositiveWalletAmount(delta.amountMinor);

    const key = bucketKey(delta.bucket);
    const signedAmount = delta.direction === "credit" ? delta.amountMinor : -delta.amountMinor;
    next[key] += signedAmount;

    if (next[key] < 0) {
      throw new AppError("Wallet transaction would make a balance negative.", 409, "WALLET_INSUFFICIENT_BALANCE", {
        bucket: delta.bucket,
        attempted_amount_minor: delta.amountMinor
      });
    }
  }

  return next;
}
