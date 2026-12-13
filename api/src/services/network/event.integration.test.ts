import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
vi.mock("../mobilePushNotificationService.js", () => ({
  mobilePushNotificationService: { kick: vi.fn(), processPending: vi.fn() },
}));
vi.mock("../emailNotificationService.js", () => ({
  scheduleNotificationEmails: vi.fn(),
}));
import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import {
  assertE5dDatabase,
  economicFixture,
  readyActor,
} from "../e5d/fixtures.js";
import { campaignService } from "./campaignService.js";
import { eventRescueService as service } from "./eventRescueService.js";
import { surgeService } from "../surgeService.js";
import { matchRoomService } from "../matchRoomService.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { networkCoordinator } from "./networkCoordinator.js";
import { authQueries } from "../../db/queries/authQueries.js";
import { resultReviewService } from "../resultReviewService.js";
import { controlledRuntime } from "../e5d/runtime.js";
import { createSurgeRewardQuoteService } from "../surgeRewardQuoteService.js";
import { createSurgeRewardPayoutService } from "../surgeRewardPayoutService.js";
import { DEVNET_GENESIS } from "../surgeSolanaNetwork.js";
import { projectionService } from "./projectionService.js";
import { tournamentService } from "../tournamentService.js";
async function fixture() {
  const f = await economicFixture();
  await dbPool.query("UPDATE surge_offers SET status='expired' WHERE id=$1", [
    f.offer.id,
  ]);
  await dbPool.query("UPDATE match_rooms SET status='funded' WHERE id=$1", [
    f.room.id,
  ]);
  const t = (
    await dbPool.query(
      `INSERT INTO tournaments(slug,title,game_id,ruleset_id,created_by_user_id,format,max_entries,status,settings) VALUES($1,'Synthetic substitute event',$2,$3,$4,'single_elimination',2,'in_progress','{"allow_substitutes":true}') RETURNING *`,
      [f.id, f.game.id, f.ruleset.id, f.reviewer.id],
    )
  ).rows[0];
  const stage = (
    await dbPool.query(
      "INSERT INTO tournament_stages(tournament_id,stage_order,stage_type,name) VALUES($1,1,'bracket','Final') RETURNING *",
      [t.id],
    )
  ).rows[0];
  const round = (
    await dbPool.query(
      "INSERT INTO tournament_rounds(tournament_id,stage_id,round_number,name) VALUES($1,$2,1,'Final') RETURNING *",
      [t.id, stage.id],
    )
  ).rows[0];
  const match = (
    await dbPool.query(
      "INSERT INTO tournament_matches(tournament_id,stage_id,round_id,match_room_id,status,match_number,scheduled_at) VALUES($1,$2,$3,$4,'room_open',1,clock_timestamp()-INTERVAL '1 minute') RETURNING *",
      [t.id, stage.id, round.id, f.room.id],
    )
  ).rows[0];
  for (const [user, index] of [
    [f.a, 1],
    [f.b, 2],
  ] as const) {
    const e = (
      await dbPool.query(
        "INSERT INTO tournament_entries(tournament_id,captain_user_id,display_name,status) VALUES($1,$2,$2,'active') RETURNING *",
        [t.id, user.id],
      )
    ).rows[0];
    await dbPool.query(
      "INSERT INTO tournament_entry_members(entry_id,tournament_id,user_id,member_role) VALUES($1,$2,$3,'captain')",
      [e.id, t.id, user.id],
    );
    await dbPool.query(
      "INSERT INTO tournament_match_sides(tournament_match_id,tournament_id,entry_id,side_index) VALUES($1,$2,$3,$4)",
      [match.id, t.id, e.id, index],
    );
  }
  await dbPool.query("UPDATE match_rooms SET metadata=$2 WHERE id=$1", [
    f.room.id,
    JSON.stringify({ tournament_id: t.id, tournament_match_id: match.id }),
  ]);
  const c = await campaignService.create(
    {
      name: "Synthetic event campaign",
      gameId: f.game.id,
      platform: "Mobile",
      region: "Nigeria",
      skillLevel: "competitive",
      startsAt: new Date(Date.now() - 60000).toISOString(),
      endsAt: new Date(Date.now() + 3600000).toISOString(),
      budgetMicrousd: 2000000,
      maximumMicrousd: 2000000,
      concurrency: 5,
    },
    f.reviewer,
  );
  await campaignService.transition(c.id, "scheduled", f.reviewer, randomUUID());
  await campaignService.transition(c.id, "active", f.reviewer, randomUUID());
  const substitute: AuthenticatedUser = {
    id: `sub-${randomUUID()}`,
    role: "player",
    status: "active",
  };
  await dbPool.query("INSERT INTO app_users(id,status) VALUES($1,'active')", [
    substitute.id,
  ]);
  substitute.sessionId = (
    await authQueries.createSession({
      userId: substitute.id,
      refreshTokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + 86400000),
    })
  ).id;
  await readyActor(substitute, f.game.id);
  await dbPool.query(
    "INSERT INTO surge_ready_windows(user_id,game_id,platform,region,skill_level,expires_at) VALUES($1,$2,'Mobile','Nigeria','competitive',clock_timestamp()+INTERVAL '1 hour')",
    [substitute.id, f.game.id],
  );
  return { ...f, t, match, c, substitute };
}
describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)(
  "isolated event substitute rescue",
  () => {
    beforeAll(assertE5dDatabase);
    it.each([true, false])("builds rescue-compatible events through normal registration and room linkage (opt-in=%s)", async (optIn) => {
      const f = await fixture();
      await dbPool.query("UPDATE match_rooms SET status='cancelled' WHERE id=$1", [f.room.id]);
      await readyActor(f.a, f.game.id);
      await readyActor(f.b, f.game.id);
      const startsAt = new Date(Date.now() - 60000);
      const t = await tournamentService.create({
        actor:f.reviewer,title:"Synthetic normal-path event rescue",gameSlug:f.game.slug,rulesetSlug:f.ruleset.slug,
        format:"round_robin",entryType:"solo",feeMode:"free",scoringMode:"match_win_loss",prizeDistributionMode:"winner_take_all",
        currency:"NGN",entryFeeAmountMinor:0,sponsoredPrizePoolMinor:0,guaranteedPrizePoolMinor:0,commissionBps:0,
        minEntries:2,maxEntries:2,teamSizeMin:1,teamSizeMax:1,startsAt,settings:{allow_substitutes:optIn},
      });
      await tournamentService.transition({tournamentId:t.id,toStatus:"registration_open",actor:f.reviewer,reason:"Synthetic normal registration"});
      const entries=[];
      for (const actor of [f.a,f.b]) {
        entries.push((await tournamentService.register({tournamentId:t.id,actor})).entry.id);
        await tournamentService.checkIn({tournamentId:t.id,actor});
      }
      await tournamentService.transition({tournamentId:t.id,toStatus:"registration_locked",actor:f.reviewer,reason:"Synthetic entrants checked in"});
      await tournamentService.seed({tournamentId:t.id,actor:f.reviewer,mode:"manual",entryIds:entries,reason:"Normal seed path"});
      await tournamentService.generateStructure({tournamentId:t.id,actor:f.reviewer,force:false,reason:"Normal structure path"});
      const linked=await tournamentService.linkMatchRooms({tournamentId:t.id,actor:f.reviewer,reason:"Normal room linkage"});
      expect(linked.linked).toBe(1);
      const roomId=linked.rooms[0]!.match_room_id;
      const match=(await dbPool.query("SELECT * FROM tournament_matches WHERE match_room_id=$1",[roomId])).rows[0];
      const room=(await dbPool.query("SELECT * FROM match_rooms WHERE id=$1",[roomId])).rows[0];
      expect(new Date(match.scheduled_at).getTime()).toBe(startsAt.getTime());
      expect(room.status).toBe(optIn?"funded":"active");
      expect(match.status).toBe(optIn?"room_open":"active");
      if (optIn) {
        await matchRoomService.checkInTournamentMatch(roomId,f.a);
        await expect(matchRoomService.startPlay(roomId,f.a)).rejects.toMatchObject({code:"TOURNAMENT_MATCH_CHECK_IN_REQUIRED"});
        const vacancy=await service.open(match.id,f.c.id,f.reviewer,2);
        expect(vacancy.original_room_id).toBe(roomId);
        expect(vacancy.original_user_id).toBe(f.b.id);
        expect(vacancy.status).toBe("open");
      } else await expect(service.open(match.id,f.c.id,f.reviewer,2)).rejects.toMatchObject({code:"NETWORK_EVENT_INELIGIBLE"});
    });
    afterAll(async () => {
      await dbPool.end();
    });
    it("revalidates event vacancy state before Radar drill-down even while the campaign and replacement room remain open",async()=>{
      const f=await fixture();await matchRoomService.checkInTournamentMatch(f.room.id,f.a);
      const v=await service.open(f.match.id,f.c.id,f.reviewer);
      expect((await projectionService.shortage(v.shortage_id,f.substitute)).event.version).toBe(v.version);
      await dbPool.query("UPDATE network_event_vacancies SET status='expired',version=version+1 WHERE id=$1",[v.id]);
      await expect(projectionService.shortage(v.shortage_id,f.substitute)).rejects.toMatchObject({code:'NETWORK_SHORTAGE_NOT_AVAILABLE'});
      expect((await projectionService.radar()).cohorts.some(c=>c.target.endsWith(v.shortage_id))).toBe(false);
    });
    it("preserves the original room, fills the same bracket entry, and uses real tournament check-in/readiness", async () => {
      const f = await fixture();
      await matchRoomService.checkInTournamentMatch(f.room.id, f.a);
      const v = await service.open(f.match.id, f.c.id, f.reviewer);
      expect((await service.open(f.match.id, f.c.id, f.reviewer)).id).toBe(
        v.id,
      );
      const r = await campaignService.dispatch(v.shortage_id, randomUUID());
      const o = (
        await dbPool.query(
          "SELECT * FROM surge_offers WHERE network_round_id=$1 AND recipient_user_id=$2",
          [r.round.id, f.substitute.id],
        )
      ).rows[0];
      await surgeService.acceptOffer(o.id, f.substitute);
      await expect(
        service.originalReturn(v.id, v.version, f.b),
      ).rejects.toMatchObject({ code: "NETWORK_EVENT_INELIGIBLE" });
      expect(
        (
          await dbPool.query("SELECT status FROM match_rooms WHERE id=$1", [
            f.room.id,
          ])
        ).rows[0].status,
      ).toBe("cancelled");
      expect(
        (
          await dbPool.query(
            "SELECT captain_user_id FROM tournament_entries WHERE id=$1",
            [v.original_entry_id],
          )
        ).rows[0].captain_user_id,
      ).toBe(f.substitute.id);
      await matchRoomService.checkInTournamentMatch(v.replacement_room_id, f.a);
      await matchRoomService.checkInTournamentMatch(
        v.replacement_room_id,
        f.substitute,
      );
      await matchRoomService.startPlay(v.replacement_room_id, f.a);
      await matchRoomService.startPlay(v.replacement_room_id, f.substitute);
      expect(
        (
          await dbPool.query(
            "SELECT id FROM tournament_match_check_ins WHERE tournament_match_id=$1 AND user_id=$2",
            [f.match.id, f.a.id],
          )
        ).rowCount,
      ).toBe(2);
      expect(
        (
          await dbPool.query("SELECT status FROM match_rooms WHERE id=$1", [
            v.replacement_room_id,
          ])
        ).rows[0].status,
      ).toBe("active");
    });
    it("original return restores the old room and closes offers/reservations", async () => {
      const f = await fixture(),
        v = await service.open(f.match.id, f.c.id, f.reviewer);
      await campaignService.dispatch(v.shortage_id, randomUUID());
      const returned = await service.originalReturn(v.id, v.version, f.b);
      expect(returned.status).toBe("original_returned");
      expect(
        (
          await dbPool.query(
            "SELECT match_room_id FROM tournament_matches WHERE id=$1",
            [f.match.id],
          )
        ).rows[0].match_room_id,
      ).toBe(f.room.id);
      expect(
        (
          await dbPool.query(
            "SELECT state FROM network_reservations WHERE round_id IN (SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1)",
            [v.shortage_id],
          )
        ).rows.map((r) => r.state),
      ).toEqual(["released"]);
    });
    it("serializes racing original return and first valid substitute acceptance", async () => {
      const f = await fixture(),
        v = await service.open(f.match.id, f.c.id, f.reviewer),
        r = await campaignService.dispatch(v.shortage_id, randomUUID());
      const o = (
        await dbPool.query(
          "SELECT id FROM surge_offers WHERE network_round_id=$1 AND recipient_user_id=$2",
          [r.round.id, f.substitute.id],
        )
      ).rows[0];
      const results = await Promise.allSettled([
        service.originalReturn(v.id, v.version, f.b),
        surgeService.acceptOffer(o.id, f.substitute),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const end = (
        await dbPool.query(
          "SELECT * FROM network_event_vacancies WHERE id=$1",
          [v.id],
        )
      ).rows[0];
      expect(["filled", "original_returned"]).toContain(end.status);
    });
    it("refuses rescue after original check-in and refuses outsiders", async () => {
      const f = await fixture();
      await matchRoomService.checkInTournamentMatch(f.room.id, f.b);
      await expect(
        service.open(f.match.id, f.c.id, f.reviewer),
      ).rejects.toMatchObject({ code: "NETWORK_EVENT_INELIGIBLE" });
      await expect(
        service.open(f.match.id, f.c.id, f.substitute),
      ).rejects.toMatchObject({ code: "NETWORK_EVENT_FORBIDDEN" });
    });
    it("can rescue the first bracket side while preserving the present second-side player", async () => {
      const f = await fixture(),
        v = await service.open(f.match.id, f.c.id, f.reviewer, 1),
        r = await campaignService.dispatch(v.shortage_id, randomUUID());
      expect(v.original_user_id).toBe(f.a.id);
      const o = (
        await dbPool.query(
          "SELECT id FROM surge_offers WHERE network_round_id=$1 AND recipient_user_id=$2",
          [r.round.id, f.substitute.id],
        )
      ).rows[0];
      await surgeService.acceptOffer(o.id, f.substitute);
      expect(
        (
          await dbPool.query(
            "SELECT user_id FROM match_participants WHERE match_room_id=$1 AND slot='player_a'",
            [v.replacement_room_id],
          )
        ).rows[0].user_id,
      ).toBe(f.b.id);
      expect(
        (
          await dbPool.query(
            "SELECT captain_user_id FROM tournament_entries WHERE id=$1",
            [v.original_entry_id],
          )
        ).rows[0].captain_user_id,
      ).toBe(f.substitute.id);
    });
    it("detects a real overdue absent slot from persistent check-ins and dispatches it once across repeated worker calls", async () => {
      const f = await fixture();
      await matchRoomService.checkInTournamentMatch(f.room.id, f.a);
      await dbPool.query(
        "UPDATE tournament_matches SET scheduled_at=clock_timestamp()-INTERVAL '2 minutes' WHERE id=$1",
        [f.match.id],
      );
      await networkCoordinator.discoverEvents("synthetic-worker-a");
      await networkCoordinator.discoverEvents("synthetic-worker-b");
      const vacancies = (
        await dbPool.query(
          "SELECT * FROM network_event_vacancies WHERE tournament_match_id=$1",
          [f.match.id],
        )
      ).rows;
      expect(vacancies).toHaveLength(1);
      expect(
        (
          await dbPool.query(
            "SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1",
            [vacancies[0].shortage_id],
          )
        ).rowCount,
      ).toBe(1);
    });
    it("continues the bracket and qualifies/settles a paid event rescue through the same hardened core", async () => {
      const f = await fixture(),
        v = await service.open(f.match.id, f.c.id, f.reviewer),
        first = await campaignService.dispatch(v.shortage_id, randomUUID());
      const unpaid = (
        await dbPool.query(
          "SELECT id FROM surge_offers WHERE network_round_id=$1",
          [first.round.id],
        )
      ).rows[0];
      await surgeService.rejectOffer(unpaid.id, f.substitute);
      await dbPool.query(
        "INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,source,response_sha256,endpoint) VALUES('solana',100,clock_timestamp(),'coingecko_simple_price','synthetic-event','synthetic')",
      );
      await dbPool.query(
        "INSERT INTO network_treasury_observations(address,chain,genesis_hash,balance_lamports,slot) VALUES('synthetic-event','solana:devnet',$1,900000000000000,1)",
        [DEVNET_GENESIS],
      );
      const paid = await campaignService.dispatch(v.shortage_id, randomUUID()),
        offer = (
          await dbPool.query(
            "SELECT id FROM surge_offers WHERE network_round_id=$1",
            [paid.round.id],
          )
        ).rows[0];
      await surgeService.acceptOffer(offer.id, f.substitute);
      await matchRoomService.checkInTournamentMatch(v.replacement_room_id, f.a);
      await matchRoomService.checkInTournamentMatch(
        v.replacement_room_id,
        f.substitute,
      );
      await matchRoomService.startPlay(v.replacement_room_id, f.a);
      await matchRoomService.startPlay(v.replacement_room_id, f.substitute);
      await dbPool.query(
        "UPDATE surge_offers SET accepted_at=clock_timestamp()-INTERVAL '1 minute' WHERE id=$1",
        [offer.id],
      );
      const winner = (
        await dbPool.query(
          "SELECT id FROM match_participants WHERE match_room_id=$1 AND user_id=$2",
          [v.replacement_room_id, f.substitute.id],
        )
      ).rows[0];
      const uri = `https://synthetic.invalid/event-${f.id}.png`;
      await dbPool.query(
        "INSERT INTO network_uploaded_proofs(uri,file_name,context_type,context_id,uploaded_by_user_id,sha256,mime_type,byte_size) VALUES($1,$2,'match_room',$3,$4,encode(digest($2,'sha256'),'hex'),'image/png',100)",
        [uri, `event-${f.id}.png`, v.replacement_room_id, f.substitute.id],
      );
      const claim = await resultReviewService.submitResultClaim({
        matchRoomId: v.replacement_room_id,
        actor: f.substitute,
        claimedWinnerParticipantId: winner.id,
        evidence: [
          { evidenceType: "screenshot", uri, title: "Synthetic event result" },
        ],
      });
      await resultReviewService.respondToClaim({
        claimId: claim.id,
        actor: f.a,
        response: "agree",
      });
      const entitlements = (
        await dbPool.query(
          "SELECT * FROM surge_reward_entitlements WHERE match_room_id=$1",
          [v.replacement_room_id],
        )
      ).rows;
      expect(entitlements).toHaveLength(1);
      await resultReviewService.reviewClaim({
        claimId: claim.id,
        actor: f.reviewer,
        decision: "approve_claim",
        note: "Legitimate operator approval of the explicitly synthetic event result; preserve donor bracket authority.",
      });
      expect(
        (
          await dbPool.query(
            "SELECT entry_id FROM tournament_match_sides WHERE tournament_match_id=$1 AND is_winner",
            [f.match.id],
          )
        ).rows[0].entry_id,
      ).toBe(v.original_entry_id);
      const net = controlledRuntime();
      await net.bind(f.substitute);
      await createSurgeRewardQuoteService(net.runtime).quoteEntitlement(
        entitlements[0].id,
        f.substitute,
      );
      const pay = createSurgeRewardPayoutService(net.runtime);
      await pay.payEntitlement(entitlements[0].id, undefined, f.substitute);
      await pay.payEntitlement(entitlements[0].id, undefined, f.substitute);
      expect(net.counts().sendCount).toBe(1);
      expect(
        (
          await dbPool.query(
            "SELECT state,locked_lamports FROM network_reservations WHERE entitlement_id=$1",
            [entitlements[0].id],
          )
        ).rows[0],
      ).toMatchObject({ state: "paid", locked_lamports: "5000000" });
    });
  },
);
