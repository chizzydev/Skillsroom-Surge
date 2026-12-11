import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { dbPool } from "../../config/db.js";
import { authQueries } from "../../db/queries/authQueries.js";
import { assertE5dDatabase } from "../e5d/fixtures.js";
import { walletIdentityService as service } from "./walletIdentityService.js";
import { verifyWalletProof } from "./walletProtocol.js";
import { ownedAuthService } from "../ownedAuthService.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import request from "supertest";
import { createApp } from "../../app.js";
import { createDevAccessToken } from "../devAuthTokenService.js";

function wallet() {
  const keys = generateKeyPairSync("ed25519");
  const address = new PublicKey(
    keys.publicKey.export({ format: "der", type: "spki" }).subarray(-32),
  ).toBase58();
  return {
    address,
    signature: (message: string) =>
      sign(null, Buffer.from(message), keys.privateKey).toString("base64"),
  };
}
async function actor() {
  const id = `network-${randomUUID()}`;
  await dbPool.query(
    "INSERT INTO app_users(id,status,email_verified) VALUES($1,'active',TRUE)",
    [id],
  );
  const session = await authQueries.createSession({
    userId: id,
    refreshTokenHash: randomUUID(),
    expiresAt: new Date(Date.now() + 3600000),
  });
  return {
    id,
    sessionId: session.id,
    role: "player",
    status: "active",
  } satisfies AuthenticatedUser;
}
async function link(a: AuthenticatedUser, w = wallet()) {
  const c = await service.challenge(
    { address: w.address, chain: "solana:devnet", purpose: "link" },
    a,
  );
  const input = {
    challengeId: c.id,
    signature: w.signature(c.message),
    recoveryToken: c.recovery_token,
  };
  const result = await service.verify(input, a);
  return { w, c, input, result };
}
describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)(
  "isolated PostgreSQL verified wallet identity",
  () => {
    beforeAll(assertE5dDatabase);
    afterAll(async () => {
      await dbPool.end();
    });
    it("links a signed wallet to the existing account/session and derives its destination", async () => {
      const a = await actor(),
        { w, result } = await link(a);
      expect(await service.destination(a, "solana:devnet")).toBe(w.address);
      expect(result.identity_id).not.toBe(w.address);
      expect(
        (
          await dbPool.query(
            "SELECT user_id FROM network_wallet_identities WHERE id=$1",
            [result.identity_id],
          )
        ).rows[0].user_id,
      ).toBe(a.id);
      await expect(
        service.destination(a, "solana:mainnet"),
      ).rejects.toMatchObject({ code: "WALLET_AUTHORIZATION_REQUIRED" });
    });
    it("converges racing retries to one consumption, grant and audit event", async () => {
      const a = await actor(),
        w = wallet(),
        c = await service.challenge(
          { address: w.address, chain: "solana:devnet", purpose: "link" },
          a,
        );
      const input = {
        challengeId: c.id,
        signature: w.signature(c.message),
        recoveryToken: c.recovery_token,
      };
      const results = await Promise.all(
        Array.from({ length: 5 }, () => service.verify(input, a)),
      );
      expect(new Set(results.map((r) => r.authorization_id)).size).toBe(1);
      expect(results.filter((r) => !r.recovered)).toHaveLength(1);
      expect(
        (
          await dbPool.query(
            "SELECT count(*) FROM network_lifecycle_audit WHERE entity_id=$1 AND event='wallet.authorized'",
            [c.id],
          )
        ).rows[0].count,
      ).toBe("1");
    });
    it("rejects recovery without the independent capability", async () => {
      const a = await actor(),
        { input } = await link(a);
      await expect(
        service.verify({ ...input, recoveryToken: "attacker" }, a),
      ).rejects.toMatchObject({ code: "WALLET_REPLAY_REJECTED" });
    });
    it("rejects a challenge from another account/session", async () => {
      const a = await actor(),
        b = await actor(),
        { input } = await link(a);
      await expect(service.verify(input, b)).rejects.toMatchObject({
        code: "WALLET_SESSION_MISMATCH",
      });
    });
    it("rejects a real signature over altered context and malformed encodings", async () => {
      const a = await actor(),
        w = wallet(),
        c = await service.challenge(
          { address: w.address, chain: "solana:devnet", purpose: "link" },
          a,
        );
      await expect(
        service.verify(
          {
            challengeId: c.id,
            signature: w.signature(
              c.message.replace("Purpose: link", "Purpose: payout"),
            ),
            recoveryToken: c.recovery_token,
          },
          a,
        ),
      ).rejects.toMatchObject({ code: "WALLET_PROOF_INVALID" });
      expect(() =>
        verifyWalletProof(w.address, c.message, w.signature(c.message) + "\n"),
      ).toThrow();
      expect(() =>
        verifyWalletProof(
          w.address,
          c.message,
          Buffer.alloc(65).toString("base64"),
        ),
      ).toThrow();
      const combined = Buffer.concat([
        Buffer.from(c.message),
        Buffer.from(w.signature(c.message), "base64"),
      ]).toString("base64");
      expect(verifyWalletProof(w.address, c.message, combined)).toBe(
        verifyWalletProof(w.address, c.message, w.signature(c.message)),
      );
    });
    it("rejects expiry even for a previously verified proof", async () => {
      const a = await actor(),
        { c, input } = await link(a);
      await dbPool.query(
        "UPDATE network_wallet_challenges SET issued_at=clock_timestamp()-INTERVAL '10 minutes',expires_at=clock_timestamp()-INTERVAL '1 minute' WHERE id=$1",
        [c.id],
      );
      await expect(service.verify(input, a)).rejects.toMatchObject({
        code: "WALLET_CHALLENGE_EXPIRED",
      });
    });
    it("prevents a wallet from belonging to two accounts under a race", async () => {
      const users = await Promise.all([actor(), actor()]),
        w = wallet();
      const cs = await Promise.all(
        users.map((a) =>
          service.challenge(
            { address: w.address, chain: "solana:devnet", purpose: "link" },
            a,
          ),
        ),
      );
      const rs = await Promise.allSettled(
        cs.map((c, i) =>
          service.verify(
            {
              challengeId: c.id,
              signature: w.signature(c.message),
              recoveryToken: c.recovery_token,
            },
            users[i],
          ),
        ),
      );
      expect(rs.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(rs.filter((r) => r.status === "rejected")).toHaveLength(1);
    });
    it("switches the selected wallet without changing the Skillsroom account", async () => {
      const a = await actor(),
        first = await link(a),
        second = await link(a);
      expect(await service.destination(a, "solana:devnet")).toBe(
        second.w.address,
      );
      await expect(service.verify(first.input, a)).rejects.toMatchObject({
        code: "WALLET_AUTHORIZATION_REVOKED",
      });
      expect(
        (
          await dbPool.query(
            "SELECT count(*) FROM network_wallet_identities WHERE user_id=$1 AND revoked_at IS NULL",
            [a.id],
          )
        ).rows[0].count,
      ).toBe("2");
    });
    it("logs into the linked account, recovers the same session, and encrypts delivery at rest", async () => {
      const a = await actor(),
        { w } = await link(a),
        c = await service.challenge({
          address: w.address,
          chain: "solana:devnet",
          purpose: "login",
        });
      const input = {
        challengeId: c.id,
        signature: w.signature(c.message),
        recoveryToken: c.recovery_token,
      };
      const r = await service.verify(input),
        retry = await service.verify(input);
      expect(r.session!.user.id).toBe(a.id);
      expect(retry.session).toEqual(r.session);
      expect(
        (await ownedAuthService.verifyAccessToken(r.session!.access_token)).id,
      ).toBe(a.id);
      const row = (
        await dbPool.query(
          "SELECT delivery_ciphertext FROM network_wallet_challenges WHERE id=$1",
          [c.id],
        )
      ).rows[0];
      expect(row.delivery_ciphertext).not.toContain(r.session!.refresh_token);
      await service.revoke(r.identity_id, a);
      await expect(
        ownedAuthService.verifyAccessToken(r.session!.access_token),
      ).rejects.toMatchObject({ code: "SESSION_REVOKED" });
      await expect(
        service.destination(a, "solana:devnet"),
      ).rejects.toMatchObject({ code: "WALLET_AUTHORIZATION_REQUIRED" });
      await expect(service.verify(input)).rejects.toMatchObject({
        code: "WALLET_NOT_LINKED",
      });
    });
    it("never creates an application account for an unlinked wallet login", async () => {
      const w = wallet(),
        c = await service.challenge({
          address: w.address,
          chain: "solana:devnet",
          purpose: "login",
        });
      await expect(
        service.verify({
          challengeId: c.id,
          signature: w.signature(c.message),
          recoveryToken: c.recovery_token,
        }),
      ).rejects.toMatchObject({ code: "WALLET_NOT_LINKED" });
      expect(
        (
          await dbPool.query("SELECT id FROM app_users WHERE id=$1", [
            w.address,
          ])
        ).rowCount,
      ).toBe(0);
    });
    it("rejects credential-session logout, expired grants, and suspended accounts", async () => {
      const a = await actor();
      await link(a);
      await authQueries.revokeSession(a.sessionId, a.id);
      await expect(
        service.destination(a, "solana:devnet"),
      ).rejects.toMatchObject({ code: "WALLET_SESSION_REVOKED" });
      const b = await actor();
      await link(b);
      await dbPool.query(
        "UPDATE network_wallet_authorizations SET authorized_at=clock_timestamp()-INTERVAL '2 hours',expires_at=clock_timestamp()-INTERVAL '1 hour' WHERE user_id=$1",
        [b.id],
      );
      await expect(
        service.destination(b, "solana:devnet"),
      ).rejects.toMatchObject({ code: "WALLET_AUTHORIZATION_REQUIRED" });
      await dbPool.query("UPDATE app_users SET status='locked' WHERE id=$1", [
        b.id,
      ]);
      await expect(
        service.challenge(
          {
            address: wallet().address,
            chain: "solana:devnet",
            purpose: "link",
          },
          b,
        ),
      ).rejects.toMatchObject({ code: "WALLET_SESSION_REVOKED" });
    });
    it("does not permit lifecycle audit mutation", async () => {
      const a = await actor(),
        { c } = await link(a);
      await expect(
        dbPool.query("DELETE FROM network_lifecycle_audit WHERE entity_id=$1", [
          c.id,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
      await expect(
        dbPool.query(
          "UPDATE network_lifecycle_audit SET event='fabricated' WHERE entity_id=$1",
          [c.id],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    });
    it("HTTP challenge/verification binds the owned account and rejects client-supplied domain/context", async () => {
      const a = await actor(),
        w = wallet(),
        app = createApp(),
        token = createDevAccessToken(a);
      const invalid = await request(app)
        .post("/network/wallet/challenge")
        .set("Authorization", `Bearer ${token}`)
        .send({
          address: w.address,
          chain: "solana:devnet",
          purpose: "link",
          domain: "https://attacker.invalid",
        });
      expect(invalid.status).toBe(400);
      const issued = await request(app)
        .post("/network/wallet/challenge")
        .set("Authorization", `Bearer ${token}`)
        .send({ address: w.address, chain: "solana:devnet", purpose: "link" });
      expect(issued.status).toBe(200);
      const c = issued.body.data as {
        id: string;
        message: string;
        recovery_token: string;
      };
      const verified = await request(app)
        .post("/network/wallet/verify")
        .set("Authorization", `Bearer ${token}`)
        .send({
          challengeId: c.id,
          signature: w.signature(c.message),
          recoveryToken: c.recovery_token,
        });
      expect(verified.status).toBe(200);
      const current = await request(app)
        .get("/network/wallet/authorization")
        .set("Authorization", `Bearer ${token}`);
      expect(
        (
          current.body.data as {
            authorizations: Array<{ wallet_address: string }>;
          }
        ).authorizations[0]!.wallet_address,
      ).toBe(w.address);
      const disconnected = await request(app)
        .post("/network/wallet/disconnect")
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(disconnected.status).toBe(200);
      await expect(
        service.destination(a, "solana:devnet"),
      ).rejects.toMatchObject({ code: "WALLET_AUTHORIZATION_REQUIRED" });
    });
    it("racing wallet login recovery issues exactly one Skillsroom session and rejects recovery after refresh rotation", async () => {
      const a = await actor(),
        { w } = await link(a),
        c = await service.challenge({
          address: w.address,
          chain: "solana:devnet",
          purpose: "login",
        });
      const input = {
        challengeId: c.id,
        signature: w.signature(c.message),
        recoveryToken: c.recovery_token,
      };
      const rs = await Promise.all(
        Array.from({ length: 4 }, () => service.verify(input)),
      );
      expect(new Set(rs.map((r) => r.session!.user.sessionId)).size).toBe(1);
      expect(rs.filter((r) => !r.recovered)).toHaveLength(1);
      const session = rs[0]!.session!;
      expect(session.user.id).toBe(a.id);
      await ownedAuthService.refresh(session.refresh_token, {});
      await expect(service.verify(input)).rejects.toMatchObject({
        code: "WALLET_DELIVERY_ROTATED",
      });
    });
    it("treats a wrong wallet proof as forbidden without invalidating the owned application session", async () => {
      const a = await actor(),
        w = wallet(),
        wrong = wallet(),
        app = createApp(),
        token = createDevAccessToken(a),
        c = await service.challenge(
          { address: w.address, chain: "solana:devnet", purpose: "link" },
          a,
        );
      const response = await request(app)
        .post("/network/wallet/verify")
        .set("Authorization", `Bearer ${token}`)
        .send({
          challengeId: c.id,
          signature: wrong.signature(c.message),
          recoveryToken: c.recovery_token,
        });
      expect(response.status).toBe(403);
      expect((response.body.error as { code: string }).code).toBe(
        "WALLET_PROOF_INVALID",
      );
      expect((await service.selected(a)).authorizations).toHaveLength(0);
      const valid = await service.verify(
        {
          challengeId: c.id,
          signature: w.signature(c.message),
          recoveryToken: c.recovery_token,
        },
        a,
      );
      expect(valid.wallet_address).toBe(w.address);
    });
  },
);
