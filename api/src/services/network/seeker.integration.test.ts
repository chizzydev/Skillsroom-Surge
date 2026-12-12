import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { dbPool } from "../../config/db.js";
import { assertE5dDatabase, economicFixture } from "../e5d/fixtures.js";
import { controlledRuntime } from "../e5d/runtime.js";
import { walletIdentityService } from "./walletIdentityService.js";
import {
  createSeekerService,
  decodeSeekerMint,
  MAINNET_GENESIS,
  SGT_GROUP,
} from "./seekerService.js";
function mintBytes(mint: string) {
  const b = Buffer.alloc(166 + 4 + 64 + 4 + 72);
  b.writeBigUInt64LE(1n, 36);
  b[44] = 0;
  b[45] = 1;
  b[165] = 1;
  b.writeUInt16LE(18, 166);
  b.writeUInt16LE(64, 168);
  new PublicKey(SGT_GROUP).toBuffer().copy(b, 170 + 32);
  b.writeUInt16LE(23, 234);
  b.writeUInt16LE(72, 236);
  new PublicKey(mint).toBuffer().copy(b, 238);
  new PublicKey(SGT_GROUP).toBuffer().copy(b, 238 + 32);
  b.writeBigUInt64LE(123n, 238 + 64);
  return b;
}
describe("Seeker Token-2022 membership decoder", () => {
  it("requires both authoritative group extensions, the matching mint and NFT supply", () => {
    const mint = Keypair.generate().publicKey.toBase58(),
      b = mintBytes(mint);
    expect(decodeSeekerMint(b, mint)).toBe("123");
    b[170 + 32] = (b[170 + 32] ?? 0) ^ 1;
    expect(decodeSeekerMint(b, mint)).toBeNull();
  });
  it("rejects a fake name-only mint, wrong embedded mint, truncation and fungible supply", () => {
    const mint = Keypair.generate().publicKey.toBase58(),
      b = mintBytes(mint);
    expect(
      decodeSeekerMint(Buffer.from("Seeker Genesis Token"), mint),
    ).toBeNull();
    expect(
      decodeSeekerMint(b, Keypair.generate().publicKey.toBase58()),
    ).toBeNull();
    expect(decodeSeekerMint(b.subarray(0, b.length - 1), mint)).toBeNull();
    b.writeBigUInt64LE(2n, 36);
    expect(decodeSeekerMint(b, mint)).toBeNull();
  });
});
describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)(
  "isolated server-bound Seeker trust",
  () => {
    beforeAll(assertE5dDatabase);
    afterAll(async () => {
      await dbPool.end();
    });
    it("never queries a pasted address or unverified account", async () => {
      const f = await economicFixture();
      let reads = 0;
      const service = createSeekerService({
        observe: async () => {
          reads++;
          return { genesis: MAINNET_GENESIS, slot: 1, tokens: [] };
        },
      });
      await expect(service.verify(f.b)).rejects.toMatchObject({
        code: "WALLET_AUTHORIZATION_REQUIRED",
      });
      expect(reads).toBe(0);
    });
    it("records a non-holder honestly and keeps ordinary play open", async () => {
      const f = await economicFixture(),
        runtime = controlledRuntime();
      await runtime.bind(f.b);
      let observed = "";
      const service = createSeekerService({
        observe: async (address) => {
          observed = address;
          return { genesis: MAINNET_GENESIS, slot: 123, tokens: [] };
        },
      });
      const r = await service.verify(f.b);
      expect(observed).toBe(runtime.destination);
      expect(r.verification.status).toBe("not_held");
      expect(r.ordinary_play_requires_seeker).toBe(false);
      expect((await service.status(f.b)).fresh).toBe(true);
    });
    it("fails closed for a wrong network and sanitizes an unavailable keyed RPC", async () => {
      const f = await economicFixture(),
        runtime = controlledRuntime();
      await runtime.bind(f.b);
      await expect(
        createSeekerService({
          observe: async () => ({ genesis: "devnet", slot: 123, tokens: [] }),
        }).verify(f.b),
      ).rejects.toMatchObject({ code: "SEEKER_OBSERVATION_INVALID" });
      await expect(
        createSeekerService({
          observe: async () => {
            throw Error("sensitive provider URL must not leak");
          },
        }).verify(f.b),
      ).rejects.toMatchObject({
        code: "SEEKER_RPC_UNAVAILABLE",
        message: expect.not.stringContaining("sensitive"),
      });
    });
    it("rejects revocation during RPC observation without storing a verification", async () => {
      const f = await economicFixture(),
        runtime = controlledRuntime();
      await runtime.bind(f.b);
      const service = createSeekerService({
        observe: async () => {
          await walletIdentityService.disconnect(f.b);
          return { genesis: MAINNET_GENESIS, slot: 123, tokens: [] };
        },
      });
      await expect(service.verify(f.b)).rejects.toMatchObject({
        code: "WALLET_AUTHORIZATION_REQUIRED",
      });
      expect(
        (
          await dbPool.query(
            "SELECT id FROM network_seeker_verifications WHERE user_id=$1",
            [f.b.id],
          )
        ).rowCount,
      ).toBe(0);
    });
    it("persists immutable mint history and explains repeated device-token use across accounts", async () => {
      const mint = Keypair.generate().publicKey.toBase58(),
        tokenAccount = Keypair.generate().publicKey.toBase58(),
        service = createSeekerService({
          observe: async () => ({
            genesis: MAINNET_GENESIS,
            slot: 123,
            tokens: [{ mint, tokenAccount, memberNumber: "123" }],
          }),
        });
      const first = await economicFixture(),
        second = await economicFixture();
      await controlledRuntime().bind(first.b);
      await controlledRuntime().bind(second.b);
      const a = await service.verify(first.b),
        b = await service.verify(second.b);
      expect(a.verification.review_recommended).toBe(false);
      expect(b.verification.review_recommended).toBe(true);
      expect(b.ordinary_play_requires_seeker).toBe(false);
      await expect(
        dbPool.query(
          "UPDATE network_seeker_verifications SET status='not_held' WHERE id=$1",
          [a.verification.id],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await walletIdentityService.disconnect(second.b);
      expect((await service.status(second.b)).fresh).toBe(false);
    });
  },
);
