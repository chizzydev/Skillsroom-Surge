import type { LedgerDirection } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { fundingQueries, type CreateLedgerEntryInput } from "../db/queries/fundingQueries.js";
import type { Queryable } from "../db/dbTypes.js";

type DraftLedgerEntry = Omit<CreateLedgerEntryInput, "transactionId">;

function signedAmount(direction: LedgerDirection, amountMinor: number) {
  return direction === "debit" ? amountMinor : -amountMinor;
}

export const ledgerService = {
  appendBalancedTransaction: async (entries: DraftLedgerEntry[], db: Queryable) => {
    if (entries.length < 2) {
      throw new AppError("A ledger transaction requires at least two entries.", 500, "LEDGER_TRANSACTION_TOO_SMALL");
    }

    const currencies = new Set(entries.map((entry) => entry.currency));
    if (currencies.size !== 1) {
      throw new AppError("A ledger transaction cannot mix currencies.", 500, "LEDGER_CURRENCY_MISMATCH");
    }

    const balance = entries.reduce(
      (total, entry) => total + signedAmount(entry.direction, entry.amountMinor),
      0
    );
    if (balance !== 0) {
      throw new AppError("Ledger transaction is not balanced.", 500, "LEDGER_UNBALANCED_TRANSACTION", { balance });
    }

    return fundingQueries.createLedgerEntries(entries, db);
  }
};
