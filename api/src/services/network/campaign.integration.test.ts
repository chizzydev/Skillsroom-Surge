import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
vi.mock("../mobilePushNotificationService.js", () => ({
  mobilePushNotificationService: { kick: vi.fn(), processPending: vi.fn() },
}));
vi.mock("../emailNotificationService.js", () => ({
  scheduleNotificationEmails: vi.fn(),
}));
import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import { assertE5dDatabase, openFixture } from "../e5d/fixtures.js";
import { campaignService as service } from "./campaignService.js";
import { minimumIncentive, nativeCoverage } from "./networkPolicy.js";
import { surgeService } from "../surgeService.js";
import { resultReviewService } from "../resultReviewService.js";
import { createSurgeRewardQuoteService } from "../surgeRewardQuoteService.js";
import { controlledRuntime } from "../e5d/runtime.js";
import { DEVNET_GENESIS } from "../surgeEconomicRuntime.js";
import { internalJobQueries } from "../../db/queries/internalJobQueries.js";
import { readyActor } from "../e5d/fixtures.js";
import { projectionService } from "./projectionService.js";
import { marketTreasuryService } from "./marketTreasuryService.js";
import { createSurgeRewardPayoutService } from "../surgeRewardPayoutService.js";
import { networkTrustService } from "./trustService.js";
import { matchRoomService } from "../matchRoomService.js";
import { economicFixture } from "../e5d/fixtures.js";
import { walletIdentityService } from "./walletIdentityService.js";
import request from "supertest";
import { createApp } from "../../app.js";
import { createDevAccessToken } from "../devAuthTokenService.js";
import { readFile } from "node:fs/promises";

async function fixture(
  budget = 2000000,
  maximum: 0 | 500000 | 1000000 | 2000000 = 2000000,
) {
  const f = await openFixture();
  await dbPool.query("UPDATE surge_offers SET status='expired' WHERE id=$1", [
    f.offer.id,
  ]);
  const c = await service.create(
    {
      name: "Isolated network synthetic test",
      gameId: f.game.id,
      platform: "Mobile",
      region: "Nigeria",
      skillLevel: "competitive",
      startsAt: new Date(Date.now() - 60000).toISOString(),
      endsAt: new Date(Date.now() + 3600000).toISOString(),
      budgetMicrousd: budget,
      maximumMicrousd: maximum,
      concurrency: 5,
    },
    f.reviewer,
  );
  await service.transition(c.id, "scheduled", f.reviewer, randomUUID());
  await service.transition(c.id, "active", f.reviewer, randomUUID());
  const s = await service.detect(c.id, f.challenge.id, f.reviewer);
  return { ...f, c, s };
}
async function market() {
  await dbPool.query(
    `INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,source,response_sha256,endpoint) VALUES('solana',100,clock_timestamp(),'coingecko_simple_price','synthetic-test-only','https://synthetic.invalid')`,
  );
  await dbPool.query(
    `INSERT INTO network_treasury_observations(address,chain,genesis_hash,balance_lamports,slot) VALUES('synthetic-non-witness-test','solana:devnet',$1,900000000000000,1)`,
    [DEVNET_GENESIS],
  );
}
async function decline(shortageId: string) {
  await dbPool.query(
    "UPDATE surge_offers SET status='rejected' WHERE network_round_id IN (SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1) AND status='delivered'",
    [shortageId],
  );
}
async function paidRound() {
  const f = await fixture();
  await service.dispatch(f.s.id, randomUUID());
  await decline(f.s.id);
  await market();
  const r = await service.dispatch(f.s.id, randomUUID());
  return { ...f, r };
}
async function claimNetwork(sha?: string, agree = true, free = false) {
  const base = free ? await fixture() : null;
  const f = base
      ? { ...base, r: await service.dispatch(base.s.id, randomUUID()) }
      : await paidRound(),
    o = (
      await dbPool.query(
        "SELECT id FROM surge_offers WHERE network_round_id=$1",
        [f.r.round.id],
      )
    ).rows[0];
  await surgeService.acceptOffer(o.id, f.b);
  await dbPool.query("UPDATE match_rooms SET status='active' WHERE id=$1", [
    f.room.id,
  ]);
  await dbPool.query(
    "UPDATE surge_offers SET accepted_at=clock_timestamp()-INTERVAL '1 minute' WHERE id=$1",
    [o.id],
  );
  const p = (
    await dbPool.query(
      "SELECT id FROM match_participants WHERE match_room_id=$1 AND user_id=$2",
      [f.room.id, f.b.id],
    )
  ).rows[0];
  const uri = `https://synthetic.invalid/${f.id}.png`;
  await dbPool.query(
    "INSERT INTO network_uploaded_proofs(uri,file_name,context_type,context_id,uploaded_by_user_id,sha256,mime_type,byte_size) VALUES($1,$2,'match_room',$3,$4,COALESCE($5,encode(digest($2,'sha256'),'hex')),'image/png',100)",
    [uri, f.id + ".png", f.room.id, f.b.id, sha ?? null],
  );
  const claim = await resultReviewService.submitResultClaim({
    matchRoomId: f.room.id,
    actor: f.b,
    claimedWinnerParticipantId: p.id,
    evidence: [
      { evidenceType: "screenshot", uri, title: "Synthetic network proof" },
    ],
  });
  if (agree)
    await resultReviewService.respondToClaim({
      claimId: claim.id,
      actor: f.a,
      response: "agree",
    });
  const e = (
    await dbPool.query(
      "SELECT * FROM surge_reward_entitlements WHERE match_room_id=$1",
      [f.room.id],
    )
  ).rows[0];
  return { ...f, o, claim, e };
}
describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)(
  "isolated campaign accounting and autonomous dispatch",
  () => {
    beforeAll(assertE5dDatabase);
    afterAll(async () => {
      await dbPool.end();
    });
    it("keeps unpaid manual discovery but rejects unreserved paid escalation atomically", async () => {
      const f = await openFixture();
      await dbPool.query("UPDATE surge_offers SET status='expired' WHERE id=$1", [f.offer.id]);
      await dbPool.query("UPDATE surge_demands SET dispatch_count=0 WHERE id=$1", [f.demand.id]);
      const free = await surgeService.dispatchChallenge(f.challenge.id, f.a);
      expect(free.offers).toHaveLength(1);
      expect(Number(free.offers[0]?.incentive_reference_usd ?? 0)).toBe(0);
      await dbPool.query("UPDATE surge_offers SET status='rejected' WHERE demand_id=$1 AND status='delivered'", [f.demand.id]);
      const before = await dbPool.query("SELECT * FROM surge_offers WHERE demand_id=$1", [f.demand.id]);
      await expect(surgeService.dispatchChallenge(f.challenge.id, f.a)).rejects.toMatchObject({ code: "NETWORK_CAMPAIGN_REQUIRED" });
      expect((await dbPool.query("SELECT * FROM surge_offers WHERE demand_id=$1", [f.demand.id])).rows).toEqual(before.rows);
      expect((await dbPool.query("SELECT dispatch_count FROM surge_demands WHERE id=$1", [f.demand.id])).rows[0].dispatch_count).toBe(1);
    });
    it("blocks manual dispatch for a campaign-owned shortage without publishing anything", async () => {
      const f = await fixture();
      await expect(surgeService.dispatchChallenge(f.challenge.id, f.a)).rejects.toMatchObject({ code: "NETWORK_DISPATCH_OWNED" });
      expect((await dbPool.query("SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1", [f.s.id])).rowCount).toBe(0);
    });
    it("rejects direct unreserved paid publication and liability increases", async () => {
      const f = await openFixture();
      await expect(dbPool.query("INSERT INTO surge_offers(demand_id,recipient_user_id,status,incentive_tier,incentive_reference_usd,expires_at) VALUES($1,$2,'delivered','match_boost',0.5,NOW()+INTERVAL '1 hour')", [f.demand.id, f.a.id])).rejects.toMatchObject({ code: "23514" });
      await expect(dbPool.query("UPDATE surge_offers SET incentive_reference_usd=1 WHERE id=$1", [f.offer.id])).rejects.toMatchObject({ code: "23514" });
    });
    it("starts from a free server-owned round and atomically publishes reservation/offers/outbox/audit", async () => {
      const f = await fixture(),
        r = await service.dispatch(f.s.id, randomUUID());
      expect(r.round.incentive_microusd).toBe("0");
      const offers = (
        await dbPool.query(
          "SELECT * FROM surge_offers WHERE network_round_id=$1",
          [r.round.id],
        )
      ).rows;
      expect(offers).toHaveLength(1);
      expect(
        (
          await dbPool.query(
            "SELECT * FROM network_reservations WHERE round_id=$1",
            [r.round.id],
          )
        ).rows[0].state,
      ).toBe("offered");
      expect(
        (
          await dbPool.query(
            "SELECT * FROM internal_jobs WHERE idempotency_key=$1",
            [`network-offer:${offers[0].id}`],
          )
        ).rowCount,
      ).toBe(1);
      await expect(
        dbPool.query(
          "UPDATE network_dispatch_rounds SET incentive_microusd=2000000 WHERE id=$1",
          [r.round.id],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    });
    it("racing repeated dispatch has exactly one round and reservation", async () => {
      const f = await fixture(),
        key = randomUUID(),
        rs = await Promise.all(
          Array.from({ length: 5 }, () => service.dispatch(f.s.id, key)),
        );
      expect(new Set(rs.map((r) => r.round.id)).size).toBe(1);
      expect(rs.filter((r) => r.reused === false)).toHaveLength(1);
      expect((await service.dispatch(f.s.id, randomUUID())).skipped).toBe(
        "live_round",
      );
    });
    it("releases declined reservations and creates a distinct immutable paid escalation", async () => {
      const f = await paidRound();
      expect(f.r.round.incentive_microusd).toBe("500000");
      const rows = (
        await dbPool.query(
          "SELECT r.round_number,n.* FROM network_dispatch_rounds r JOIN network_reservations n ON n.round_id=r.id WHERE r.shortage_id=$1 ORDER BY r.round_number",
          [f.s.id],
        )
      ).rows;
      expect(rows.map((r) => r.state)).toEqual(["released", "offered"]);
      const l = (
        await dbPool.query(
          "SELECT * FROM network_campaign_liabilities WHERE id=$1",
          [f.c.id],
        )
      ).rows[0];
      expect(l.available_microusd).toBe("1500000");
      expect(l.reserved_offer_microusd).toBe("500000");
    });
    it("preserves offered/accepted obligations across pause and prevents new rounds", async () => {
      const f = await paidRound();
      await service.transition(f.c.id, "paused", f.reviewer, randomUUID());
      const offer = (
        await dbPool.query(
          "SELECT id FROM surge_offers WHERE network_round_id=$1",
          [f.r.round.id],
        )
      ).rows[0];
      await surgeService.acceptOffer(offer.id, f.b);
      expect(
        (
          await dbPool.query(
            "SELECT state FROM network_reservations WHERE round_id=$1",
            [f.r.round.id],
          )
        ).rows[0].state,
      ).toBe("accepted");
      expect((await service.dispatch(f.s.id, randomUUID())).skipped).toBe(
        "campaign_inactive",
      );
    });
    it("converts one reservation through real qualification and exact quote without double counting", async () => {
      const f = await paidRound(),
        o = (
          await dbPool.query(
            "SELECT id FROM surge_offers WHERE network_round_id=$1",
            [f.r.round.id],
          )
        ).rows[0];
      await surgeService.acceptOffer(o.id, f.b);
      await dbPool.query("UPDATE match_rooms SET status='active' WHERE id=$1", [
        f.room.id,
      ]);
      await dbPool.query(
        "UPDATE surge_offers SET accepted_at=clock_timestamp()-INTERVAL '1 minute' WHERE id=$1",
        [o.id],
      );
      const ps = (
        await dbPool.query(
          "SELECT * FROM match_participants WHERE match_room_id=$1 AND user_id=$2",
          [f.room.id, f.b.id],
        )
      ).rows[0];
      const uri = `https://synthetic.invalid/${f.id}.png`;
      await dbPool.query(
        "INSERT INTO network_uploaded_proofs(uri,file_name,context_type,context_id,uploaded_by_user_id,sha256,mime_type,byte_size) VALUES($1,$2,'match_room',$3,$4,encode(digest($2,'sha256'),'hex'),'image/png',100)",
        [uri, f.id + ".png", f.room.id, f.b.id],
      );
      const claim = await resultReviewService.submitResultClaim({
        matchRoomId: f.room.id,
        actor: f.b,
        claimedWinnerParticipantId: ps.id,
        evidence: [
          { evidenceType: "screenshot", uri, title: "Synthetic lab result" },
        ],
      });
      await resultReviewService.respondToClaim({
        claimId: claim.id,
        actor: f.a,
        response: "agree",
      });
      let r = (
        await dbPool.query(
          "SELECT * FROM network_reservations WHERE round_id=$1",
          [f.r.round.id],
        )
      ).rows[0];
      expect(r.state).toBe("qualified");
      await createSurgeRewardQuoteService(
        controlledRuntime().runtime,
      ).quoteEntitlement(r.entitlement_id, f.b);
      r = (
        await dbPool.query(
          "SELECT * FROM network_reservations WHERE round_id=$1",
          [f.r.round.id],
        )
      ).rows[0];
      expect(r.state).toBe("quoted");
      expect(r.locked_lamports).toBe("5000000");
      const l = (
        await dbPool.query(
          "SELECT * FROM network_campaign_liabilities WHERE id=$1",
          [f.c.id],
        )
      ).rows[0];
      expect(l.available_microusd).toBe("1500000");
      expect(l.qualified_unquoted_microusd).toBe("0");
      expect(l.contingent_microusd).toBe("0");
      expect(l.quoted_lamports).toBe("5000000");
    });
    it("does not publish when no candidate exists or availability expired", async () => {
      const f = await fixture();
      await dbPool.query(
        "UPDATE surge_ready_windows SET status='expired' WHERE id=$1",
        [f.rw.id],
      );
      expect((await service.dispatch(f.s.id, randomUUID())).skipped).toBe(
        "no_candidates",
      );
      expect(
        (
          await dbPool.query(
            "SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1",
            [f.s.id],
          )
        ).rowCount,
      ).toBe(0);
    });
    it("does not reserve above the remaining budget or maximum incentive", async () => {
      const f = await fixture(100000, 500000);
      await service.dispatch(f.s.id, randomUUID());
      await decline(f.s.id);
      expect((await service.dispatch(f.s.id, randomUUID())).skipped).toBe(
        "budget_insufficient",
      );
      const g = await fixture(100000, 0);
      await service.dispatch(g.s.id, randomUUID());
      await decline(g.s.id);
      expect((await service.dispatch(g.s.id, randomUUID())).skipped).toBe(
        "maximum_reached",
      );
    });
    it("enforces organizer authority and lifecycle transitions", async () => {
      const f = await fixture();
      await expect(
        service.transition(f.c.id, "paused", f.b, randomUUID()),
      ).rejects.toMatchObject({ code: "NETWORK_CAMPAIGN_FORBIDDEN" });
      await expect(
        service.transition(f.c.id, "draft", f.reviewer, randomUUID()),
      ).rejects.toMatchObject({ code: "NETWORK_CAMPAIGN_TRANSITION" });
    });
    it("uses conservative confidence bounds and can skip to the minimum evidenced safe incentive", () => {
      expect(
        minimumIncentive({ round: 1, maximum: 2000000, evidence: [] }).amount,
      ).toBe(0);
      const evidence = [
        {
          incentive: 0,
          exposures: 100,
          accepted: 20,
          completed: 20,
          disputed: 0,
          qualified: 20,
        },
        {
          incentive: 500000,
          exposures: 100,
          accepted: 90,
          completed: 90,
          disputed: 0,
          qualified: 90,
        },
        {
          incentive: 1000000,
          exposures: 100,
          accepted: 95,
          completed: 95,
          disputed: 0,
          qualified: 95,
        },
      ];
      expect(
        minimumIncentive({ round: 1, maximum: 2000000, evidence }),
      ).toMatchObject({ amount: 500000, reason: "cohort_confidence_bounds" });
      expect(nativeCoverage("100.0000000000", 500000n)).toBe(6000000n);
    });
    it("serializes two shortages competing for the final $0.50", async () => {
      const f = await fixture(500000, 500000),
        g = await openFixture();
      await dbPool.query(
        "UPDATE surge_offers SET status='expired' WHERE id=$1",
        [g.offer.id],
      );
      await dbPool.query(
        "UPDATE match_rooms SET game_id=$2,ruleset_id=$3 WHERE id=$1",
        [g.room.id, f.game.id, f.ruleset.id],
      );
      await dbPool.query("UPDATE surge_demands SET game_id=$2 WHERE id=$1", [
        g.demand.id,
        f.game.id,
      ]);
      await dbPool.query(
        "UPDATE surge_ready_windows SET game_id=$2 WHERE id=$1",
        [g.rw.id, f.game.id],
      );
      await readyActor(g.b, f.game.id);
      const s = await service.detect(f.c.id, g.challenge.id, f.reviewer);
      await service.dispatch(f.s.id, randomUUID());
      await service.dispatch(s.id, randomUUID());
      await decline(f.s.id);
      await decline(s.id);
      await market();
      const results = await Promise.all([
        service.dispatch(f.s.id, randomUUID()),
        service.dispatch(s.id, randomUUID()),
      ]);
      expect(results.filter((r) => r.round)).toHaveLength(1);
      expect(
        results.filter((r) => r.skipped === "budget_insufficient"),
      ).toHaveLength(1);
      const l = (
        await dbPool.query(
          "SELECT * FROM network_campaign_liabilities WHERE id=$1",
          [f.c.id],
        )
      ).rows[0];
      expect(l.available_microusd).toBe("0");
      expect(l.reserved_offer_microusd).toBe("500000");
    });
    it("rolls back reservation, round, notifications and outbox when publication fails, then recovers the same request", async () => {
      const f = await fixture(),
        key = randomUUID();
      const spy = vi
        .spyOn(internalJobQueries, "enqueue")
        .mockRejectedValueOnce(new Error("Controlled outbox failure"));
      try {
        await expect(service.dispatch(f.s.id, key)).rejects.toThrow(
          "Controlled outbox failure",
        );
      } finally {
        spy.mockRestore();
      }
      expect(
        (
          await dbPool.query(
            "SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1",
            [f.s.id],
          )
        ).rowCount,
      ).toBe(0);
      expect(
        (
          await dbPool.query(
            "SELECT id FROM user_notifications WHERE match_room_id=$1",
            [f.room.id],
          )
        ).rowCount,
      ).toBe(0);
      expect((await service.dispatch(f.s.id, key)).reused).toBe(false);
    });
    it("fences stale job completion and failure after a lease has been reclaimed", async () => {
      const kind = `network-test-${randomUUID()}`,
        job = await internalJobQueries.enqueue({ kind, idempotencyKey: kind });
      const [first] = await internalJobQueries.claimDue({
        limit: 1,
        workerId: "old",
        kinds: [kind],
      });
      await dbPool.query(
        "UPDATE internal_jobs SET locked_at=clock_timestamp()-INTERVAL '10 minutes' WHERE id=$1",
        [job.id],
      );
      await internalJobQueries.releaseStaleRunning(60);
      const [second] = await internalJobQueries.claimDue({
        limit: 1,
        workerId: "new",
        kinds: [kind],
      });
      await internalJobQueries.markCompleted(job.id, {
        workerId: "old",
        attempt: first!.attempts,
      });
      await internalJobQueries.markFailed({
        jobId: job.id,
        workerId: "old",
        attempt: first!.attempts,
        error: "late",
        retryDelaySeconds: 0,
      });
      expect(
        (
          await dbPool.query(
            "SELECT status,locked_by FROM internal_jobs WHERE id=$1",
            [job.id],
          )
        ).rows[0],
      ).toMatchObject({ status: "running", locked_by: "new" });
      await internalJobQueries.markCompleted(job.id, {
        workerId: "new",
        attempt: second!.attempts,
      });
      expect(
        (
          await dbPool.query("SELECT status FROM internal_jobs WHERE id=$1", [
            job.id,
          ])
        ).rows[0].status,
      ).toBe("completed");
    });
    it("projects only fresh open Radar targets and authorizes outcome receipt access", async () => {
      const f = await fixture();
      await service.dispatch(f.s.id, randomUUID());
      expect(
        (await projectionService.radar()).cohorts.some(
          (g) => g.game_id === f.game.id && g.demand_count > 0,
        ),
      ).toBe(true);
      const receipt = await projectionService.receipt(f.s.id, f.a);
      expect(receipt.rounds).toHaveLength(1);
      expect(receipt.acceptance).toBeNull();
      await expect(
        projectionService.receipt(f.s.id, f.b),
      ).rejects.toMatchObject({ code: "NETWORK_OPERATOR_REQUIRED" });
      await dbPool.query(
        "UPDATE match_challenges SET expires_at=clock_timestamp()-INTERVAL '1 minute' WHERE id=$1",
        [f.challenge.id],
      );
      expect(
        (await projectionService.radar()).cohorts.some(
          (g) => g.game_id === f.game.id && g.demand_count > 0,
        ),
      ).toBe(false);
      const operator = await projectionService.operator(f.reviewer);
      expect(operator.metrics.fill_rate.denominator).toBe(
        operator.metrics.shortages_detected,
      );
    });
    it("rejects stale/future market data, stale balances and insufficient coverage without changing locked amounts", async () => {
      await market();
      const db = await dbPool.connect();
      try {
        for (const mode of [
          "stale_market",
          "future_market",
          "stale_balance",
          "insufficient",
          "volatile",
        ] as const) {
          await db.query("BEGIN");
          if (mode === "stale_market")
            await db.query(
              "INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,source,response_sha256,endpoint) VALUES('solana',100,clock_timestamp()-INTERVAL '10 minutes','coingecko_simple_price','synthetic','synthetic')",
            );
          if (mode === "future_market")
            await db.query(
              "INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,observed_at,source,response_sha256,endpoint) VALUES('solana',100,clock_timestamp()+INTERVAL '1 minute',clock_timestamp()+INTERVAL '2 minutes','coingecko_simple_price','synthetic','synthetic')",
            );
          if (mode === "stale_balance")
            await db.query(
              "INSERT INTO network_treasury_observations(address,chain,genesis_hash,balance_lamports,slot,observed_at) VALUES('synthetic','solana:devnet',$1,100000000,1,clock_timestamp()+INTERVAL '1 minute')",
              [DEVNET_GENESIS],
            );
          if (mode === "insufficient")
            await db.query(
              "INSERT INTO network_treasury_observations(address,chain,genesis_hash,balance_lamports,slot) VALUES('synthetic','solana:devnet',$1,0,1)",
              [DEVNET_GENESIS],
            );
          if (mode === "volatile")
            await db.query(
              "INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,source,response_sha256,endpoint) VALUES('solana',150,clock_timestamp(),'coingecko_simple_price','synthetic','synthetic')",
            );
          if (mode === "volatile")
            expect((await marketTreasuryService.coverage(db)).volatile).toBe(
              true,
            );
          if (mode === "insufficient" || mode === "volatile")
            expect(
              (await marketTreasuryService.coverage(db, 500000n, 900880n))
                .covered,
            ).toBe(false);
          else
            await expect(
              marketTreasuryService.coverage(db),
            ).rejects.toMatchObject({
              code: mode.includes("market")
                ? "NETWORK_MARKET_STALE"
                : "NETWORK_TREASURY_STALE",
            });
          await db.query("ROLLBACK");
        }
      } finally {
        await db.query("ROLLBACK");
        db.release();
      }
    });
    it("holds reused image bytes, blocks economic qualification, and permits explicit reviewed adjudication", async () => {
      const sha = "a".repeat(64);
      await claimNetwork(sha);
      const f = await claimNetwork(sha);
      expect(f.e).toBeUndefined();
      const finding = (
        await dbPool.query(
          "SELECT * FROM network_trust_findings WHERE match_room_id=$1 AND code='proof_reuse'",
          [f.room.id],
        )
      ).rows[0];
      expect(finding).toBeDefined();
      expect(
        (
          await dbPool.query(
            "SELECT status FROM surge_participation_qualifications WHERE match_room_id=$1",
            [f.room.id],
          )
        ).rows[0].status,
      ).toBe("blocked");
      await networkTrustService.review(
        finding.id,
        "allow",
        "Reviewed synthetic lab image reuse explicitly.",
        randomUUID(),
        f.reviewer,
      );
      await resultReviewService.reviewClaim({
        claimId: f.claim.id,
        actor: f.reviewer,
        decision: "approve_claim",
        note: "Explicit synthetic lab evidence adjudication",
      });
      expect(
        (
          await dbPool.query(
            "SELECT * FROM surge_reward_entitlements WHERE match_room_id=$1",
            [f.room.id],
          )
        ).rowCount,
      ).toBe(1);
    });
    it("moves quoted -> pending -> paid exactly once and preserves native units across later market observations", async () => {
      const f = await claimNetwork(),
        net = controlledRuntime();
      await net.bind(f.b);
      await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(
        f.e.id,
        f.b,
      );
      const pay = createSurgeRewardPayoutService(net.runtime),
        rs = await Promise.all(
          Array.from({ length: 4 }, () =>
            pay.payEntitlement(f.e.id, undefined, f.b),
          ),
        );
      expect(
        new Set(rs.map((r) => r.entitlement.transaction_signature)).size,
      ).toBe(1);
      expect(net.counts().sendCount).toBe(1);
      const l = (
        await dbPool.query(
          "SELECT * FROM network_campaign_liabilities WHERE id=$1",
          [f.c.id],
        )
      ).rows[0];
      expect(l.paid_microusd).toBe("500000");
      expect(l.paid_lamports).toBe("5000000");
      expect(l.quoted_lamports).toBe("0");
      expect(l.pending_lamports).toBe("0");
      expect(l.fee_bootstrap_reserve_lamports).toBe("0");
      await dbPool.query(
        "INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,source,response_sha256,endpoint) VALUES('solana',101,clock_timestamp(),'coingecko_simple_price','synthetic','synthetic')",
      );
      const receipt = await projectionService.receipt(f.s.id, f.b);
      expect(receipt.entitlements[0].reward_lamports).toBe("5000000");
      expect(receipt.entitlements[0].fee_lamports).toBeNull();
      const signature = rs[0]!.entitlement.transaction_signature;
      for (const [observedSignature, commitment, fee] of [
        [signature, "confirmed", 6000],
        [signature, "finalized", 5000],
        ["unrelated-synthetic-signature", "finalized", 9999],
      ] as const) {
        await dbPool.query(
          `INSERT INTO network_chain_receipts(entitlement_id,transaction_signature,chain,slot,commitment,reward_lamports,bootstrap_lamports,fee_lamports,payer,recipient)
           VALUES($1,$2,'solana:devnet',1,$3,5000000,0,$4,'synthetic-payer','synthetic-recipient')`,
          [f.e.id, observedSignature, commitment, fee],
        );
      }
      const observed = await projectionService.receipt(f.s.id, f.b);
      expect(observed.entitlements[0].fee_lamports).toBe("5000");
      expect(observed.entitlements[0].transaction_signature).toBe(signature);
      expect(JSON.stringify(receipt)).not.toContain(
        "payout_raw_transaction_base64",
      );
      await market();
    });
    it("releases terminal revoked unbroadcast liability while retaining its historical locked quote", async () => {
      const f = await claimNetwork();
      await createSurgeRewardQuoteService(
        controlledRuntime().runtime,
      ).quoteEntitlement(f.e.id, f.b);
      await resultReviewService.reviewClaim({
        claimId: f.claim.id,
        actor: f.reviewer,
        decision: "void_match",
        note: "Synthetic terminal revocation",
      });
      const r = (
        await dbPool.query(
          "SELECT * FROM network_reservations WHERE entitlement_id=$1",
          [f.e.id],
        )
      ).rows[0];
      expect(r.state).toBe("released");
      expect(r.locked_lamports).toBe("5000000");
      expect(
        (
          await dbPool.query(
            "SELECT * FROM network_campaign_liabilities WHERE id=$1",
            [f.c.id],
          )
        ).rows[0].available_microusd,
      ).toBe("2000000");
    });
    it("completes a free rescue without an entitlement or stranded contingent liability", async () => {
      const f = await claimNetwork(undefined, true, true);
      expect(f.e).toBeUndefined();
      expect(
        (
          await dbPool.query(
            "SELECT state FROM network_reservations WHERE round_id=$1",
            [f.r.round.id],
          )
        ).rows[0].state,
      ).toBe("completed_free");
      const l = (
        await dbPool.query(
          "SELECT * FROM network_campaign_liabilities WHERE id=$1",
          [f.c.id],
        )
      ).rows[0];
      expect(l.concurrent_obligations).toBe(0);
      expect(l.available_microusd).toBe("2000000");
      expect(l.paid_microusd).toBe("0");
    });
    it("rejects ordinary challenge/code joins that would bypass campaign reservation or event eligibility", async () => {
      const f = await fixture();
      await service.dispatch(f.s.id, randomUUID());
      await expect(
        matchRoomService.acceptChallenge(f.challenge.id, f.b),
      ).rejects.toMatchObject({ code: "NETWORK_OFFER_REQUIRED" });
      await expect(
        matchRoomService.joinRoomByCode(f.room.room_code, f.b),
      ).rejects.toMatchObject({ code: "NETWORK_OFFER_REQUIRED" });
      expect(
        (
          await dbPool.query(
            "SELECT status FROM match_challenges WHERE id=$1",
            [f.challenge.id],
          )
        ).rows[0].status,
      ).toBe("open");
    });
    it("does not form a rescue when its creator became assigned elsewhere", async () => {
      const f = await fixture();
      await service.dispatch(f.s.id, randomUUID());
      await dbPool.query(
        "INSERT INTO match_rooms(room_code,game_id,ruleset_id,created_by_user_id,entry_amount_minor,status) VALUES($1,$2,$3,$4,0,'active')",
        ["BUSY" + f.id.slice(0, 8), f.game.id, f.ruleset.id, f.a.id],
      );
      const busy = (
        await dbPool.query("SELECT id FROM match_rooms WHERE room_code=$1", [
          "BUSY" + f.id.slice(0, 8),
        ])
      ).rows[0];
      await dbPool.query(
        "INSERT INTO match_participants(match_room_id,user_id,slot) VALUES($1,$2,'player_a')",
        [busy.id, f.a.id],
      );
      const o = (
        await dbPool.query(
          "SELECT id FROM surge_offers WHERE network_round_id IN (SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1)",
          [f.s.id],
        )
      ).rows[0];
      await expect(surgeService.acceptOffer(o.id, f.b)).rejects.toMatchObject({
        code: "MATCH_CANDIDATE_ALREADY_ASSIGNED",
      });
    });
    it("ingests/cache-reads safely when every pool connection is already owned by an economic operation", async () => {
      await market();
      const clients = await Promise.all(
        Array.from({ length: 10 }, () => dbPool.connect()),
      );
      try {
        const observations = await Promise.all(
          clients.map((db) => marketTreasuryService.ingest(db)),
        );
        expect(new Set(observations.map((o) => o.id)).size).toBe(1);
      } finally {
        for (const db of clients) db.release();
      }
    }, 15000);
    it("qualifies a network reward through real image-upload/result HTTP requests with optional score/link blank", async () => {
      const f = await paidRound(),
        o = (
          await dbPool.query(
            "SELECT id FROM surge_offers WHERE network_round_id=$1",
            [f.r.round.id],
          )
        ).rows[0];
      await surgeService.acceptOffer(o.id, f.b);
      await dbPool.query("UPDATE match_rooms SET status='active' WHERE id=$1", [
        f.room.id,
      ]);
      await dbPool.query(
        "UPDATE surge_offers SET accepted_at=clock_timestamp()-INTERVAL '1 minute' WHERE id=$1",
        [o.id],
      );
      const participant = (
        await dbPool.query(
          "SELECT id FROM match_participants WHERE match_room_id=$1 AND user_id=$2",
          [f.room.id, f.b.id],
        )
      ).rows[0];
      const app = createApp(),
        token = `Bearer ${createDevAccessToken(f.b)}`;
      const bytes = Buffer.concat([
        await readFile("../mobile/assets/images/favicon.png"),
        Buffer.from(f.id),
      ]);
      const start = await request(app)
        .post("/evidence/uploads")
        .set("Authorization", token)
        .send({
          context_type: "match_room",
          context_id: f.room.id,
          mime_type: "image/png",
          byte_size: bytes.length,
        });
      expect(start.status).toBe(201);
      const upload = (
        start.body.data as { upload: { id: string; upload_url: string } }
      ).upload;
      expect(
        (
          await request(app)
            .put(upload.upload_url)
            .set("Authorization", token)
            .set("Content-Type", "application/octet-stream")
            .send(bytes)
        ).status,
      ).toBe(200);
      const complete = await request(app)
        .post(`/evidence/uploads/${upload.id}/complete`)
        .set("Authorization", token)
        .send({});
      expect(complete.status).toBe(200);
      const image = (
        complete.body.data as { evidence: { url: string; sha256: string } }
      ).evidence;
      const submitted = await request(app)
        .post(`/match-rooms/${f.room.id}/result-claims`)
        .set("Authorization", token)
        .send({
          claimed_winner_participant_id: participant.id,
          evidence: [
            {
              evidence_type: "screenshot",
              uri: image.url,
              title: "Isolated network image lab",
            },
          ],
        });
      expect(submitted.status).toBe(201);
      const claim = (
        await dbPool.query(
          "SELECT id FROM match_result_claims WHERE match_room_id=$1",
          [f.room.id],
        )
      ).rows[0];
      await resultReviewService.respondToClaim({
        claimId: claim.id,
        actor: f.a,
        response: "agree",
      });
      expect(
        (
          await dbPool.query(
            "SELECT id FROM surge_reward_entitlements WHERE match_room_id=$1",
            [f.room.id],
          )
        ).rowCount,
      ).toBe(1);
      expect(
        (
          await dbPool.query(
            "SELECT sha256 FROM network_uploaded_proofs WHERE uri=$1",
            [image.url],
          )
        ).rows[0].sha256,
      ).toBe(image.sha256);
    });
    it("recovers command responses after later state transitions and rejects key reuse for another intent", async () => {
      const f = await fixture(),
        key = randomUUID();
      await service.transition(f.c.id, "paused", f.reviewer, key);
      await service.transition(f.c.id, "active", f.reviewer, randomUUID());
      expect(
        await service.transition(f.c.id, "paused", f.reviewer, key),
      ).toMatchObject({
        status: "paused",
        command_recovered: true,
        current_status: "active",
      });
      await expect(
        service.transition(f.c.id, "cancelled", f.reviewer, key),
      ).rejects.toMatchObject({ code: "NETWORK_IDEMPOTENCY_CONFLICT" });
    });
    it("returns a fully released ordinary shortage to organic unpaid formation after its incentive cap is reached", async () => {
      const f = await fixture(500000, 0);
      await service.dispatch(f.s.id, randomUUID());
      await decline(f.s.id);
      expect((await service.dispatch(f.s.id, randomUUID())).skipped).toBe(
        "maximum_reached",
      );
      await matchRoomService.acceptChallenge(f.challenge.id, f.b);
      const receipt = await projectionService.receipt(f.s.id, f.b);
      expect(receipt.acceptance).toMatchObject({
        source: "organic_unpaid",
        recipient_user_id: f.b.id,
      });
      expect(receipt.entitlements).toHaveLength(0);
    });
    it("blocks a post-qualification wallet-cycling signal before signing and permits an explicit explained review", async () => {
      const f = await claimNetwork();
      let net = controlledRuntime();
      for (let i = 0; i < 4; i++) {
        net = controlledRuntime();
        await net.bind(f.b);
      }
      await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(
        f.e.id,
        f.b,
      );
      const pay = createSurgeRewardPayoutService(net.runtime);
      await expect(
        pay.payEntitlement(f.e.id, undefined, f.b),
      ).rejects.toMatchObject({ code: "SURGE_QUALIFICATION_NOT_PAYABLE" });
      const finding = (
        await dbPool.query(
          "SELECT * FROM network_trust_findings WHERE match_room_id=$1 AND code='wallet_cycling'",
          [f.room.id],
        )
      ).rows[0];
      expect(finding.evidence.threshold).toBe(3);
      expect(net.counts().signerCount).toBe(0);
      await networkTrustService.review(
        finding.id,
        "allow",
        "Reviewed intentional synthetic wallet-rotation test.",
        randomUUID(),
        f.reviewer,
      );
      expect(
        (await pay.payEntitlement(f.e.id, undefined, f.b)).entitlement.status,
      ).toBe("paid");
      expect(net.counts().sendCount).toBe(1);
    });
    it("detects one signing wallet cycling across four owned accounts without creating a payout effect", async () => {
      const f = await claimNetwork(),
        net = controlledRuntime();
      for (let i = 0; i < 3; i++) {
        const prior = await economicFixture(),
          grant = await net.bind(prior.b);
        await walletIdentityService.revoke(grant.identity_id, prior.b);
      }
      await net.bind(f.b);
      await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(
        f.e.id,
        f.b,
      );
      await expect(
        createSurgeRewardPayoutService(net.runtime).payEntitlement(
          f.e.id,
          undefined,
          f.b,
        ),
      ).rejects.toMatchObject({ code: "SURGE_QUALIFICATION_NOT_PAYABLE" });
      expect(
        (
          await dbPool.query(
            "SELECT code FROM network_trust_findings WHERE match_room_id=$1 AND code='rapid_account_cycling'",
            [f.room.id],
          )
        ).rowCount,
      ).toBe(1);
      expect(net.counts().sendCount).toBe(0);
    });
    it("detects repeated qualified pairs at the financial boundary rather than silently banning either account", async () => {
      const f = await claimNetwork(),
        net = controlledRuntime();
      await net.bind(f.b);
      for (let i = 0; i < 3; i++) {
        const prior = await economicFixture();
        await dbPool.query(
          "UPDATE match_participants SET user_id=CASE slot WHEN 'player_a' THEN $2 ELSE $3 END WHERE match_room_id=$1",
          [prior.room.id, f.a.id, f.b.id],
        );
        await dbPool.query(
          "UPDATE surge_offers SET recipient_user_id=$2 WHERE id=$1",
          [prior.offer.id, f.b.id],
        );
        const winner = (
          await dbPool.query(
            "SELECT id FROM match_participants WHERE match_room_id=$1 AND user_id=$2",
            [prior.room.id, f.b.id],
          )
        ).rows[0];
        const claim = await resultReviewService.submitResultClaim({
          matchRoomId: prior.room.id,
          actor: f.b,
          claimedWinnerParticipantId: winner.id,
          evidence: [
            {
              evidenceType: "screenshot",
              uri: `https://synthetic.invalid/pair-${prior.id}.png`,
              title: "Synthetic historical pair fixture",
            },
          ],
        });
        await resultReviewService.respondToClaim({
          claimId: claim.id,
          actor: f.a,
          response: "agree",
        });
      }
      await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(
        f.e.id,
        f.b,
      );
      await expect(
        createSurgeRewardPayoutService(net.runtime).payEntitlement(
          f.e.id,
          undefined,
          f.b,
        ),
      ).rejects.toMatchObject({ code: "SURGE_QUALIFICATION_NOT_PAYABLE" });
      expect(
        (
          await dbPool.query(
            "SELECT code FROM network_trust_findings WHERE match_room_id=$1 AND code='repeated_pair'",
            [f.room.id],
          )
        ).rowCount,
      ).toBe(1);
      expect(
        (
          await dbPool.query("SELECT status FROM app_users WHERE id=$1", [
            f.b.id,
          ])
        ).rows[0].status,
      ).toBe("active");
      expect(net.counts().sendCount).toBe(0);
    });
    it("records impossible timing and rejects a fabricated image URL without a waivable qualification bypass", async () => {
      const f = await paidRound(),
        offer = (
          await dbPool.query(
            "SELECT id FROM surge_offers WHERE network_round_id=$1",
            [f.r.round.id],
          )
        ).rows[0];
      await surgeService.acceptOffer(offer.id, f.b);
      await dbPool.query("UPDATE match_rooms SET status='active' WHERE id=$1", [
        f.room.id,
      ]);
      const winner = (
        await dbPool.query(
          "SELECT id FROM match_participants WHERE match_room_id=$1 AND user_id=$2",
          [f.room.id, f.b.id],
        )
      ).rows[0];
      const claim = await resultReviewService.submitResultClaim({
        matchRoomId: f.room.id,
        actor: f.b,
        claimedWinnerParticipantId: winner.id,
        evidence: [
          {
            evidenceType: "screenshot",
            uri: `https://synthetic.invalid/not-owned-${f.id}.png`,
            title: "Fabricated URL negative test",
          },
        ],
      });
      await resultReviewService.respondToClaim({
        claimId: claim.id,
        actor: f.a,
        response: "agree",
      });
      const findings = (
        await dbPool.query(
          "SELECT * FROM network_trust_findings WHERE match_room_id=$1",
          [f.room.id],
        )
      ).rows;
      expect(findings.map((x) => x.code)).toEqual(
        expect.arrayContaining(["unverified_upload", "impossible_timing"]),
      );
      await expect(
        networkTrustService.review(
          findings.find((x) => x.code === "unverified_upload").id,
          "allow",
          "Attempted invalid proof waiver in isolated negative test.",
          randomUUID(),
          f.reviewer,
        ),
      ).rejects.toMatchObject({ code: "NETWORK_IMAGE_NOT_WAIVABLE" });
      expect(
        (
          await dbPool.query(
            "SELECT id FROM surge_reward_entitlements WHERE match_room_id=$1",
            [f.room.id],
          )
        ).rowCount,
      ).toBe(0);
    });
  },
);
