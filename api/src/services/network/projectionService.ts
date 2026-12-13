import { dbPool } from "../../config/db.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
import { publicSurgeEntitlement } from "../surgePublicView.js";
import { marketTreasuryService } from "./marketTreasuryService.js";
import { requireNetworkOperator } from "./networkDb.js";
export { requireNetworkOperator } from "./networkDb.js";
export const projectionService = {
  async playerStatus() {
    const market = (await dbPool.query(`SELECT id,coin_id,price_usd,market_timestamp,observed_at,
      market_timestamp<=clock_timestamp() AND observed_at>clock_timestamp()-INTERVAL '60 seconds'
      AND market_timestamp>clock_timestamp()-INTERVAL '5 minutes' AS fresh
      FROM network_market_observations ORDER BY observed_at DESC LIMIT 1`)).rows[0] ?? null;
    const volatility = (await dbPool.query(`SELECT COALESCE(MAX(price_usd)>MIN(price_usd)*1.2,false) AS volatile
      FROM network_market_observations WHERE observed_at>clock_timestamp()-INTERVAL '15 minutes'`)).rows[0].volatile;
    return { observed_at: new Date().toISOString(), market, volatile: volatility,
      new_paid_rescues: !market?.fresh ? "waiting_for_market" : volatility ? "market_hold" : "coverage_checked_per_offer",
      reference_valuation_only: true, chain: "solana:devnet", payouts_enabled:process.env.SURGE_PAYOUT_ENABLED==='true', attribution: "Data provided by CoinGecko" };
  },
  async activity(actor: AuthenticatedUser) {
    const rooms = (await dbPool.query(`SELECT m.id,m.room_code,m.title,m.status,g.name game_name,
      s.id shortage_id,s.kind rescue_kind,m.updated_at,
      (SELECT jsonb_build_object('id',v.id,'version',v.version,'expires_at',v.expires_at) FROM network_event_vacancies v WHERE v.original_room_id=m.id AND v.original_user_id=$1 AND v.status='open' AND v.expires_at>clock_timestamp() LIMIT 1) return_vacancy
      FROM match_participants p JOIN match_rooms m ON m.id=p.match_room_id JOIN games g ON g.id=m.game_id
      LEFT JOIN surge_demands d ON d.match_room_id=m.id LEFT JOIN network_shortages s ON s.demand_id=d.id
      WHERE p.user_id=$1 AND p.participant_status='joined' ORDER BY m.updated_at DESC LIMIT 50`, [actor.id])).rows;
    return { rooms, observed_at: new Date().toISOString() };
  },
  async shortage(id: string, actor: AuthenticatedUser) {
    const row = (
      await dbPool.query(
        `SELECT s.id,s.kind,s.constraints_snapshot,s.detected_at,d.game_id,d.platform,d.region,d.skill_level,d.match_challenge_id,
    LEAST(c.ends_at,(SELECT expires_at FROM network_event_vacancies WHERE shortage_id=s.id)) ends_at,c.name campaign_name,g.slug game_slug,
    (SELECT jsonb_build_object('version',version,'expires_at',expires_at,'rules',rules_snapshot) FROM network_event_vacancies WHERE shortage_id=s.id) event,
    (SELECT MAX(COALESCE(incentive_reference_usd,0)) FROM surge_offers WHERE demand_id=d.id AND status IN ('delivered','viewed') AND expires_at>clock_timestamp()) highest_current_incentive_usd
    FROM network_shortages s JOIN network_campaigns c ON c.id=s.campaign_id JOIN surge_demands d ON d.id=s.demand_id JOIN match_challenges ch ON ch.id=d.match_challenge_id JOIN match_rooms m ON m.id=d.match_room_id JOIN games g ON g.id=d.game_id
    WHERE s.id=$1 AND d.status='open' AND ch.status='open' AND m.status='open' AND c.status='active' AND c.ends_at>clock_timestamp()
    AND (ch.expires_at IS NULL OR ch.expires_at>clock_timestamp()) AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
    AND (s.kind<>'event' OR EXISTS(SELECT 1 FROM network_event_vacancies v WHERE v.shortage_id=s.id AND v.status='open' AND v.expires_at>clock_timestamp()))`,
        [id],
      )
    ).rows[0];
    if (!row)
      throw new AppError(
        "This shortage is no longer available.",
        404,
        "NETWORK_SHORTAGE_NOT_AVAILABLE",
      );
    const offer =
      (
        await dbPool.query(
          "SELECT o.id,o.expires_at FROM surge_offers o JOIN network_shortages s ON s.demand_id=o.demand_id WHERE s.id=$1 AND o.recipient_user_id=$2 AND o.status IN ('delivered','viewed') AND o.expires_at>clock_timestamp()",
          [id, actor.id],
        )
      ).rows[0] ?? null;
    return {
      ...row,
      offer,
      action: offer
        ? { kind: "offer", target: `/surge?offer=${offer.id}` }
        : {
            kind: "ready_now",
            target: `/surge?game=${encodeURIComponent(row.game_slug)}`,
          },
      observed_at: new Date().toISOString(),
    };
  },
  async radar() {
    const groups = (
      await dbPool.query(`WITH demand AS (
   SELECT d.game_id,d.platform,d.region,d.skill_level,COUNT(DISTINCT d.id)::int demand_count,
    COUNT(DISTINCT s.id) FILTER(WHERE s.kind='event')::int event_demand_count,
    MIN(LEAST(COALESCE(ch.expires_at,c.ends_at),(SELECT v.expires_at FROM network_event_vacancies v WHERE v.shortage_id=s.id))) expires_at,
    MAX(COALESCE(o.incentive_reference_usd,0)) highest_incentive_usd,MIN(s.id::text) drilldown_shortage_id
   FROM network_shortages s JOIN network_campaigns c ON c.id=s.campaign_id JOIN surge_demands d ON d.id=s.demand_id
   JOIN match_challenges ch ON ch.id=d.match_challenge_id JOIN match_rooms m ON m.id=d.match_room_id
   LEFT JOIN surge_offers o ON o.demand_id=d.id AND o.status IN ('delivered','viewed') AND o.expires_at>clock_timestamp()
   WHERE c.status='active' AND c.starts_at<=clock_timestamp() AND c.ends_at>clock_timestamp() AND d.status='open' AND ch.status='open'
    AND (ch.expires_at IS NULL OR ch.expires_at>clock_timestamp()) AND m.status='open' AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp())
    AND (s.kind<>'event' OR EXISTS(SELECT 1 FROM network_event_vacancies v WHERE v.shortage_id=s.id AND v.status='open' AND v.expires_at>clock_timestamp()))
   GROUP BY d.game_id,d.platform,d.region,d.skill_level)
   SELECT d.*,g.name game_name,g.slug game_slug,(SELECT COUNT(DISTINCT rw.user_id)::int FROM surge_ready_windows rw JOIN app_users u ON u.id=rw.user_id
    WHERE rw.game_id=d.game_id AND rw.status='ready' AND rw.starts_at<=clock_timestamp() AND rw.expires_at>clock_timestamp()
    AND u.status='active' AND u.moderation_status NOT IN ('restricted','suspended','banned')
    AND EXISTS(SELECT 1 FROM player_profiles p WHERE p.user_id=u.id AND p.age_confirmed_at IS NOT NULL)
    AND EXISTS(SELECT 1 FROM user_game_accounts a WHERE a.user_id=u.id AND a.game_id=d.game_id AND a.is_primary)
    AND NOT EXISTS(SELECT 1 FROM match_participants p JOIN match_rooms busy ON busy.id=p.match_room_id WHERE p.user_id=u.id AND p.participant_status='joined' AND busy.status IN ('awaiting_funding','funding_review','funded','active','awaiting_results','under_review','disputed','settlement_pending'))
    AND (LOWER(rw.platform)=LOWER(d.platform) OR LOWER(rw.platform)='cross-play' OR LOWER(d.platform)='cross-play')
    AND (LOWER(rw.region)=LOWER(d.region) OR LOWER(rw.region)='any region' OR LOWER(d.region)='any region')
    AND (rw.skill_level=d.skill_level OR rw.skill_level='any' OR d.skill_level='any')) ready_supply,
    clock_timestamp() observed_at FROM demand d JOIN games g ON g.id=d.game_id ORDER BY d.demand_count DESC,d.expires_at`)
    ).rows;
    const supply = (
      await dbPool.query(`SELECT rw.game_id,g.name game_name,g.slug game_slug,rw.platform,rw.region,rw.skill_level,
      COUNT(DISTINCT rw.user_id)::int ready_supply,MIN(rw.expires_at) expires_at,clock_timestamp() observed_at
      FROM surge_ready_windows rw JOIN games g ON g.id=rw.game_id JOIN app_users u ON u.id=rw.user_id JOIN player_profiles p ON p.user_id=u.id
      WHERE rw.status='ready' AND rw.starts_at<=clock_timestamp() AND rw.expires_at>clock_timestamp() AND u.status='active'
      AND u.moderation_status NOT IN ('restricted','suspended','banned') AND p.age_confirmed_at IS NOT NULL
      AND EXISTS(SELECT 1 FROM user_game_accounts a WHERE a.user_id=u.id AND a.game_id=rw.game_id AND a.is_primary)
      AND NOT EXISTS(SELECT 1 FROM match_participants p JOIN match_rooms busy ON busy.id=p.match_room_id WHERE p.user_id=u.id AND p.participant_status='joined' AND busy.status IN ('awaiting_funding','funding_review','funded','active','awaiting_results','under_review','disputed','settlement_pending'))
      GROUP BY rw.game_id,g.name,g.slug,rw.platform,rw.region,rw.skill_level`)
    ).rows;
    const key = (g: {
      game_id: string;
      platform: string;
      region: string;
      skill_level: string;
    }) =>
      [
        g.game_id,
        g.platform.toLowerCase(),
        g.region.toLowerCase(),
        g.skill_level,
      ].join(":");
    for (const s of supply)
      if (!groups.some((g) => key(g) === key(s)))
        groups.push({
          ...s,
          demand_count: 0,
          highest_incentive_usd: "0",
          drilldown_shortage_id: null,
        });
    return {
      observed_at: new Date().toISOString(),
      source: "authoritative_postgresql",
      cohorts: groups.map((g) => ({
        ...g,
        severity:
          g.ready_supply === 0
            ? "critical"
            : g.ready_supply < g.demand_count
              ? "high"
              : "normal",
        target: g.drilldown_shortage_id
          ? `/network/shortages/${g.drilldown_shortage_id}`
          : `/surge?game=${encodeURIComponent(g.game_slug)}`,
      })),
    };
  },
  async receipt(shortageId: string, actor: AuthenticatedUser) {
    const s = (
      await dbPool.query(
        `SELECT s.*,d.match_room_id,d.match_challenge_id,d.matched_at,d.matched_by_user_id,d.metadata AS demand_metadata,c.owner_user_id FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id JOIN network_campaigns c ON c.id=s.campaign_id WHERE s.id=$1`,
        [shortageId],
      )
    ).rows[0];
    if (!s)
      throw new AppError(
        "Shortage was not found.",
        404,
        "NETWORK_SHORTAGE_NOT_FOUND",
      );
    const participant = (
      await dbPool.query(
        "SELECT 1 FROM match_participants WHERE match_room_id=$1 AND user_id=$2",
        [s.match_room_id, actor.id],
      )
    ).rowCount;
    if (!participant && actor.id !== s.owner_user_id)
      await requireNetworkOperator(actor);
    const rounds = (
      await dbPool.query(
        `SELECT r.*,n.id reservation_id,n.state liability_state,n.reference_microusd,n.locked_lamports,n.fee_reserve_lamports,n.winner_offer_id,n.entitlement_id
   FROM network_dispatch_rounds r JOIN network_reservations n ON n.round_id=r.id WHERE r.shortage_id=$1 ORDER BY round_number`,
        [s.id],
      )
    ).rows;
    const acceptance =
      (
        await dbPool.query(
          "SELECT id,recipient_user_id,accepted_at,incentive_reference_usd,network_round_id FROM surge_offers WHERE demand_id=$1 AND status='accepted'",
          [s.demand_id],
        )
      ).rows[0] ?? null;
    const readiness = (
      await dbPool.query(
        "SELECT * FROM match_start_confirmations WHERE match_room_id=$1 ORDER BY confirmed_at",
        [s.match_room_id],
      )
    ).rows;
    const claims = (
      await dbPool.query(
        "SELECT * FROM match_result_claims WHERE match_room_id=$1 ORDER BY created_at",
        [s.match_room_id],
      )
    ).rows;
    const proof = (
      await dbPool.query(
        `SELECT e.id,e.result_claim_id,e.evidence_type,e.uri,e.created_at,p.sha256,p.id upload_id FROM match_evidence_items e LEFT JOIN network_uploaded_proofs p ON p.uri=e.uri WHERE e.match_room_id=$1 ORDER BY e.created_at`,
        [s.match_room_id],
      )
    ).rows;
    const qualifications = (
      await dbPool.query(
        "SELECT * FROM surge_participation_qualifications WHERE match_room_id=$1 ORDER BY created_at",
        [s.match_room_id],
      )
    ).rows;
    const entitlements = (
      await dbPool.query(
        `SELECT e.*,(SELECT r.fee_lamports FROM network_chain_receipts r
          WHERE r.entitlement_id=e.id AND r.transaction_signature=e.transaction_signature
          ORDER BY (r.commitment='finalized') DESC,r.observed_at DESC LIMIT 1) observed_fee_lamports
         FROM surge_reward_entitlements e WHERE e.match_room_id=$1 ORDER BY e.created_at`,
        [s.match_room_id],
      )
    ).rows.map((e) => ({
      ...publicSurgeEntitlement(e),
      fee_lamports: e.observed_fee_lamports ?? e.metadata.payout_fee_lamports ?? null,
      bootstrap_lamports: e.metadata.payout_bootstrap_lamports ?? 0,
      confirmation: e.metadata.payout_confirmed_commitment ?? "not_observed",
      reference_valuation_only: true,
    }));
    const findings = (
      await dbPool.query(
        "SELECT * FROM network_trust_findings WHERE match_room_id=$1 ORDER BY created_at",
        [s.match_room_id],
      )
    ).rows;
    const chain_receipts = (
      await dbPool.query(
        "SELECT r.* FROM network_chain_receipts r JOIN surge_reward_entitlements e ON e.id=r.entitlement_id WHERE e.match_room_id=$1 ORDER BY r.observed_at",
        [s.match_room_id],
      )
    ).rows;
    const audit = (
      await dbPool.query(
        `SELECT * FROM network_lifecycle_audit WHERE entity_id=$1::text OR details->>'match_room_id'=$2::text OR details->>'room_id'=$2::text OR details->>'shortage_id'=$1::text OR entity_id IN (SELECT id::text FROM network_dispatch_rounds WHERE shortage_id=$1::uuid) ORDER BY sequence`,
        [s.id, s.match_room_id],
      )
    ).rows;
    return {
      schema_version: 1,
      shortage: s,
      initial_incentive_microusd: rounds[0]?.incentive_microusd ?? null,
      rounds,
      acceptance:
        acceptance ??
        (s.demand_metadata?.formation_origin === "organic_unpaid"
          ? {
              source: "organic_unpaid",
              accepted_at: s.matched_at,
              recipient_user_id: s.matched_by_user_id,
              incentive_reference_usd: null,
            }
          : null),
      time_to_fill_seconds: acceptance
        ? (new Date(acceptance.accepted_at).getTime() -
            new Date(s.detected_at).getTime()) /
          1000
        : s.demand_metadata?.formation_origin === "organic_unpaid"
          ? (new Date(s.matched_at).getTime() -
              new Date(s.detected_at).getTime()) /
            1000
          : null,
      readiness,
      claims,
      proof,
      qualifications,
      entitlements,
      chain_receipts,
      findings,
      audit,
      observed_at: new Date().toISOString(),
    };
  },
  async operator(actor: AuthenticatedUser) {
    await requireNetworkOperator(actor);
    const seeker_reviews=(await dbPool.query("SELECT id,user_id,wallet_address,checked_at,expires_at FROM network_seeker_verifications WHERE review_recommended ORDER BY checked_at DESC LIMIT 100")).rows;
    const push_delivery=(await dbPool.query("SELECT state,COUNT(*)::int count FROM mobile_push_deliveries GROUP BY state ORDER BY state")).rows;
    const campaigns = (
      await dbPool.query(`SELECT c.*,l.*,
    (SELECT jsonb_build_object('shortages_detected',COUNT(*),
      'matches_rescued',COUNT(*) FILTER(WHERE EXISTS(SELECT 1 FROM surge_offers o WHERE o.demand_id=d.id AND o.status='accepted') OR COALESCE(d.metadata->>'formation_origin'='organic_unpaid',FALSE)),
      'completed',COUNT(*) FILTER(WHERE m.status='completed'),
      'qualified',COUNT(*) FILTER(WHERE EXISTS(SELECT 1 FROM surge_participation_qualifications q WHERE q.match_room_id=m.id AND q.status='qualified')))
      FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id JOIN match_rooms m ON m.id=d.match_room_id WHERE s.campaign_id=c.id) outcome_summary,
    (SELECT COALESCE(SUM(reference_microusd),0)::bigint FROM network_reservations WHERE campaign_id=c.id AND state='paid' AND updated_at>clock_timestamp()-INTERVAL '24 hours') spend_last_24h_microusd,
    CASE WHEN (SELECT SUM(reference_microusd) FROM network_reservations WHERE campaign_id=c.id AND state='paid' AND updated_at>clock_timestamp()-INTERVAL '24 hours')>0
      THEN l.available_microusd::numeric/(SELECT SUM(reference_microusd) FROM network_reservations WHERE campaign_id=c.id AND state='paid' AND updated_at>clock_timestamp()-INTERVAL '24 hours') ELSE NULL END runway_days_at_last_24h_spend
    FROM network_campaigns c JOIN network_campaign_liabilities l ON l.id=c.id ORDER BY c.created_at DESC LIMIT 100`)
    ).rows;
    const shortages = (
      await dbPool.query(
        "SELECT s.*,d.status,d.matched_at,d.match_room_id FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id ORDER BY s.detected_at DESC LIMIT 100",
      )
    ).rows;
    const disputes = (
      await dbPool.query(
        "SELECT id,match_room_id,status,created_at FROM match_result_claims WHERE status='opponent_disputed' ORDER BY created_at LIMIT 100",
      )
    ).rows;
    const holds = (
      await dbPool.query(
        "SELECT * FROM room_moderation_holds WHERE status='active' ORDER BY created_at LIMIT 100",
      )
    ).rows;
    const reconciliation = (
      await dbPool.query(
        "SELECT id,status,transaction_signature,reward_lamports,metadata->>'payout_reconciliation_state' reconciliation_state FROM surge_reward_entitlements WHERE status='payout_pending' ORDER BY updated_at LIMIT 100",
      )
    ).rows;
    const worker = (
      await dbPool.query(
        "SELECT * FROM network_worker_runs ORDER BY started_at DESC LIMIT 5",
      )
    ).rows;
    const event_vacancies = (
      await dbPool.query(
        "SELECT * FROM network_event_vacancies ORDER BY created_at DESC LIMIT 100",
      )
    ).rows;
    const market =
      (
        await dbPool.query(
          "SELECT *,EXTRACT(EPOCH FROM clock_timestamp()-market_timestamp)::int age_seconds,market_timestamp<=clock_timestamp() AND market_timestamp>clock_timestamp()-INTERVAL '5 minutes' AS fresh FROM network_market_observations ORDER BY observed_at DESC LIMIT 1",
        )
      ).rows[0] ?? null;
    const payer =
      (
        await dbPool.query(
          "SELECT *,EXTRACT(EPOCH FROM clock_timestamp()-observed_at)::int age_seconds,observed_at<=clock_timestamp() AND observed_at>clock_timestamp()-INTERVAL '60 seconds' AS fresh FROM network_treasury_observations ORDER BY observed_at DESC LIMIT 1",
        )
      ).rows[0] ?? null;
    let coverage: unknown;
    try {
      coverage = await marketTreasuryService.coverage();
    } catch (e) {
      coverage = { admission_allowed: false, reason: (e as AppError).code };
    }
    const m = (
      await dbPool.query(`WITH outcomes AS (SELECT s.id,s.detected_at,d.matched_at,m.status,
    (EXISTS(SELECT 1 FROM surge_offers o WHERE o.demand_id=d.id AND o.status='accepted') OR COALESCE(d.metadata->>'formation_origin'='organic_unpaid',FALSE)) filled,
    (EXISTS(SELECT 1 FROM surge_offers o WHERE o.demand_id=d.id AND o.status='accepted' AND o.incentive_tier='normal') OR COALESCE(d.metadata->>'formation_origin'='organic_unpaid',FALSE)) free,
    EXISTS(SELECT 1 FROM match_result_claims rc JOIN match_result_responses response ON response.result_claim_id=rc.id WHERE rc.match_room_id=d.match_room_id AND response.response='dispute') disputed,
    (SELECT COALESCE(SUM(reference_reward_usd),0) FROM surge_reward_entitlements e WHERE e.match_room_id=d.match_room_id AND e.status='paid') spend
    FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id JOIN match_rooms m ON m.id=d.match_room_id)
    SELECT COUNT(*)::int shortages,COUNT(*) FILTER(WHERE filled)::int rescued,COUNT(*) FILTER(WHERE free)::int free_fills,
    COUNT(*) FILTER(WHERE filled AND NOT free)::int paid_rescues,COUNT(*) FILTER(WHERE filled AND status='completed')::int completed,
    COUNT(*) FILTER(WHERE disputed)::int disputed,COALESCE(SUM(spend),0)::text reward_spend_usd,
    percentile_cont(0.5) WITHIN GROUP(ORDER BY EXTRACT(EPOCH FROM matched_at-detected_at)) FILTER(WHERE filled) median_time_to_fill_seconds FROM outcomes`)
    ).rows[0];
    const ratio = (numerator: number, denominator: number) => ({
      numerator,
      denominator,
      value: denominator ? numerator / denominator : null,
    });
    return {
      observed_at: new Date().toISOString(),
      campaigns,
      seeker_reviews,
      push_delivery,
      shortages,
      disputes,
      holds,
      reconciliation,
      worker,
      event_vacancies,
      market,
      payer,
      worker_health: {
        state:
          worker[0] &&
          worker[0].finished_at &&
          Date.now() - new Date(worker[0].finished_at).getTime() < 60000
            ? "healthy"
            : worker[0]
              ? "stale"
              : "not_started",
        latest_run_id: worker[0]?.id ?? null,
      },
      coverage,
      metrics: {
        shortages_detected: m.shortages,
        matches_rescued: m.rescued,
        fill_rate: ratio(m.rescued, m.shortages),
        no_incentive_fill_rate: ratio(m.free_fills, m.shortages),
        paid_rescue_rate: ratio(m.paid_rescues, m.shortages),
        completion_rate: ratio(m.completed, m.rescued),
        dispute_rate: ratio(m.disputed, m.rescued),
        reward_spend_usd: m.reward_spend_usd,
        cost_per_rescued_match_usd: ratio(
          Number(m.reward_spend_usd),
          m.rescued,
        ),
        median_time_to_fill_seconds: m.median_time_to_fill_seconds,
        budget_efficiency_rescues_per_usd: ratio(
          m.rescued,
          Number(m.reward_spend_usd),
        ),
      },
    };
  },
  async audit(
    entityType: string,
    entityId: string,
    after: string,
    actor: AuthenticatedUser,
  ) {
    await requireNetworkOperator(actor);
    return {
      events: (
        await dbPool.query(
          "SELECT * FROM network_lifecycle_audit WHERE entity_type=$1 AND entity_id=$2 AND sequence>$3::bigint ORDER BY sequence LIMIT 100",
          [entityType, entityId, after],
        )
      ).rows,
    };
  },
};
