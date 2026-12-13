export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
import { Connection } from "@solana/web3.js";
import { env } from "../config/env.js";
export function releaseDevnetConnection() {
  return new Connection(env.SURGE_SOLANA_RPC_URL, {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: (input, init) =>
      fetch(input, { ...init, signal: AbortSignal.timeout(10000) }),
  });
}
