import type { SurgeRewardEntitlement } from "../db/queries/surgeRewardEntitlementQueries.js";

// Signed bytes remain server-side: exposing them would bypass later revocation enforcement.
export function publicSurgeEntitlement<T extends SurgeRewardEntitlement>(entitlement: T): T {
  const metadata = { ...entitlement.metadata };
  delete metadata.payout_raw_transaction_base64;
  return { ...entitlement, metadata };
}
