import { describe, expect, it } from "vitest";
import {
  applyWalletDeltas,
  entryFundingReservationDeltas,
  holdReleaseDeltas,
  payoutCompletionDeltas,
  payoutRejectionDeltas,
  payoutReservationDeltas
} from "./walletAccounting.js";

describe("walletAccounting", () => {
  it("moves money from available to locked without changing total user balance", () => {
    const next = applyWalletDeltas(
      { availableBalanceMinor: 500000, lockedBalanceMinor: 0, winningsBalanceMinor: 0 },
      [
        { bucket: "available", direction: "debit", amountMinor: 200000 },
        { bucket: "locked", direction: "credit", amountMinor: 200000 }
      ]
    );

    expect(next).toEqual({
      availableBalanceMinor: 300000,
      lockedBalanceMinor: 200000,
      winningsBalanceMinor: 0
    });
  });

  it("rejects transactions that would make any bucket negative", () => {
    expect(() =>
      applyWalletDeltas(
        { availableBalanceMinor: 100000, lockedBalanceMinor: 0, winningsBalanceMinor: 0 },
        [{ bucket: "available", direction: "debit", amountMinor: 150000 }]
      )
    ).toThrow("Wallet transaction would make a balance negative.");
  });

  it("rejects zero or fractional ledger amounts", () => {
    expect(() =>
      applyWalletDeltas(
        { availableBalanceMinor: 100000, lockedBalanceMinor: 0, winningsBalanceMinor: 0 },
        [{ bucket: "available", direction: "credit", amountMinor: 0 }]
      )
    ).toThrow("Wallet ledger amount must be a positive integer.");
  });

  it("reserves entry funding from available first and winnings second", () => {
    const reservation = entryFundingReservationDeltas(
      { availableBalanceMinor: 150000, winningsBalanceMinor: 250000 },
      300000
    );
    const next = applyWalletDeltas(
      { availableBalanceMinor: 150000, lockedBalanceMinor: 0, winningsBalanceMinor: 250000 },
      reservation.deltas
    );

    expect(reservation.split).toEqual({ availableMinor: 150000, winningsMinor: 150000 });
    expect(reservation.deltas).toEqual([
      { bucket: "available", direction: "debit", amountMinor: 150000 },
      { bucket: "winnings", direction: "debit", amountMinor: 150000 },
      { bucket: "locked", direction: "credit", amountMinor: 300000 }
    ]);
    expect(next).toEqual({
      availableBalanceMinor: 0,
      lockedBalanceMinor: 300000,
      winningsBalanceMinor: 100000
    });
  });

  it("allows entry funding fully from winnings when available balance is empty", () => {
    const reservation = entryFundingReservationDeltas(
      { availableBalanceMinor: 0, winningsBalanceMinor: 300000 },
      200000
    );

    expect(reservation.split).toEqual({ availableMinor: 0, winningsMinor: 200000 });
    expect(reservation.deltas).toEqual([
      { bucket: "winnings", direction: "debit", amountMinor: 200000 },
      { bucket: "locked", direction: "credit", amountMinor: 200000 }
    ]);
  });

  it("rejects entry funding only when available plus winnings cannot cover it", () => {
    expect(() =>
      entryFundingReservationDeltas(
        { availableBalanceMinor: 100000, winningsBalanceMinor: 50000 },
        200000
      )
    ).toThrow("Your Skillsroom Balance is not enough for this entry.");
  });

  it("releases entry holds back to the original available and winnings split", () => {
    const next = applyWalletDeltas(
      { availableBalanceMinor: 0, lockedBalanceMinor: 300000, winningsBalanceMinor: 100000 },
      holdReleaseDeltas(300000, {
        funding_split_minor: { available: 150000, winnings: 150000 }
      })
    );

    expect(next).toEqual({
      availableBalanceMinor: 150000,
      lockedBalanceMinor: 0,
      winningsBalanceMinor: 250000
    });
  });

  it("releases older holds without split metadata back to available balance", () => {
    expect(holdReleaseDeltas(300000)).toEqual([
      { bucket: "locked", direction: "debit", amountMinor: 300000 },
      { bucket: "available", direction: "credit", amountMinor: 300000 }
    ]);
  });

  it("reserves payout requests from winnings into locked balance", () => {
    const next = applyWalletDeltas(
      { availableBalanceMinor: 0, lockedBalanceMinor: 100000, winningsBalanceMinor: 500000 },
      payoutReservationDeltas(300000)
    );

    expect(next).toEqual({
      availableBalanceMinor: 0,
      lockedBalanceMinor: 400000,
      winningsBalanceMinor: 200000
    });
  });

  it("returns reserved payout funds to winnings when a payout is rejected", () => {
    const next = applyWalletDeltas(
      { availableBalanceMinor: 0, lockedBalanceMinor: 300000, winningsBalanceMinor: 200000 },
      payoutRejectionDeltas(300000)
    );

    expect(next).toEqual({
      availableBalanceMinor: 0,
      lockedBalanceMinor: 0,
      winningsBalanceMinor: 500000
    });
  });

  it("captures only reserved funds when a payout is completed", () => {
    const next = applyWalletDeltas(
      { availableBalanceMinor: 0, lockedBalanceMinor: 300000, winningsBalanceMinor: 200000 },
      payoutCompletionDeltas(300000)
    );

    expect(next).toEqual({
      availableBalanceMinor: 0,
      lockedBalanceMinor: 0,
      winningsBalanceMinor: 200000
    });
  });

  it("rejects payout completion when the reserved amount is no longer locked", () => {
    expect(() =>
      applyWalletDeltas(
        { availableBalanceMinor: 0, lockedBalanceMinor: 100000, winningsBalanceMinor: 200000 },
        payoutCompletionDeltas(300000)
      )
    ).toThrow("Wallet transaction would make a balance negative.");
  });
});
