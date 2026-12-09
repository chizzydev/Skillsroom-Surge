import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

type CollectionAccountInput = {
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
};

export const manualCollectionAccount = {
  bankName: env.MANUAL_COLLECTION_BANK_NAME,
  accountNumber: env.MANUAL_COLLECTION_ACCOUNT_NUMBER,
  accountName: env.MANUAL_COLLECTION_ACCOUNT_NAME
} as const;

function normalizeText(value?: string) {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function normalizeAccountNumber(value?: string) {
  return (value ?? "").replace(/\D+/g, "");
}

export function assertManualCollectionAccount(input: CollectionAccountInput) {
  const bankMatches = normalizeText(input.bankName) === normalizeText(manualCollectionAccount.bankName);
  const numberMatches = normalizeAccountNumber(input.accountNumber) === normalizeAccountNumber(manualCollectionAccount.accountNumber);
  const nameMatches = normalizeText(input.accountName) === normalizeText(manualCollectionAccount.accountName);

  if (bankMatches && numberMatches && nameMatches) return;

  throw new AppError(
    "Payment destination does not match the official Skillsroom collection account. Refresh the page and use the account details shown by Skillsroom.",
    400,
    "COLLECTION_ACCOUNT_MISMATCH"
  );
}
