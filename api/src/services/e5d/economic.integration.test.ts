import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../mobilePushNotificationService.js", () => ({
  mobilePushNotificationService: { kick: vi.fn(), processPending: vi.fn() },
}));
vi.mock("../emailNotificationService.js", () => ({
  scheduleNotificationEmails: vi.fn(),
}));
import { dbPool } from "../../config/db.js";
import { resultReviewService } from "../resultReviewService.js";
import { createSurgeRewardQuoteService, surgeRewardQuoteService } from "../surgeRewardQuoteService.js";
import { surgeQualificationQueries } from "../../db/queries/surgeQualificationQueries.js";
import { controlledRuntime, economicTraces } from "./runtime.js";
import { createSurgeRewardPayoutService, surgeRewardPayoutService } from "../surgeRewardPayoutService.js";
import { surgeRewardEntitlementQueries as entitlements } from "../../db/queries/surgeRewardEntitlementQueries.js";
import { canonicalQuotePrice, calculateRewardLamports } from "../surgeRewardQuotePolicy.js";
import { publicSurgeEntitlement } from "../surgePublicView.js";
import { assertE5dDatabase, economicFixture, openFixture, readyActor, fixtureManifest } from "./fixtures.js";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { surgeService } from "../surgeService.js";
import { matchRoomService } from "../matchRoomService.js";
import request from "supertest";
import { createApp } from "../../app.js";
import { createDevAccessToken } from "../devAuthTokenService.js";
import { surgeEconomicRuntime } from "../surgeEconomicRuntime.js";
import { riskService } from "../riskService.js";
import { walletIdentityService } from "../network/walletIdentityService.js";

async function qualified(paid = true) {
  const f = await economicFixture(0, paid);
  const claim = await resultReviewService.submitResultClaim({
    matchRoomId: f.room.id,
    actor: f.b,
    claimedWinnerParticipantId: f.participants[1].id,
    evidence: [
      {
        evidenceType: "screenshot",
        uri: `http://127.0.0.1:4101/e5d/${f.id}.png`,
        title: "Synthetic test proof",
      },
    ],
  });
  await resultReviewService.respondToClaim({
    claimId: claim.id,
    actor: f.a,
    response: "agree",
  });
  const e = (await dbPool.query("SELECT * FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id])).rows[0];
  return { ...f, claim, e };
}
async function revoke(f: Awaited<ReturnType<typeof qualified>>) {
  await resultReviewService.reviewClaim({
    claimId: f.claim.id,
    actor: f.reviewer,
    decision: "void_match",
    note: "E5D controlled revocation of synthetic proof",
  });
}
async function quoted() {
  const f = await qualified(),
    net = controlledRuntime();
  await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(f.e.id, f.b);
  await net.bind(f.b);
  return { f, net };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
async function blockedConnections(pattern: string, minimum = 1) {
  for (let i = 0; i < 200; i++) {
    const count = Number(
      (
        await dbPool.query(
          "SELECT count(*) n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1",
          [pattern],
        )
      ).rows[0].n,
    );
    if (count >= minimum) return count;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`Concurrent database requests did not reach the expected lock barrier: ${pattern}`);
}

describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)("E5D real PostgreSQL economic integration", () => {
  beforeAll(assertE5dDatabase);
  afterAll(async () => {
    try {
      if (process.env.E5D_EVIDENCE_DIR) {
        const root = path.resolve(process.env.E5D_EVIDENCE_DIR),
          allowed = path.resolve(process.cwd(), "../evidence/e5d/private");
        if (!root.startsWith(allowed + path.sep)) throw new Error("Evidence directory must remain private to E5D");
        const invariantRows = (
          await dbPool.query(
            `SELECT e.id,e.match_room_id,e.qualification_id,e.surge_offer_id,e.status,e.authorization_status,e.reference_reward_usd,e.quote_price_usd,e.reward_lamports,e.transaction_signature,e.metadata->>'payout_raw_transaction_sha256' raw_hash,
        (SELECT count(*)::int FROM surge_reward_entitlements x WHERE x.qualification_id=e.qualification_id) qualification_entitlement_count,
        (SELECT count(*)::int FROM surge_reward_entitlements x WHERE x.surge_offer_id=e.surge_offer_id) offer_entitlement_count
        FROM surge_reward_entitlements e WHERE e.match_room_id=ANY($1::uuid[])`,
            [fixtureManifest.map((f) => f.roomId)],
          )
        ).rows;
        await mkdir(root, { recursive: true });
        await writeFile(path.join(root, "fixture-manifest.json"), JSON.stringify(fixtureManifest, null, 2));
        await writeFile(path.join(root, "rpc-checkpoint-trace.json"), JSON.stringify(economicTraces, null, 2));
        await writeFile(path.join(root, "invariant-results.json"), JSON.stringify(invariantRows, null, 2));
      }
    } finally {
      await dbPool.end();
    }
  });

  it("A1 zero-entry dispute adjudication completes without legacy financial effects", async () => {
    const f = await economicFixture();
    const submitted = await resultReviewService.submitResultClaim({
      matchRoomId: f.room.id,
      actor: f.b,
      claimedWinnerParticipantId: f.participants[1].id,
      evidence: [
        {
          evidenceType: "screenshot",
          uri: `http://127.0.0.1:4101/e5d/${f.id}.png`,
          title: "Synthetic test proof",
        },
      ],
    });
    const claim = submitted;
    await resultReviewService.respondToClaim({
      claimId: claim.id,
      actor: f.a,
      response: "dispute",
      note: "Synthetic test dispute",
    });
    await resultReviewService.reviewClaim({
      claimId: claim.id,
      actor: f.reviewer,
      decision: "approve_disputed_claim",
      note: "Reviewed synthetic test evidence",
    });
    expect((await dbPool.query("SELECT status FROM match_rooms WHERE id=$1", [f.room.id])).rows[0].status).toBe(
      "completed",
    );
    expect(
      (await dbPool.query("SELECT count(*)::int AS n FROM match_settlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(0);
    expect(
      (
        await dbPool.query("SELECT count(*)::int AS n FROM surge_reward_entitlements WHERE match_room_id=$1", [
          f.room.id,
        ])
      ).rows[0].n,
    ).toBe(1);
  });

  it("B1 a revoked qualified entitlement cannot reuse its locked quote", async () => {
    const f = await economicFixture();
    const claim = await resultReviewService.submitResultClaim({
      matchRoomId: f.room.id,
      actor: f.b,
      claimedWinnerParticipantId: f.participants[1].id,
      evidence: [
        {
          evidenceType: "screenshot",
          uri: `http://127.0.0.1:4101/e5d/${f.id}.png`,
          title: "Synthetic test proof",
        },
      ],
    });
    await resultReviewService.respondToClaim({
      claimId: claim.id,
      actor: f.a,
      response: "agree",
    });
    const e = (await dbPool.query("SELECT * FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
      .rows[0];
    const service = createSurgeRewardQuoteService(controlledRuntime().runtime);
    await service.quoteEntitlement(e.id, f.b);
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await surgeQualificationQueries.markRevoked(
        {
          resultClaimId: claim.id,
          actorUserId: f.reviewer.id,
          source: "result_rejected",
        },
        client,
      );
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    await expect(service.quoteEntitlement(e.id, f.b)).rejects.toMatchObject({
      code: "SURGE_QUALIFICATION_NOT_PAYABLE",
    });
  });

  it("A2 repeated/concurrent approval records one review and one entitlement", async () => {
    const f = await economicFixture();
    const claim = await resultReviewService.submitResultClaim({
      matchRoomId: f.room.id,
      actor: f.b,
      claimedWinnerParticipantId: f.participants[1].id,
      evidence: [
        {
          evidenceType: "screenshot",
          uri: "https://example.invalid/e5d-synthetic-proof",
        },
      ],
    });
    await resultReviewService.respondToClaim({
      claimId: claim.id,
      actor: f.a,
      response: "dispute",
    });
    const action = () =>
      resultReviewService.reviewClaim({
        claimId: claim.id,
        actor: f.reviewer,
        decision: "approve_disputed_claim" as const,
      });
    const results = await Promise.all([action(), action(), action()]);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM match_result_reviews WHERE result_claim_id=$1", [claim.id]))
        .rows[0].n,
    ).toBe(1);
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(1);
  });

  it("D1 unpaid agreement creates qualification but no entitlement", async () => {
    const f = await qualified(false);
    expect(f.e).toBeUndefined();
  });

  it("D2 concurrent entitlement repair returns exactly the same existing entitlement", async () => {
    const f = await qualified();
    const results = await Promise.all(
      Array.from({ length: 4 }, async () => {
        const c = await dbPool.connect();
        try {
          await c.query("BEGIN");
          const r = await entitlements.ensureForQualification(f.e.qualification_id, c);
          await c.query("COMMIT");
          return r;
        } finally {
          c.release();
        }
      }),
    );
    expect(results.every((r) => r.entitlement?.id === f.e.id && !r.created)).toBe(true);
    await expect(
      dbPool.query(
        "INSERT INTO surge_reward_entitlements(qualification_id,surge_offer_id,surge_demand_id,match_room_id,recipient_user_id,reference_reward_usd) SELECT qualification_id,surge_offer_id,surge_demand_id,match_room_id,recipient_user_id,reference_reward_usd FROM surge_reward_entitlements WHERE id=$1",
        [f.e.id],
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("E1 concurrent market requests lock the first committed exact decimal quote", async () => {
    const f = await qualified(),
      a = controlledRuntime(),
      b = controlledRuntime(),
      entered = deferred(),
      release = deferred();
    a.controls.price = "123.456789012345";
    b.controls.price = "2";
    a.runtime.market = async () => {
      entered.resolve();
      await release.promise;
      return {
        priceUsd: a.controls.price,
        timestampKind: "last_updated_at",
        source: "coingecko_simple_price",
        marketTimestamp: a.controls.timestamp,
        observedAt: a.runtime.now().toISOString(),
      };
    };
    const first = createSurgeRewardQuoteService(a.runtime).quoteEntitlement(f.e.id, f.b);
    await entered.promise;
    const second = createSurgeRewardQuoteService(b.runtime).quoteEntitlement(f.e.id, f.b);
    try {
      await blockedConnections("SELECT pg_advisory_lock%");
    } finally {
      release.resolve();
    }
    const [x, y] = await Promise.all([first, second]);
    expect(x.entitlement.quote_price_usd).toBe("123.4567890123");
    expect(y.entitlement.reward_lamports).toBe(x.entitlement.reward_lamports);
    expect(b.counts().marketCount).toBe(0);
    expect(x.entitlement.reward_lamports).toBe(String(500_000_000_000_000_0000n / 1234567890123n));
    await expect(
      dbPool.query("UPDATE surge_reward_entitlements SET reward_lamports=reward_lamports+1 WHERE id=$1", [f.e.id]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it.each([NaN, 0, -1, Number.POSITIVE_INFINITY])("E2 malformed price %s leaves no partial quote", async (price) => {
    const f = await qualified(),
      net = controlledRuntime();
    net.runtime.market = async () => ({
      priceUsd: price,
      timestampKind: "last_updated_at",
      source: "coingecko_simple_price",
      marketTimestamp: net.controls.timestamp,
      observedAt: net.runtime.now().toISOString(),
    });
    await expect(createSurgeRewardQuoteService(net.runtime).quoteEntitlement(f.e.id, f.b)).rejects.toMatchObject({
      code: "SURGE_COINGECKO_PRICE_INVALID",
    });
    expect((await entitlements.findByIdForRecipient(f.e.id, f.b.id))?.status).toBe("pending_quote");
  });
  it.each([0, -1000, 1])("E3 missing/stale/future market timestamp offset %s is rejected", async (offset) => {
    const f = await qualified(),
      net = controlledRuntime();
    net.controls.timestamp = offset === 0 ? 0 : net.controls.timestamp + offset;
    await expect(createSurgeRewardQuoteService(net.runtime).quoteEntitlement(f.e.id, f.b)).rejects.toMatchObject({
      code: "SURGE_COINGECKO_MARKET_STALE",
    });
  });
  it("E4 decimal conversion uses an integer oracle and rejects unrepresentable rewards", () => {
    expect(canonicalQuotePrice("0.12345678905")).toBe("0.1234567891");
    expect(calculateRewardLamports("0.5", "3")).toBe(166666666);
    expect(() => calculateRewardLamports("0.0000000001", "100")).toThrow();
    expect(() => calculateRewardLamports("1", "0.0000000000001")).toThrow();
  });

  it("F1 racing payouts create one signed identity and one ledger effect; paid retry performs no RPC", async () => {
    const { f, net } = await quoted(),
      service = createSurgeRewardPayoutService(net.runtime);
    const results = await Promise.all(
      Array.from({ length: 4 }, () => service.payEntitlement(f.e.id, net.destination, f.b)),
    );
    expect(results.every((r) => r.entitlement.status === "paid")).toBe(true);
    expect(new Set(results.map((r) => r.entitlement.transaction_signature)).size).toBe(1);
    expect(net.ledger.size).toBe(1);
    expect(net.counts().sendCount).toBe(1);
    expect(net.counts().signerCount).toBe(1);
    expect([...net.ledger.values()][0]!.amounts).toEqual(["5000000"]);
    const before = net.counts();
    await service.payEntitlement(f.e.id, net.destination, f.b);
    expect(net.counts()).toEqual(before);
    expect(publicSurgeEntitlement(results[0]!.entitlement).metadata.payout_raw_transaction_base64).toBeUndefined();
    await expect(
      dbPool.query("UPDATE surge_reward_entitlements SET transaction_signature='replacement' WHERE id=$1", [f.e.id]),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("F2 reward amount is separate from recipient bootstrap", async () => {
    const { f, net } = await quoted();
    net.controls.accountExists = false;
    await createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b);
    expect([...net.ledger.values()][0]!.amounts).toEqual(["890880", "5000000"]);
  });

  it.each([
    "payout.signed",
    "payout.reservationWritten",
    "payout.reserved",
    "payout.broadcastIntentCommitted",
    "payout.broadcastReturned",
    "payout.confirmedObserved",
    "payout.paidCommitted",
  ])("F3 recovery after %s preserves at most one economic effect", async (crashAt) => {
    const { f, net } = await quoted();
    let fired = false;
    const original = net.runtime.checkpoint;
    net.runtime.checkpoint = async (name, context) => {
      await original(name, context);
      if (name === crashAt && !fired) {
        fired = true;
        throw new Error("Injected process failure");
      }
    };
    await expect(
      createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b),
    ).rejects.toThrow("Injected process failure");
    const before = await entitlements.findByIdForRecipient(f.e.id, f.b.id);
    const result = await createSurgeRewardPayoutService({
      ...net.runtime,
    }).payEntitlement(f.e.id, net.destination, f.b);
    if (before?.transaction_signature)
      expect(result.entitlement.transaction_signature).toBe(before.transaction_signature);
    expect(net.ledger.size).toBeLessThanOrEqual(1);
    expect(net.counts().sendCount).toBeLessThanOrEqual(1);
    if (crashAt === "payout.broadcastIntentCommitted") {
      expect(result.entitlement.status).toBe("payout_pending");
      expect(net.ledger.size).toBe(0);
    } else expect(result.entitlement.status).toBe("paid");
  });

  it("F4 accepted broadcast with lost response reconciles the original signature", async () => {
    const { f, net } = await quoted();
    net.controls.failAfterSend = true;
    const result = await createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b);
    expect(result.entitlement.status).toBe("paid");
    expect(net.ledger.size).toBe(1);
    expect(net.counts().sendCount).toBe(1);
  });

  it("G1 ambiguous expired payout and concurrent reconciliation never create another identity", async () => {
    const { f, net } = await quoted();
    net.controls.confirmed = false;
    const service = createSurgeRewardPayoutService(net.runtime),
      first = await service.payEntitlement(f.e.id, net.destination, f.b);
    net.controls.height = 201;
    await Promise.all([
      service.reconcileEntitlement(f.e.id, f.b),
      service.reconcilePending(),
      service.payEntitlement(f.e.id, net.destination, f.b),
    ]);
    const held = await entitlements.findByIdForRecipient(f.e.id, f.b.id);
    expect(held?.transaction_signature).toBe(first.entitlement.transaction_signature);
    expect(held?.metadata.payout_reconciliation_state).toBe("expired_unknown");
    expect(net.counts().sendCount).toBe(1);
    net.controls.confirmed = true;
    const recovered = await service.reconcileEntitlement(f.e.id, f.b);
    expect(recovered.entitlement.status).toBe("paid");
    expect(net.counts().sendCount).toBe(1);
  });

  it("B2 revocation after reservation prohibits first broadcast and cannot be resurrected", async () => {
    const { f, net } = await quoted();
    net.runtime.checkpoint = async (name) => {
      if (name === "payout.reserved") throw new Error("Stop after reservation");
    };
    await expect(
      createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b),
    ).rejects.toThrow("Stop after reservation");
    await revoke(f);
    net.runtime.checkpoint = async () => {};
    await expect(
      createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b),
    ).rejects.toMatchObject({ code: "SURGE_QUALIFICATION_NOT_PAYABLE" });
    expect(net.counts().sendCount).toBe(0);
    const c = await dbPool.connect();
    try {
      await c.query("BEGIN");
      expect(
        await surgeQualificationQueries.markQualified(
          {
            resultClaimId: f.claim.id,
            actorUserId: f.reviewer.id,
            source: "adjudication",
          },
          c,
        ),
      ).toBeNull();
      await c.query("COMMIT");
    } finally {
      c.release();
    }
  });

  it("B3 broadcast wins serialization; later revocation preserves and reconciles historical payment", async () => {
    const { f, net } = await quoted(),
      entered = deferred(),
      release = deferred();
    net.controls.confirmed = false;
    net.runtime.checkpoint = async (name) => {
      if (name === "payout.broadcastIntentCommitted") {
        entered.resolve();
        await release.promise;
      }
    };
    const payment = createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b);
    await entered.promise;
    const revocation = revoke(f);
    try {
      await blockedConnections("SELECT pg_advisory_xact_lock%");
    } finally {
      release.resolve();
    }
    await payment;
    await revocation;
    expect(net.counts().sendCount).toBe(1);
    net.controls.confirmed = true;
    const settled = await createSurgeRewardPayoutService(net.runtime).reconcileEntitlement(f.e.id, f.b);
    expect(settled.entitlement.status).toBe("paid");
    expect(
      (await dbPool.query("SELECT authorization_status FROM surge_reward_entitlements WHERE id=$1", [f.e.id])).rows[0]
        .authorization_status,
    ).toBe("revoked");
  });

  it("C1 two authenticated HTTP recipients race one seat; winner replay returns the assignment", async () => {
    const f = await openFixture(),
      other = await economicFixture();
    await readyActor(other.b, f.game.id);
    const rw = (
      await dbPool.query(
        "INSERT INTO surge_ready_windows(user_id,game_id,platform,region,skill_level,expires_at) VALUES($1,$2,'Mobile','Nigeria','competitive',NOW()+INTERVAL '1 hour') RETURNING *",
        [other.b.id, f.game.id],
      )
    ).rows[0];
    const offer = (
      await dbPool.query(
        "INSERT INTO surge_offers(demand_id,ready_window_id,recipient_user_id,status,incentive_tier,expires_at) VALUES($1,$2,$3,'delivered','normal',NOW()+INTERVAL '1 hour') RETURNING *",
        [f.demand.id, rw.id, other.b.id],
      )
    ).rows[0];
    // Remove the unrelated active setup assignment for the second recipient.
    await dbPool.query("UPDATE match_rooms SET status='completed' WHERE id=$1", [other.room.id]);
    const blocker = await dbPool.connect();
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM match_challenges WHERE id=$1 FOR UPDATE", [f.challenge.id]);
    const app = createApp(),
      call = (id: string, actor: typeof f.b) =>
        request(app)
          .post(`/surge/offers/${id}/accept`)
          .set("Authorization", `Bearer ${createDevAccessToken(actor)}`);
    const pending = [Promise.resolve(call(f.offer.id, f.b)), Promise.resolve(call(offer.id, other.b))];
    // Both operations wait behind the held challenge: one directly and one at
    // the shared creator assignment lock acquired before the challenge lock.
    let waiting = 0;
    for (let i = 0; i < 200 && waiting < 2; i++) {
      waiting = Number(
        (
          await dbPool.query(
            "SELECT count(*) n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND application_name=ANY($1::text[])",
            [[`surge-accept:${f.offer.id}`,`surge-accept:${offer.id}`]],
          )
        ).rows[0].n,
      );
      if (waiting < 2) await new Promise((r) => setTimeout(r, 10));
    }
    await blocker.query("COMMIT");
    blocker.release();
    expect(waiting).toBe(2);
    const responses = await Promise.all(pending);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = responses[0]!.status === 201 ? { id: f.offer.id, actor: f.b } : { id: offer.id, actor: other.b };
    expect((await call(winner.id, winner.actor)).status).toBe(201);
    expect(
      (
        await dbPool.query(
          "SELECT count(*)::int n FROM match_participants WHERE match_room_id=$1 AND slot='player_b' AND participant_status='joined'",
          [f.room.id],
        )
      ).rows[0].n,
    ).toBe(1);
    expect((await dbPool.query("SELECT status FROM match_rooms WHERE id=$1", [f.room.id])).rows[0].status).toBe(
      "funded",
    );
    const loser = responses.find((r) => r.status === 409)!;
    expect(loser.body).toMatchObject({
      ok: false,
      error: { code: "SURGE_OFFER_NOT_AVAILABLE" },
    });
  });

  it.each(["ordinary", "surge"])("C2 ordinary/Surge acceptance race with %s queued first", async (first) => {
    const f = await openFixture();
    const actions = [
      () => matchRoomService.acceptChallenge(f.challenge.id, f.b),
      () => surgeService.acceptOffer(f.offer.id, f.b),
    ];
    if (first === "surge") actions.reverse();
    const results = await Promise.allSettled(actions.map((fn) => fn()));
    expect(results.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(
      (
        await dbPool.query(
          "SELECT count(*)::int n FROM match_participants WHERE match_room_id=$1 AND slot='player_b'",
          [f.room.id],
        )
      ).rows[0].n,
    ).toBe(1);
    expect(
      (
        await dbPool.query(
          "SELECT count(*)::int n FROM match_state_events WHERE match_room_id=$1 AND to_status='funded'",
          [f.room.id],
        )
      ).rows[0].n,
    ).toBe(1);
  });

  it("C3 two shortages cannot simultaneously assign the same available candidate", async () => {
    const f = await openFixture(),
      g = await openFixture();
    await dbPool.query("UPDATE surge_demands SET game_id=$2 WHERE id=$1", [g.demand.id, f.game.id]);
    await dbPool.query("UPDATE surge_offers SET recipient_user_id=$2,ready_window_id=$3 WHERE id=$1", [
      g.offer.id,
      f.b.id,
      f.rw.id,
    ]);
    const results = await Promise.allSettled([
      surgeService.acceptOffer(f.offer.id, f.b),
      surgeService.acceptOffer(g.offer.id, f.b),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });

  it.each(["expired", "cancelled", "profile", "availability"])(
    "C4 %s offer eligibility cannot form a match",
    async (reason) => {
      const f = await openFixture();
      if (reason === "expired")
        await dbPool.query("UPDATE surge_offers SET expires_at=NOW() WHERE id=$1", [f.offer.id]);
      if (reason === "cancelled")
        await dbPool.query("UPDATE surge_demands SET status='cancelled' WHERE id=$1", [f.demand.id]);
      if (reason === "profile")
        await dbPool.query("UPDATE player_profiles SET age_confirmed_at=NULL WHERE user_id=$1", [f.b.id]);
      if (reason === "availability")
        await dbPool.query("UPDATE surge_ready_windows SET status='cancelled' WHERE id=$1", [f.rw.id]);
      await expect(surgeService.acceptOffer(f.offer.id, f.b)).rejects.toBeDefined();
      expect(
        (
          await dbPool.query(
            "SELECT count(*)::int n FROM match_participants WHERE match_room_id=$1 AND slot='player_b'",
            [f.room.id],
          )
        ).rows[0].n,
      ).toBe(0);
    },
  );

  it("A3 ordinary zero-entry join reaches funded without financial rows; replay is stable", async () => {
    const f = await openFixture(),
      r = await matchRoomService.joinRoomByCode(f.room.room_code, f.b);
    expect(r.room.status).toBe("funded");
    expect((await matchRoomService.joinRoomByCode(f.room.room_code, f.b)).participant.id).toBe(r.participant.id);
    expect(
      (
        await dbPool.query(
          "SELECT count(*)::int n FROM match_participants WHERE match_room_id=$1 AND funding_status='approved'",
          [f.room.id],
        )
      ).rows[0].n,
    ).toBe(2);
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM match_settlements WHERE match_room_id=$1", [f.room.id])).rows[0]
        .n,
    ).toBe(0);
  });

  it("A4 zero-entry response deadline adjudication completes once without legacy money", async () => {
    const f = await economicFixture();
    const claim = await resultReviewService.submitResultClaim({
      matchRoomId: f.room.id,
      actor: f.b,
      claimedWinnerParticipantId: f.participants[1].id,
      evidence: [
        {
          evidenceType: "screenshot",
          uri: "https://example.invalid/e5d-timeout-proof",
        },
      ],
    });
    await dbPool.query(
      "UPDATE match_result_claims SET opponent_response_due_at=NOW()-INTERVAL '1 second' WHERE id=$1",
      [claim.id],
    );
    await Promise.all([
      resultReviewService.markSubmittedClaimOverdue(claim.id),
      resultReviewService.markSubmittedClaimOverdue(claim.id),
    ]);
    expect((await dbPool.query("SELECT status FROM match_rooms WHERE id=$1", [f.room.id])).rows[0].status).toBe(
      "completed",
    );
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(1);
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM match_settlements WHERE match_room_id=$1", [f.room.id])).rows[0]
        .n,
    ).toBe(0);
  });

  it("A5 genuine positive-entry result retains legacy settlement and winnings credit", async () => {
    const f = await economicFixture(1000, false);
    const claim = await resultReviewService.submitResultClaim({
      matchRoomId: f.room.id,
      actor: f.b,
      claimedWinnerParticipantId: f.participants[1].id,
      evidence: [
        {
          evidenceType: "screenshot",
          uri: "https://example.invalid/e5d-positive-proof",
        },
      ],
    });
    await resultReviewService.respondToClaim({
      claimId: claim.id,
      actor: f.a,
      response: "agree",
    });
    await resultReviewService.reviewClaim({
      claimId: claim.id,
      actor: f.reviewer,
      decision: "approve_claim",
    });
    const settlement = (
      await dbPool.query("SELECT gross_pool_minor,payout_minor FROM match_settlements WHERE match_room_id=$1", [
        f.room.id,
      ])
    ).rows[0];
    expect(Number(settlement.gross_pool_minor)).toBe(2000);
    expect(Number(settlement.payout_minor)).toBeGreaterThan(0);
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(0);
  });

  it.each(["blocked", "revoked"] as const)(
    "B4 %s rejects pending/quoted/reserved economics through actual review",
    async (state) => {
      for (const stage of ["pending_quote", "quoted", "payout_pending"]) {
        const f = await qualified(),
          net = controlledRuntime(),
          quote = createSurgeRewardQuoteService(net.runtime),
          pay = createSurgeRewardPayoutService(net.runtime);
        if (stage !== "pending_quote") await quote.quoteEntitlement(f.e.id, f.b);
        if (stage === "payout_pending") {
          await net.bind(f.b);
          net.runtime.checkpoint = async (n) => {
            if (n === "payout.reserved") throw new Error("Pause");
          };
          await expect(pay.payEntitlement(f.e.id, net.destination, f.b)).rejects.toThrow("Pause");
          net.runtime.checkpoint = async () => {};
        }
        await resultReviewService.reviewClaim({
          claimId: f.claim.id,
          actor: f.reviewer,
          decision: state === "blocked" ? "mark_disputed" : "void_match",
          note: "E5D controlled hold review",
        });
        await expect(quote.quoteEntitlement(f.e.id, f.b)).rejects.toMatchObject({
          code: "SURGE_QUALIFICATION_NOT_PAYABLE",
        });
        await expect(pay.payEntitlement(f.e.id, net.destination, f.b)).rejects.toBeDefined();
        expect(net.counts().sendCount).toBe(0);
        expect((await entitlements.findByIdForRecipient(f.e.id, f.b.id))?.status).toBe(stage);
      }
    },
  );

  it("D3 rollback after qualification and entitlement insertion leaves no partial economic facts", async () => {
    const f = await economicFixture(),
      claim = await resultReviewService.submitResultClaim({
        matchRoomId: f.room.id,
        actor: f.b,
        claimedWinnerParticipantId: f.participants[1].id,
        evidence: [
          {
            evidenceType: "screenshot",
            uri: "https://example.invalid/rollback-proof",
          },
        ],
      });
    const c = await dbPool.connect();
    try {
      await c.query("BEGIN");
      await c.query("UPDATE match_result_claims SET status='opponent_agreed' WHERE id=$1", [claim.id]);
      const q = await surgeQualificationQueries.markQualified(
        {
          resultClaimId: claim.id,
          source: "opponent_agreement",
          actorUserId: f.a.id,
        },
        c,
      );
      expect((await entitlements.ensureForQualification(q!.id, c)).created).toBe(true);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(0);
    await resultReviewService.respondToClaim({
      claimId: claim.id,
      actor: f.a,
      response: "agree",
    });
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(1);
  });

  it("E5 lost quote response returns committed snapshot without another market request", async () => {
    const f = await qualified(),
      net = controlledRuntime();
    net.runtime.checkpoint = async (n) => {
      if (n === "quote.committed") throw new Error("Response lost");
    };
    await expect(createSurgeRewardQuoteService(net.runtime).quoteEntitlement(f.e.id, f.b)).rejects.toThrow(
      "Response lost",
    );
    net.runtime.checkpoint = async () => {};
    net.controls.price = "1";
    const r = await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(f.e.id, f.b);
    expect(r.entitlement.quote_price_usd).toBe("100.0000000000");
    expect(net.counts().marketCount).toBe(1);
  });

  it.each(["429", "timeout"])("E6 market %s leaves pending quote retryable", async (failure) => {
    const f = await qualified(),
      net = controlledRuntime(),
      market = net.runtime.market;
    net.runtime.market = async () => {
      throw new Error(failure);
    };
    await expect(createSurgeRewardQuoteService(net.runtime).quoteEntitlement(f.e.id, f.b)).rejects.toThrow(failure);
    expect((await entitlements.findByIdForRecipient(f.e.id, f.b.id))?.quote_price_usd).toBeNull();
    net.runtime.market = market;
    expect((await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(f.e.id, f.b)).quote_locked).toBe(true);
  });

  it("F5 RPC signature mismatch never replaces the reserved original", async () => {
    const { f, net } = await quoted();
    net.controls.mismatch = true;
    const service = createSurgeRewardPayoutService(net.runtime);
    await expect(service.payEntitlement(f.e.id, net.destination, f.b)).rejects.toMatchObject({
      code: "SURGE_PAYOUT_SIGNATURE_MISMATCH",
    });
    const reserved = await entitlements.findByIdForRecipient(f.e.id, f.b.id);
    expect(net.ledger.has(reserved!.transaction_signature!)).toBe(true);
    expect((await service.reconcileEntitlement(f.e.id, f.b)).entitlement.transaction_signature).toBe(
      reserved!.transaction_signature,
    );
    expect(net.counts().sendCount).toBe(1);
  });

  it("G2 explicit chain failure is retained without replacement or a paid transition", async () => {
    const { f, net } = await quoted();
    net.controls.chainError = true;
    const service = createSurgeRewardPayoutService(net.runtime);
    const first = await service.payEntitlement(f.e.id, net.destination, f.b);
    expect(first.entitlement.status).toBe("payout_pending");
    expect(first.entitlement.metadata.payout_reconciliation_state).toBe("chain_failed");
    const retry = await service.payEntitlement(f.e.id, net.destination, f.b);
    expect(retry.entitlement.transaction_signature).toBe(first.entitlement.transaction_signature);
    expect(net.counts().sendCount).toBe(1);
    expect([...net.ledger.values()].filter((row) => row.executed)).toHaveLength(0);
  });

  it("HTTP quote/payout expose exact contract and never expose executable signed bytes", async () => {
    const f = await qualified(),
      net = controlledRuntime(),
      app = createApp(),
      token = createDevAccessToken(f.b);
    await net.bind(f.b);
    const quote = vi
      .spyOn(surgeRewardQuoteService, "quoteEntitlement")
      .mockImplementation(createSurgeRewardQuoteService(net.runtime).quoteEntitlement);
    const pay = vi
      .spyOn(surgeRewardPayoutService, "payEntitlement")
      .mockImplementation(createSurgeRewardPayoutService(net.runtime).payEntitlement);
    try {
      const quoted = await request(app)
        .post(`/surge/reward-entitlements/${f.e.id}/quote`)
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(quoted.status).toBe(200);
      expect(quoted.body).toMatchObject({
        ok: true,
        data: {
          quote_locked: true,
          reused: false,
          entitlement: {
            id: f.e.id,
            status: "quoted",
            reward_lamports: "5000000",
            quote_price_usd: "100.0000000000",
          },
        },
      });
      const paid = await request(app)
        .post(`/surge/reward-entitlements/${f.e.id}/payout`)
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(paid.status).toBe(200);
      expect(paid.body).toMatchObject({
        ok: true,
        data: {
          broadcast: true,
          entitlement: {
            id: f.e.id,
            status: "paid",
            wallet_address: net.destination,
            reward_lamports: "5000000",
          },
        },
      });
      expect(JSON.stringify(paid.body)).not.toContain("payout_raw_transaction_base64");
      const me = await request(app).get("/surge/me").set("Authorization", `Bearer ${token}`);
      expect(me.status).toBe(200);
      expect(JSON.stringify(me.body)).not.toContain("payout_raw_transaction_base64");
      const stranger = await request(app)
        .post(`/surge/reward-entitlements/${f.e.id}/payout`)
        .set("Authorization", `Bearer ${createDevAccessToken(f.a)}`)
        .send({ wallet_address: net.destination });
      expect(stranger.status).toBe(404);
      expect(stranger.body).toMatchObject({
        ok: false,
        error: {
          code: "SURGE_REWARD_ENTITLEMENT_NOT_FOUND",
          message: "Reward entitlement was not found.",
          requestId: expect.any(String),
        },
      });
    } finally {
      quote.mockRestore();
      pay.mockRestore();
    }
  });

  it("HTTP denied revoked payout returns a defined domain failure and no chain effect", async () => {
    const { f, net } = await quoted();
    await revoke(f);
    const app = createApp();
    const pay = vi
      .spyOn(surgeRewardPayoutService, "payEntitlement")
      .mockImplementation(createSurgeRewardPayoutService(net.runtime).payEntitlement);
    try {
      const result = await request(app)
        .post(`/surge/reward-entitlements/${f.e.id}/payout`)
        .set("Authorization", `Bearer ${createDevAccessToken(f.b)}`)
        .send({ wallet_address: net.destination });
      expect(result.status).toBe(409);
      expect(result.body).toMatchObject({
        ok: false,
        error: {
          code: "SURGE_QUALIFICATION_NOT_PAYABLE",
          message: "This reward is not backed by currently qualified participation.",
          requestId: expect.any(String),
        },
      });
      expect(net.counts().sendCount).toBe(0);
      expect(net.counts().signerCount).toBe(0);
    } finally {
      pay.mockRestore();
    }
  });

  it("D4 database denies state jumps and delete/reissue of historical entitlement", async () => {
    const f = await qualified();
    await expect(
      dbPool.query(
        "UPDATE surge_reward_entitlements SET status='paid',transaction_signature='fake',paid_at=NOW() WHERE id=$1",
        [f.e.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(dbPool.query("DELETE FROM surge_reward_entitlements WHERE id=$1", [f.e.id])).rejects.toMatchObject({
      code: "23514",
    });
  });

  it("B5 revocation of paid activity preserves every financial fact", async () => {
    const { f, net } = await quoted();
    await createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b);
    const before = await entitlements.findByIdForRecipient(f.e.id, f.b.id);
    await revoke(f);
    const after = await entitlements.findByIdForRecipient(f.e.id, f.b.id);
    for (const field of [
      "status",
      "paid_at",
      "transaction_signature",
      "wallet_address",
      "quote_price_usd",
      "quote_timestamp",
      "reward_lamports",
    ] as const)
      expect(after![field]).toEqual(before![field]);
    expect(after!.metadata).toEqual(before!.metadata);
    expect(after!.authorization_status).toBe("revoked");
  });

  it("D5 missing-entitlement repair races normal qualification handler without duplicates", async () => {
    const f = await economicFixture(),
      claim = await resultReviewService.submitResultClaim({
        matchRoomId: f.room.id,
        actor: f.b,
        claimedWinnerParticipantId: f.participants[1].id,
        evidence: [{ evidenceType: "screenshot", uri: "https://example.invalid/e5d-repair-proof" }],
      });
    const c = await dbPool.connect();
    let qId: string;
    try {
      await c.query("BEGIN");
      await c.query("UPDATE match_result_claims SET status='opponent_agreed' WHERE id=$1", [claim.id]);
      qId = (await surgeQualificationQueries.markQualified(
        { resultClaimId: claim.id, source: "opponent_agreement", actorUserId: f.a.id },
        c,
      ))!.id;
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    const results = await Promise.all(
      [true, false].map(async (normal) => {
        const db = await dbPool.connect();
        try {
          await db.query("BEGIN");
          if (normal)
            await surgeQualificationQueries.markQualified(
              { resultClaimId: claim.id, source: "opponent_agreement", actorUserId: f.a.id },
              db,
            );
          const result = await entitlements.ensureForQualification(qId, db);
          await db.query("COMMIT");
          return result;
        } finally {
          db.release();
        }
      }),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.entitlement?.id)).size).toBe(1);
  });

  it("D6 agreement without supported proof cannot issue a reward entitlement", async () => {
    const f = await economicFixture();
    await expect(
      resultReviewService.submitResultClaim({
        matchRoomId: f.room.id,
        actor: f.b,
        claimedWinnerParticipantId: f.participants[1].id,
        evidence: [{ evidenceType: "note", title: "No image proof" }],
      }),
    ).rejects.toMatchObject({ code: "RESULT_IMAGE_EVIDENCE_REQUIRED" });
    expect(
      (await dbPool.query("SELECT count(*)::int n FROM surge_reward_entitlements WHERE match_room_id=$1", [f.room.id]))
        .rows[0].n,
    ).toBe(0);
  });

  it("F6 bound wallet cannot change on pending or paid retries", async () => {
    const { f, net } = await quoted();
    net.controls.confirmed = false;
    const service = createSurgeRewardPayoutService(net.runtime);
    await service.payEntitlement(f.e.id, net.destination, f.b);
    await expect(service.payEntitlement(f.e.id, controlledRuntime().destination, f.b)).rejects.toMatchObject({
      code: "SURGE_PAYOUT_WALLET_ALREADY_BOUND",
    });
    expect(net.counts().sendCount).toBe(1);
  });

  it("F7 default live signer refuses the test resource boundary", () => {
    expect(() => surgeEconomicRuntime.payer()).toThrow("isolated E5 development database");
  });

  it.each(["room", "restricted", "suspended", "banned"])(
    "B6 active %s moderation hold prevents a new payment",
    async (hold) => {
      const { f, net } = await quoted();
      if (hold === "room")
        await riskService.createRoomHold({
          matchRoomId: f.room.id,
          actor: f.reviewer,
          reason: "E5D synthetic review hold",
          severity: "high",
        });
      else await dbPool.query("UPDATE app_users SET moderation_status=$2 WHERE id=$1", [f.b.id, hold]);
      await expect(
        createSurgeRewardPayoutService(net.runtime).payEntitlement(f.e.id, net.destination, f.b),
      ).rejects.toMatchObject({ code: "SURGE_QUALIFICATION_NOT_PAYABLE" });
      expect(net.counts().signerCount).toBe(0);
      expect(net.counts().sendCount).toBe(0);
    },
  );

  it("B7 moderation hold waits behind an irreversible broadcast then permits historical reconciliation only", async () => {
    const { f, net } = await quoted(),
      entered = deferred(),
      release = deferred();
    net.controls.confirmed = false;
    net.runtime.checkpoint = async (name) => {
      if (name === "payout.broadcastIntentCommitted") {
        entered.resolve();
        await release.promise;
      }
    };
    const pay = createSurgeRewardPayoutService(net.runtime),
      pending = pay.payEntitlement(f.e.id, net.destination, f.b);
    await entered.promise;
    const hold = riskService.createRoomHold({
      matchRoomId: f.room.id,
      actor: f.reviewer,
      reason: "Concurrent E5D synthetic hold",
      severity: "high",
    });
    // The INSERT trigger is blocked by the payout's shared advisory authorization lock.
    try {
      await blockedConnections("INSERT INTO room_moderation_holds%");
    } finally {
      release.resolve();
    }
    await pending;
    await hold;
    await expect(pay.payEntitlement(f.e.id, net.destination, f.b)).rejects.toMatchObject({
      code: "SURGE_QUALIFICATION_NOT_PAYABLE",
    });
    expect(net.counts().sendCount).toBe(1);
    net.controls.confirmed = true;
    expect((await pay.reconcileEntitlement(f.e.id, f.b)).entitlement.status).toBe("paid");
  });

  it.each(["disabled", "banned"])(
    "C5 stale active token cannot overwrite %s account eligibility",
    async (condition) => {
      const f = await openFixture();
      if (condition === "disabled") await dbPool.query("UPDATE app_users SET status='disabled' WHERE id=$1", [f.b.id]);
      else await dbPool.query("UPDATE app_users SET moderation_status='banned' WHERE id=$1", [f.b.id]);
      await expect(surgeService.acceptOffer(f.offer.id, f.b)).rejects.toMatchObject({
        code: "SURGE_ACCOUNT_NOT_ELIGIBLE",
      });
    },
  );

  it("B8 adjudication cannot reactivate a disabled participant while resolving the result", async () => {
    const f = await qualified();
    await dbPool.query("UPDATE app_users SET status='disabled' WHERE id=$1", [f.b.id]);
    await resultReviewService.reviewClaim({ claimId: f.claim.id, actor: f.reviewer, decision: "approve_claim" });
    expect((await dbPool.query("SELECT status FROM app_users WHERE id=$1", [f.b.id])).rows[0].status).toBe("disabled");
    await expect(
      createSurgeRewardQuoteService(controlledRuntime().runtime).quoteEntitlement(f.e.id, f.b),
    ).rejects.toMatchObject({ code: "SURGE_QUALIFICATION_NOT_PAYABLE" });
  });
  it('wallet authorization revoked before a reserved first broadcast cannot create a new effect',async()=>{
    const {f,net}=await quoted();net.runtime.checkpoint=async name=>{if(name==='payout.reserved')throw new Error('Controlled stop before broadcast');};
    const pay=createSurgeRewardPayoutService(net.runtime);
    await expect(pay.payEntitlement(f.e.id,undefined,f.b)).rejects.toThrow('Controlled stop before broadcast');
    await walletIdentityService.disconnect(f.b);net.runtime.checkpoint=async()=>{};
    await expect(pay.payEntitlement(f.e.id,undefined,f.b)).rejects.toMatchObject({code:'WALLET_AUTHORIZATION_REQUIRED'});
    expect(net.counts().sendCount).toBe(0);expect(net.counts().signerCount).toBe(1);
  });
  it('serializes wallet disconnect behind first broadcast and preserves an already-paid retry fact',async()=>{
    const {f,net}=await quoted(),entered=deferred(),release=deferred();
    net.runtime.checkpoint=async name=>{if(name==='payout.broadcastIntentCommitted'){entered.resolve();await release.promise;}};
    const pay=createSurgeRewardPayoutService(net.runtime),pending=pay.payEntitlement(f.e.id,undefined,f.b);await entered.promise;
    const disconnect=walletIdentityService.disconnect(f.b);
    try{await blockedConnections("SELECT pg_advisory_xact_lock(hashtextextended('network-wallet-user:%");}finally{release.resolve();}
    await pending;await disconnect;
    expect((await pay.payEntitlement(f.e.id,undefined,f.b)).entitlement.status).toBe('paid');expect(net.counts().sendCount).toBe(1);
  });
});
