import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import type { Queryable } from "../../db/dbTypes.js";
import { AppError } from "../../utils/AppError.js";
import { surgeQueries } from "../../db/queries/surgeQueries.js";
import { communityQueries } from "../../db/queries/communityQueries.js";
import { internalJobQueries } from "../../db/queries/internalJobQueries.js";
import {
  networkAudit,
  networkTransaction,
  requireCampaignAuthority,
} from "./networkDb.js";
import {
  minimumIncentive,
  usdFromMicros,
  type CohortEvidence,
} from "./networkPolicy.js";
import { marketTreasuryService } from "./marketTreasuryService.js";
import { settlementFence } from "./campaignSettlementService.js";

import type { CampaignPolicy } from "../../../../packages/contracts/network-v1.js";
export type CampaignInput = CampaignPolicy;
const fail = (message: string, code: string) =>
  new AppError(message, 409, code);
async function expireRound(shortageId: string, db: Queryable) {
  const expiredVacancies = await db.query(
    "UPDATE network_event_vacancies SET status='expired',version=version+1 WHERE shortage_id=$1 AND status='open' AND expires_at<=clock_timestamp() RETURNING id",
    [shortageId],
  );
  for (const v of expiredVacancies.rows)
    await networkAudit(db, {
      event: "event.vacancy_expired",
      type: "event_vacancy",
      id: v.id,
      from: "open",
      to: "expired",
    });
  const rounds = await db.query(
    `SELECT r.id FROM network_dispatch_rounds r JOIN network_reservations n ON n.round_id=r.id
  WHERE r.shortage_id=$1 AND n.state='offered' AND (r.expires_at<=clock_timestamp() OR NOT EXISTS
  (SELECT 1 FROM surge_offers o WHERE o.network_round_id=r.id AND o.status IN ('created','delivered','viewed') AND o.expires_at>clock_timestamp()))`,
    [shortageId],
  );
  for (const r of rounds.rows) {
    await db.query(
      "UPDATE surge_offers SET status='expired',expired_at=clock_timestamp(),updated_at=clock_timestamp() WHERE network_round_id=$1 AND status IN ('created','delivered','viewed')",
      [r.id],
    );
    await db.query(
      "UPDATE network_reservations SET state='released',updated_at=clock_timestamp() WHERE round_id=$1 AND state='offered'",
      [r.id],
    );
  }
}
export const campaignService = {
  async create(input: CampaignInput, actor: AuthenticatedUser) {
    if (
      !Number.isSafeInteger(input.budgetMicrousd) ||
      input.budgetMicrousd <= 0 ||
      ![0, 500000, 1000000, 2000000].includes(input.maximumMicrousd) ||
      input.concurrency < 1 ||
      input.concurrency > 100 ||
      !Number.isInteger(input.concurrency) ||
      new Date(input.endsAt).getTime() <= new Date(input.startsAt).getTime()
    )
      throw fail("Invalid campaign policy.", "NETWORK_POLICY_INVALID");
    return networkTransaction(async (db) => {
      const account = (
        await db.query("SELECT status,role FROM app_users WHERE id=$1", [
          actor.id,
        ])
      ).rows[0];
      if (
        !account ||
        account.status !== "active" ||
        !["admin", "owner"].includes(account.role)
      )
        throw new AppError(
          "An operator must create and fund a campaign.",
          403,
          "NETWORK_OPERATOR_REQUIRED",
        );
      const c = (
        await db.query(
          `INSERT INTO network_campaigns(owner_user_id,name,game_id,platform,region,skill_level,starts_at,ends_at,budget_microusd,max_incentive_microusd,concurrency_limit)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
          [
            actor.id,
            input.name,
            input.gameId,
            input.platform,
            input.region,
            input.skillLevel,
            input.startsAt,
            input.endsAt,
            input.budgetMicrousd,
            input.maximumMicrousd,
            input.concurrency,
          ],
        )
      ).rows[0];
      await networkAudit(db, {
        event: "campaign.created",
        type: "campaign",
        id: c.id,
        actor,
        to: "draft",
        details: input,
      });
      return c;
    });
  },
  async transition(
    id: string,
    to: string,
    actor: AuthenticatedUser,
    request: string,
  ) {
    return networkTransaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [settlementFence]);
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('network-command:' || $1::text,0))",
        [request],
      );
      const c = await requireCampaignAuthority(id, actor, db, true);
      const prior = (
        await db.query("SELECT * FROM network_commands WHERE request_key=$1", [
          request,
        ])
      ).rows[0];
      if (prior) {
        if (
          prior.actor_user_id !== actor.id ||
          prior.entity_id !== id ||
          prior.action !== to
        )
          throw fail(
            "Command reference belongs to another action.",
            "NETWORK_IDEMPOTENCY_CONFLICT",
          );
        return {
          ...prior.result,
          command_recovered: true,
          current_status: c.status,
        };
      }
      if (c.status === to) {
        await db.query(
          "INSERT INTO network_commands(request_key,actor_user_id,entity_id,action,result) VALUES($1,$2,$3,$4,$5)",
          [request, actor.id, id, to, JSON.stringify(c)],
        );
        return c;
      }
      const allowed: Record<string, string[]> = {
        draft: ["scheduled", "cancelled"],
        scheduled: ["active", "paused", "cancelled", "ended"],
        active: ["paused", "ended", "cancelled"],
        paused: ["active", "cancelled", "ended"],
        exhausted: ["ended", "cancelled"],
        ended: [],
        cancelled: [],
      };
      if (!allowed[c.status]?.includes(to))
        throw fail(
          "Campaign transition is not permitted.",
          "NETWORK_CAMPAIGN_TRANSITION",
        );
      if (
        to === "active" &&
        (new Date(c.starts_at).getTime() > Date.now() ||
          new Date(c.ends_at).getTime() <= Date.now())
      )
        throw fail(
          "Campaign is outside its schedule.",
          "NETWORK_CAMPAIGN_WINDOW",
        );
      const next = (
        await db.query(
          "UPDATE network_campaigns SET status=$2,updated_at=clock_timestamp() WHERE id=$1 RETURNING *",
          [id, to],
        )
      ).rows[0];
      await networkAudit(db, {
        event: "campaign.transition",
        type: "campaign",
        id,
        actor,
        from: c.status,
        to,
        request,
      });
      await db.query(
        "INSERT INTO network_commands(request_key,actor_user_id,entity_id,action,result) VALUES($1,$2,$3,$4,$5)",
        [request, actor.id, id, to, JSON.stringify(next)],
      );
      return next;
    });
  },
  async detect(
    campaignId: string,
    challengeId: string,
    actor?: AuthenticatedUser,
    existingDb?: Queryable,
  ) {
    const operation = async (db: Queryable) => {
      const ch = (
        await db.query(
          "SELECT * FROM match_challenges WHERE id=$1 FOR UPDATE",
          [challengeId],
        )
      ).rows[0];
      if (!ch) throw fail("Challenge was not found.", "CHALLENGE_NOT_FOUND");
      const room = (
        await db.query("SELECT * FROM match_rooms WHERE id=$1 FOR UPDATE", [
          ch.match_room_id,
        ])
      ).rows[0];
      const c = actor
        ? await requireCampaignAuthority(campaignId, actor, db, true)
        : (
            await db.query(
              "SELECT * FROM network_campaigns WHERE id=$1 FOR UPDATE",
              [campaignId],
            )
          ).rows[0];
      if (
        !c ||
        c.status !== "active" ||
        new Date(c.ends_at).getTime() <= Date.now()
      )
        throw fail(
          "Campaign is not accepting shortages.",
          "NETWORK_CAMPAIGN_INACTIVE",
        );
      if (
        ch.status !== "open" ||
        ch.visibility !== "public" ||
        room.status !== "open" ||
        room.entry_amount_minor !== 0 ||
        room.game_id !== c.game_id ||
        (ch.platform.toLowerCase() !== c.platform.toLowerCase() &&
          c.platform.toLowerCase() !== "cross-play") ||
        (ch.region.toLowerCase() !== c.region.toLowerCase() &&
          c.region.toLowerCase() !== "any region") ||
        (ch.skill_level !== c.skill_level && c.skill_level !== "any")
      )
        throw fail(
          "Shortage does not match the zero-entry campaign constraints.",
          "NETWORK_SHORTAGE_INELIGIBLE",
        );
      if (
        await surgeQueries.countLiveOffers(
          (
            await db.query(
              "SELECT id FROM surge_demands WHERE match_challenge_id=$1",
              [challengeId],
            )
          ).rows[0]?.id ?? randomUUID(),
          db,
        )
      )
        throw fail(
          "Existing offers must finish before campaign adoption.",
          "NETWORK_EXISTING_OFFERS",
        );
      const d = await surgeQueries.createOrRefreshDemand(
        {
          challengeId,
          roomId: room.id,
          creatorUserId: ch.creator_user_id,
          gameId: room.game_id,
          platform: ch.platform,
          region: ch.region,
          skillLevel: ch.skill_level,
        },
        db,
      );
      const s =
        (
          await db.query(
            `INSERT INTO network_shortages(campaign_id,demand_id,constraints_snapshot) VALUES($1,$2,$3)
     ON CONFLICT(demand_id) DO NOTHING RETURNING *`,
            [
              c.id,
              d.id,
              JSON.stringify({
                game_id: c.game_id,
                platform: ch.platform,
                region: ch.region,
                skill: ch.skill_level,
                campaign_targets: {
                  platform: c.platform,
                  region: c.region,
                  skill: c.skill_level,
                },
                zero_entry: true,
              }),
            ],
          )
        ).rows[0] ??
        (
          await db.query("SELECT * FROM network_shortages WHERE demand_id=$1", [
            d.id,
          ])
        ).rows[0];
      if (s.campaign_id !== c.id)
        throw fail(
          "Another campaign owns this shortage.",
          "NETWORK_SHORTAGE_ALREADY_OWNED",
        );
      await networkAudit(db, {
        event: "shortage.detected",
        idempotency: `shortage-detected:${s.id}`,
        type: "shortage",
        id: s.id,
        actor,
        details: {
          challenge_id: challengeId,
          constraints: s.constraints_snapshot,
        },
      });
      return s;
    };
    return existingDb ? operation(existingDb) : networkTransaction(operation);
  },
  async dispatch(
    shortageId: string,
    requestKey: string,
    actor?: AuthenticatedUser,
  ) {
    return networkTransaction(async (db) => {
      const s = (
        await db.query(
          "SELECT s.*,d.match_challenge_id,d.match_room_id FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id WHERE s.id=$1",
          [shortageId],
        )
      ).rows[0];
      if (!s)
        throw fail("Shortage was not found.", "NETWORK_SHORTAGE_NOT_FOUND");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('network-dispatch-key:' || $1::text,0))",
        [requestKey],
      );
      // Same challenge -> room lock order as ordinary Surge acceptance. No campaign lock is held while waiting for an offer/entitlement in another room.
      const ch = (
        await db.query(
          "SELECT * FROM match_challenges WHERE id=$1 FOR UPDATE",
          [s.match_challenge_id],
        )
      ).rows[0];
      const room = (
        await db.query("SELECT * FROM match_rooms WHERE id=$1 FOR UPDATE", [
          s.match_room_id,
        ])
      ).rows[0];
      const c = (
        await db.query(
          "SELECT *,starts_at<=clock_timestamp() AND ends_at>clock_timestamp() AS in_window FROM network_campaigns WHERE id=$1 FOR UPDATE",
          [s.campaign_id],
        )
      ).rows[0];
      if (actor) await requireCampaignAuthority(c.id, actor, db);
      const skip = async (reason: string, details: object = {}) => {
        await networkAudit(db, {
          event: "dispatch.not_published",
          type: "shortage",
          id: s.id,
          actor,
          request: requestKey,
          details: { policy_version: c.policy_version, reason, ...details },
        });
        if (reason !== "live_round")
          await db.query(
            "UPDATE network_shortages SET next_dispatch_at=clock_timestamp()+INTERVAL '30 seconds' WHERE id=$1",
            [s.id],
          );
        return {
          skipped: reason,
          round: undefined,
          reused: undefined,
          candidate_count: undefined,
        };
      };
      const reused = (
        await db.query(
          "SELECT * FROM network_dispatch_rounds WHERE request_key=$1",
          [requestKey],
        )
      ).rows[0];
      if (reused) {
        if (reused.shortage_id !== s.id)
          throw fail(
            "Idempotency reference belongs to another shortage.",
            "NETWORK_IDEMPOTENCY_CONFLICT",
          );
        return {
          round: reused,
          reused: true,
          skipped: undefined,
          candidate_count: undefined,
        };
      }
      await expireRound(s.id, db);
      if (c.status !== "active" || !c.in_window)
        return skip("campaign_inactive");
      if (
        !(
          await db.query(
            "SELECT 1 FROM app_users WHERE id=$1 AND status='active'",
            [c.owner_user_id],
          )
        ).rowCount
      )
        return skip("campaign_owner_inactive");
      if (
        ch.status !== "open" ||
        room.status !== "open" ||
        room.entry_amount_minor !== 0 ||
        (ch.expires_at && new Date(ch.expires_at).getTime() <= Date.now()) ||
        (room.expires_at && new Date(room.expires_at).getTime() <= Date.now())
      ) {
        await db.query(
          "UPDATE surge_demands SET status=CASE WHEN $2='accepted' THEN 'matched' ELSE 'expired' END,updated_at=clock_timestamp() WHERE id=$1 AND status='open'",
          [s.demand_id, ch.status],
        );
        return skip("target_unavailable");
      }
      if (await surgeQueries.countLiveOffers(s.demand_id, db))
        return skip("live_round");
      const liability = (
        await db.query(
          "SELECT * FROM network_campaign_liabilities WHERE id=$1",
          [c.id],
        )
      ).rows[0];
      if (liability.concurrent_obligations >= c.concurrency_limit)
        return skip("concurrency_limit");
      const roundNumber =
        Number(
          (
            await db.query(
              "SELECT count(*) FROM network_dispatch_rounds WHERE shortage_id=$1",
              [s.id],
            )
          ).rows[0].count,
        ) + 1;
      const evidence = await campaignService.cohort(s.id, db);
      const decision = {
        ...minimumIncentive({
          round: roundNumber,
          maximum: Number(c.max_incentive_microusd),
          evidence,
        }),
        cohort: {
          game_id: c.game_id,
          platform: ch.platform,
          region: ch.region,
          skill: ch.skill_level,
          kind: s.kind,
          hour_utc: new Date().getUTCHours(),
          day_utc: new Date().getUTCDay() || 7,
        },
        maturity_hours: 24,
        lookback_days: 90,
      };
      if (decision.amount === null) {
        await db.query(
          "UPDATE surge_demands SET status='expired',updated_at=clock_timestamp() WHERE id=$1",
          [s.demand_id],
        );
        return skip(decision.reason, { decision });
      }
      if (BigInt(liability.available_microusd) < BigInt(decision.amount))
        return skip("budget_insufficient", { decision });
      const candidates = await surgeQueries.findCompatibleReadyWindows(
        {
          creatorUserId: ch.creator_user_id,
          gameId: c.game_id,
          platform: ch.platform,
          region: ch.region,
          skillLevel: ch.skill_level,
          limit: 12,
        },
        db,
      );
      const eligible = [];
      for (const candidate of candidates) {
        const ok = (
          await db.query(
            `SELECT 1 FROM app_users u JOIN player_profiles p ON p.user_id=u.id WHERE u.id=$1 AND u.status='active'
      AND u.moderation_status NOT IN ('restricted','suspended','banned') AND p.age_confirmed_at IS NOT NULL
      AND EXISTS(SELECT 1 FROM user_game_accounts a WHERE a.user_id=u.id AND a.game_id=$2 AND a.is_primary)
      AND NOT EXISTS(SELECT 1 FROM network_event_vacancies v JOIN tournament_matches tm ON tm.id=v.tournament_match_id WHERE v.shortage_id=$3 AND
       (v.original_user_id=u.id OR EXISTS(SELECT 1 FROM tournament_entry_members em WHERE em.tournament_id=tm.tournament_id AND em.user_id=u.id AND em.status='active')))
      AND NOT EXISTS(SELECT 1 FROM match_participants p JOIN match_rooms m ON m.id=p.match_room_id WHERE p.user_id=u.id AND p.participant_status='joined' AND m.status IN ('awaiting_funding','funding_review','funded','active','awaiting_results','under_review','disputed','settlement_pending'))`,
            [candidate.user_id, c.game_id, s.id],
          )
        ).rowCount;
        if (ok) eligible.push(candidate);
        if (eligible.length === 5) break;
      }
      if (!eligible.length) {
        await db.query(
          "UPDATE network_shortages SET next_dispatch_at=clock_timestamp()+INTERVAL '30 seconds' WHERE id=$1",
          [s.id],
        );
        return skip("no_candidates", { decision });
      }
      let marketId: string | null = null;
      if (decision.amount > 0) {
        // All campaigns share one payer. Serialize shared coverage admission before committing obligations.
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('network-treasury-admission',0))",
        );
        let coverage: Awaited<
          ReturnType<typeof marketTreasuryService.coverage>
        >;
        try {
          coverage = await marketTreasuryService.coverage(
            db,
            BigInt(decision.amount),
            BigInt(c.fee_bootstrap_reserve_lamports),
            (await db.query(`SELECT t.address FROM network_campaign_settlement_policies p
              JOIN network_settlement_treasuries t ON t.id=p.treasury_id WHERE p.campaign_id=$1`,[c.id])).rows[0]?.address ?? process.env.NETWORK_E5_TREASURY_ADDRESS,
          );
        } catch (e) {
          return skip("market_or_payer_unavailable", {
            decision,
            reason_code: (e as AppError).code ?? "NETWORK_MARKET_UNAVAILABLE",
          });
        }
        if (!coverage.covered)
          return skip(
            coverage.volatile
              ? "market_volatility"
              : "treasury_coverage_insufficient",
            { decision, coverage },
          );
        marketId = coverage.market_observation_id;
      }
      const expiry = new Date(
        Math.min(
          Date.now() + (s.kind === "event" ? 30000 : 300000),
          new Date(c.ends_at).getTime(),
          ch.expires_at ? new Date(ch.expires_at).getTime() : Infinity,
          room.expires_at ? new Date(room.expires_at).getTime() : Infinity,
        ),
      );
      if (expiry.getTime() <= Date.now())
        return skip("target_expired_during_admission", { decision });
      const round = (
        await db.query(
          `INSERT INTO network_dispatch_rounds(shortage_id,round_number,request_key,incentive_microusd,decision,market_observation_id,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [
            s.id,
            roundNumber,
            requestKey,
            decision.amount,
            JSON.stringify(decision),
            marketId,
            expiry,
          ],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO network_reservations(round_id,campaign_id,state,reference_microusd,fee_reserve_lamports)
     VALUES($1,$2,'offered',$3,$4)`,
        [
          round.id,
          c.id,
          decision.amount,
          decision.amount > 0 ? c.fee_bootstrap_reserve_lamports : 0,
        ],
      );
      const tier =
        decision.amount === 0
          ? "normal"
          : decision.amount === 500000
            ? "match_boost"
            : decision.amount === 1000000
              ? "surge"
              : "final_call";
      for (const candidate of eligible) {
        const offer = (
          await db.query(
            `INSERT INTO surge_offers(demand_id,network_round_id,ready_window_id,recipient_user_id,status,incentive_tier,incentive_reference_usd,expires_at,delivered_at,metadata)
      VALUES($1,$2,$3,$4,'delivered',$5,$6,$7,clock_timestamp(),$8) RETURNING *`,
            [
              s.demand_id,
              round.id,
              candidate.id,
              candidate.user_id,
              tier,
              decision.amount ? usdFromMicros(decision.amount) : null,
              expiry,
              JSON.stringify({
                campaign_id: c.id,
                shortage_id: s.id,
                round_number: roundNumber,
              }),
            ],
          )
        ).rows[0];
        const notification = await communityQueries.createNotification(
          {
            userId: candidate.user_id,
            actorUserId: ch.creator_user_id,
            title: decision.amount
              ? `Rescue reward $${(decision.amount / 1e6).toFixed(2)}`
              : "Player needed now",
            body: "A compatible zero-entry match needs you. Reward requires valid participation and qualification.",
            actionUrl: `/surge/offers/${offer.id}`,
            notificationType: "surge_offer",
            matchRoomId: room.id,
            metadata: { offer_id: offer.id, network_round_id: round.id, shortage_id:s.id, campaign_name:c.name, rescue_kind:s.kind, expires_at:expiry.toISOString() },
          },
          db,
        );
        await internalJobQueries.enqueue(
          {
            kind: "mobile_push.process",
            payload: { notification_id: notification.id },
            idempotencyKey: `network-offer:${offer.id}`,
          },
          db,
        );
      }
      await db.query(
        "UPDATE network_shortages SET next_dispatch_at=$2 WHERE id=$1",
        [s.id, expiry],
      );
      await surgeQueries.recordDispatchRound(
        s.demand_id,
        decision.amount === 0
          ? "targeted_unpaid"
          : (tier as "match_boost" | "surge" | "final_call"),
        db,
      );
      await networkAudit(db, {
        event: "dispatch.published",
        actor,
        type: "round",
        id: round.id,
        to: "offered",
        request: requestKey,
        details: {
          decision,
          candidate_count: eligible.length,
          shortage_id: s.id,
        },
      });
      return {
        round,
        reused: false,
        candidate_count: eligible.length,
        skipped: undefined,
      };
    });
  },
  async cohort(
    shortageId: string,
    db: Queryable = dbPool,
  ): Promise<CohortEvidence[]> {
    const rows = await db.query(
      `SELECT r.incentive_microusd::int incentive,COUNT(DISTINCT r.id)::int attempts,COUNT(o.id)::int exposures,COUNT(o.id) FILTER(WHERE o.status='accepted')::int accepted,
   COUNT(o.id) FILTER(WHERE o.status='accepted' AND m.status='completed')::int completed,
   COUNT(o.id) FILTER(WHERE o.status='accepted' AND EXISTS(SELECT 1 FROM match_result_claims rc LEFT JOIN match_result_responses response ON response.result_claim_id=rc.id WHERE rc.match_room_id=m.id AND (rc.status='admin_rejected' OR response.response='dispute')))::int disputed,
   COUNT(o.id) FILTER(WHERE o.status='accepted' AND EXISTS(SELECT 1 FROM surge_participation_qualifications q WHERE q.surge_offer_id=o.id AND q.status='qualified'))::int qualified
   FROM network_dispatch_rounds r JOIN network_shortages s ON s.id=r.shortage_id JOIN surge_demands d ON d.id=s.demand_id
   JOIN match_rooms m ON m.id=d.match_room_id JOIN surge_offers o ON o.network_round_id=r.id
   JOIN network_shortages target ON target.id=$1 JOIN surge_demands td ON td.id=target.demand_id
   WHERE d.game_id=td.game_id AND LOWER(d.platform)=LOWER(td.platform) AND LOWER(d.region)=LOWER(td.region) AND d.skill_level=td.skill_level AND s.kind=target.kind
   AND EXTRACT(HOUR FROM r.created_at AT TIME ZONE 'UTC')=EXTRACT(HOUR FROM clock_timestamp() AT TIME ZONE 'UTC')
   AND EXTRACT(ISODOW FROM r.created_at AT TIME ZONE 'UTC')=EXTRACT(ISODOW FROM clock_timestamp() AT TIME ZONE 'UTC')
   AND r.expires_at<clock_timestamp()-INTERVAL '24 hours' AND r.created_at>clock_timestamp()-INTERVAL '90 days' GROUP BY r.incentive_microusd`,
      [shortageId],
    );
    return rows.rows;
  },
  async tick(workerId: string) {
    const run = (
      await dbPool.query(
        "INSERT INTO network_worker_runs(worker_id) VALUES($1) RETURNING id",
        [workerId],
      )
    ).rows[0];
    let processed = 0;
    const errors: Array<{ id: string; code: string }> = [];
    await dbPool.query(
      "UPDATE network_campaigns SET status='active',updated_at=clock_timestamp() WHERE status='scheduled' AND starts_at<=clock_timestamp() AND ends_at>clock_timestamp()",
    );
    await dbPool.query(
      "UPDATE network_campaigns SET status='ended',updated_at=clock_timestamp() WHERE status IN ('scheduled','active','paused','exhausted') AND ends_at<=clock_timestamp()",
    );
    const candidates = (
      await dbPool.query(`SELECT c.id campaign_id,ch.id challenge_id FROM network_campaigns c JOIN match_rooms m ON m.game_id=c.game_id AND m.entry_amount_minor=0 AND m.status='open'
   JOIN match_challenges ch ON ch.match_room_id=m.id AND ch.status='open' AND ch.visibility='public'
    AND (LOWER(ch.platform)=LOWER(c.platform) OR LOWER(c.platform)='cross-play')
    AND (LOWER(ch.region)=LOWER(c.region) OR LOWER(c.region)='any region') AND (ch.skill_level=c.skill_level OR c.skill_level='any')
   WHERE c.status='active' AND NOT EXISTS(SELECT 1 FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id WHERE d.match_challenge_id=ch.id) ORDER BY ch.created_at LIMIT 50`)
    ).rows;
    for (const candidate of candidates) {
      try {
        await campaignService.detect(
          candidate.campaign_id,
          candidate.challenge_id,
        );
      } catch (e) {
        errors.push({
          id: candidate.challenge_id,
          code: (e as AppError).code ?? "detect_failed",
        });
      }
    }
    const due = (
      await dbPool.query(`SELECT s.id,COALESCE(MAX(r.round_number),0)::int+1 AS next FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id JOIN network_campaigns c ON c.id=s.campaign_id
   LEFT JOIN network_dispatch_rounds r ON r.shortage_id=s.id WHERE d.status='open'
   AND (s.next_dispatch_at<=clock_timestamp() OR EXISTS(SELECT 1 FROM network_dispatch_rounds er JOIN network_reservations nr ON nr.round_id=er.id
    WHERE er.shortage_id=s.id AND nr.state='offered' AND NOT EXISTS(SELECT 1 FROM surge_offers o WHERE o.network_round_id=er.id AND o.status IN ('created','delivered','viewed') AND o.expires_at>clock_timestamp())))
   AND (c.status='active' OR EXISTS(SELECT 1 FROM network_dispatch_rounds er JOIN network_reservations nr ON nr.round_id=er.id WHERE er.shortage_id=s.id AND nr.state='offered' AND er.expires_at<=clock_timestamp()))
   GROUP BY s.id ORDER BY s.next_dispatch_at LIMIT 50`)
    ).rows;
    for (const s of due) {
      try {
        await campaignService.dispatch(s.id, `autonomous:${s.id}:${s.next}`);
        processed++;
      } catch (e) {
        errors.push({
          id: s.id,
          code: (e as AppError).code ?? "dispatch_failed",
        });
      }
    }
    await dbPool.query(
      "UPDATE network_worker_runs SET finished_at=clock_timestamp(),processed=$2,errors=$3 WHERE id=$1",
      [run.id, processed, JSON.stringify(errors)],
    );
    return { run_id: run.id, processed, errors };
  },
};
