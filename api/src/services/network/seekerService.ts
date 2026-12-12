import { Connection, PublicKey } from "@solana/web3.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
import { walletIdentityService } from "./walletIdentityService.js";
import { networkAudit, networkTransaction } from "./networkDb.js";
import { dbPool } from "../../config/db.js";
export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
export const SGT_GROUP = "GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
// Token-2022 TLV semantics match the official @solana-mobile/skr-genesis-token 1.0.1 decoder.
// https://github.com/solana-mobile/skr-js/tree/main/packages/skr-genesis-token
// Use existing web3.js byte/address readers so the historical donor dependency cache is untouched.
export function decodeSeekerMint(data: Buffer, mint: string): string | null {
  if (
    data.length < 166 ||
    data[165] !== 1 ||
    data[44] !== 0 ||
    data[45] !== 1 ||
    data.readBigUInt64LE(36) !== 1n
  )
    return null;
  let group: string | null = null,
    metadata: string | null = null,
    member: string | null = null;
  for (let offset = 166; offset + 4 <= data.length;) {
    const type = data.readUInt16LE(offset),
      length = data.readUInt16LE(offset + 2),
      start = offset + 4,
      end = start + length;
    if (type === 0) break;
    if (end > data.length) return null;
    if (type === 18) {
      if (length !== 64 || metadata !== null) return null;
      metadata = new PublicKey(
        data.subarray(start + 32, start + 64),
      ).toBase58();
    }
    if (type === 23) {
      if (
        length !== 72 ||
        group !== null ||
        new PublicKey(data.subarray(start, start + 32)).toBase58() !== mint
      )
        return null;
      group = new PublicKey(data.subarray(start + 32, start + 64)).toBase58();
      member = data.readBigUInt64LE(start + 64).toString();
    }
    offset = end;
  }
  return group === SGT_GROUP && metadata === SGT_GROUP ? member : null;
}
type Token = { mint: string; tokenAccount: string; memberNumber: string };
export type SeekerObserver = {
  observe: (
    address: string,
  ) => Promise<{ genesis: string; slot: number; tokens: Token[] }>;
};
export const mainnetSeekerObserver: SeekerObserver = {
  async observe(address) {
    const url =
      process.env.SURGE_SEEKER_RPC_URL ?? "https://api.mainnet-beta.solana.com";
    if (new URL(url).protocol !== "https:")
      throw Error("Seeker RPC must use HTTPS");
    const rpc = new Connection(url, {
      commitment: "finalized",
      disableRetryOnRateLimit: true,
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(15000) }),
    });
    const genesis = await rpc.getGenesisHash();
    if (genesis !== MAINNET_GENESIS)
      throw Error("Wrong Seeker observation cluster");
    const held = await rpc.getParsedTokenAccountsByOwner(
      new PublicKey(address),
      { programId: new PublicKey(TOKEN_2022) },
      "finalized",
    );
    const candidates = new Map<string, string>();
    for (const row of held.value) {
      const info = row.account.data.parsed?.info;
      if (
        info?.owner === address &&
        info?.tokenAmount?.amount === "1" &&
        typeof info.mint === "string"
      )
        candidates.set(info.mint, row.pubkey.toBase58());
    }
    if (candidates.size > 1000)
      throw Error("Seeker check exceeds bounded RPC workload");
    const tokens: Token[] = [];
    let slot = held.context.slot;
    const list = [...candidates];
    for (let offset = 0; offset < list.length; offset += 100) {
      const batch = list.slice(offset, offset + 100),
        mints = await rpc.getMultipleAccountsInfoAndContext(
          batch.map(([mint]) => new PublicKey(mint)),
          { commitment: "finalized", minContextSlot: slot },
        );
      slot = mints.context.slot;
      for (let i = 0; i < batch.length; i++) {
        const [mint, tokenAccount] = batch[i]!,
          account = mints.value[i];
        if (!account || account.owner.toBase58() !== TOKEN_2022) continue;
        const memberNumber = decodeSeekerMint(account.data, mint);
        if (memberNumber !== null)
          tokens.push({ mint, tokenAccount, memberNumber });
      }
    }
    // Recheck actual token-account ownership at or after mint observation, never a pasted wallet claim.
    const verified: Token[] = [];
    for (let offset = 0; offset < tokens.length; offset += 100) {
      const batch = tokens.slice(offset, offset + 100);
      const accounts = await rpc.getMultipleAccountsInfoAndContext(
        batch.map((t) => new PublicKey(t.tokenAccount)),
        { commitment: "finalized", minContextSlot: slot },
      );
      slot = accounts.context.slot;
      verified.push(
        ...batch.filter((token, i) => {
          const a = accounts.value[i];
          return (
            a &&
            a.owner.toBase58() === TOKEN_2022 &&
            a.data.length >= 165 &&
            new PublicKey(a.data.subarray(0, 32)).toBase58() === token.mint &&
            new PublicKey(a.data.subarray(32, 64)).toBase58() === address &&
            a.data.readBigUInt64LE(64) === 1n
          );
        }),
      );
    }
    return { genesis, slot, tokens: verified };
  },
};
export function createSeekerService(
  observer: SeekerObserver = mainnetSeekerObserver,
) {
  return {
    async status(actor: AuthenticatedUser) {
      const selected = await walletIdentityService.selected(actor),
        ids = selected.authorizations.map((a) => a.authorization_id);
      const latest = ids.length
        ? (
            await dbPool.query(
              "SELECT * FROM network_seeker_verifications WHERE user_id=$1 AND authorization_id=ANY($2::uuid[]) ORDER BY checked_at DESC LIMIT 1",
              [actor.id, ids],
            )
          ).rows[0]
        : null;
      return {
        verification: latest ?? null,
        fresh: Boolean(
          latest && new Date(latest.expires_at).getTime() > Date.now(),
        ),
        ordinary_play_requires_seeker: false,
      };
    },
    async verify(actor: AuthenticatedUser) {
      const selected = (await walletIdentityService.selected(actor))
        .authorizations[0];
      if (!selected)
        throw new AppError(
          "Verify a wallet signature before checking Seeker ownership.",
          403,
          "WALLET_AUTHORIZATION_REQUIRED",
        );
      let observation: Awaited<ReturnType<SeekerObserver["observe"]>>;
      try {
        observation = await observer.observe(selected.wallet_address);
      } catch {
        throw new AppError(
          "Seeker ownership could not be checked right now. Ordinary play remains available.",
          503,
          "SEEKER_RPC_UNAVAILABLE",
        );
      }
      if (
        observation.genesis !== MAINNET_GENESIS ||
        !Number.isSafeInteger(observation.slot) ||
        observation.slot <= 0
      )
        throw new AppError(
          "Seeker ownership observation was rejected.",
          503,
          "SEEKER_OBSERVATION_INVALID",
        );
      return networkTransaction(async (db) => {
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('network-wallet-user:' || $1::text,0))",
          [actor.id],
        );
        const destination = await walletIdentityService.destination(
          actor,
          selected.chain,
          db,
        );
        const current = (
          await db.query(
            "SELECT 1 FROM network_wallet_authorizations WHERE id=$1 AND revoked_at IS NULL AND expires_at>clock_timestamp()",
            [selected.authorization_id],
          )
        ).rowCount;
        if (destination !== selected.wallet_address || !current)
          throw new AppError(
            "Wallet changed during the ownership check. Reconnect and try again.",
            409,
            "SEEKER_WALLET_CHANGED",
          );
        let shared = false;
        for (const token of [...observation.tokens].sort((a, b) =>
          a.mint.localeCompare(b.mint),
        )) {
          await db.query(
            "SELECT pg_advisory_xact_lock(hashtextextended('seeker-mint:' || $1::text,0))",
            [token.mint],
          );
          if (
            (
              await db.query(
                "SELECT 1 FROM network_seeker_tokens t JOIN network_seeker_verifications v ON v.id=t.verification_id WHERE t.mint=$1 AND v.user_id<>$2 AND v.checked_at>clock_timestamp()-INTERVAL '24 hours' LIMIT 1",
                [token.mint, actor.id],
              )
            ).rowCount
          )
            shared = true;
        }
        const v = (
          await db.query(
            `INSERT INTO network_seeker_verifications(user_id,identity_id,authorization_id,wallet_address,genesis_hash,observed_slot,status,review_recommended)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
            [
              actor.id,
              selected.identity_id,
              selected.authorization_id,
              selected.wallet_address,
              observation.genesis,
              observation.slot,
              observation.tokens.length ? "verified" : "not_held",
              shared,
            ],
          )
        ).rows[0];
        for (const token of observation.tokens)
          await db.query(
            "INSERT INTO network_seeker_tokens(verification_id,mint,token_account,member_number) VALUES($1,$2,$3,$4)",
            [v.id, token.mint, token.tokenAccount, token.memberNumber],
          );
        await networkAudit(db, {
          actor,
          event: shared
            ? "seeker.shared_mint_review"
            : "seeker.ownership_observed",
          type: "seeker_verification",
          id: v.id,
          to: v.status,
          details: {
            wallet_address: selected.wallet_address,
            observed_slot: observation.slot,
            token_count: observation.tokens.length,
            review_recommended: shared,
            authority: "mainnet_finalized_token2022_group_membership",
          },
        });
        return {
          verification: v,
          fresh: true,
          ordinary_play_requires_seeker: false,
        };
      });
    },
  };
}
export const seekerService = createSeekerService();
