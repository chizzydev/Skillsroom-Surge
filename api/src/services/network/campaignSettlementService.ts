import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import type { Queryable } from "../../db/dbTypes.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
import { assertSurgePayable, withSurgeEconomicLock } from "../surgeEconomicLock.js";
import { surgeRewardQuoteService } from "../surgeRewardQuoteService.js";
import { marketTreasuryService } from "./marketTreasuryService.js";
import { walletIdentityService } from "./walletIdentityService.js";
import { networkTrustService } from "./trustService.js";
import { networkAudit, networkTransaction, requireCampaignAuthority, requireNetworkOperator } from "./networkDb.js";
import { settlementAddress, settlementAmount, settlementEnvelope, type SettlementEnvelope } from "./campaignSettlementPolicy.js";

export const settlementFence = "network-autonomous-settlement-control";
const fail = (code: string, message = "Settlement is unavailable under current campaign policy.") => new AppError(message, 409, code);
export type SettlementJob = {
  id: string; entitlement_id: string; campaign_id: string; user_id: string;
  session_id: string | null; wallet_address: string | null; state: string;
  reason: string | null; lease_token: string; attempts: number;
};
export async function settlementPolicy(campaignId: string, db: Queryable = dbPool) {
  const row = (await db.query(`SELECT p.*,c.status campaign_status,t.address,t.resource_id,
    t.enabled treasury_enabled,t.allowance_lamports treasury_allowance_lamports,
    t.max_settlements treasury_max_settlements,t.max_funding_lamports,
    (SELECT enabled FROM network_settlement_controls WHERE singleton) global_enabled
    FROM network_campaign_settlement_policies p JOIN network_campaigns c ON c.id=p.campaign_id
    JOIN network_settlement_treasuries t ON t.id=p.treasury_id WHERE p.campaign_id=$1`, [campaignId])).rows[0];
  if (!row) throw fail("SETTLEMENT_POLICY_UNAVAILABLE");
  return row;
}
export function assertSettlementPolicy(p: Awaited<ReturnType<typeof settlementPolicy>>) {
  if (!p.global_enabled) throw fail("SETTLEMENT_GLOBALLY_PAUSED");
  if (!p.enabled || !["active", "exhausted", "ended"].includes(p.campaign_status)) throw fail("SETTLEMENT_CAMPAIGN_PAUSED");
  if (!p.treasury_enabled) throw fail("SETTLEMENT_TREASURY_PAUSED");
  settlementAddress(p.address);
}
export async function settlementActor(userId: string, boundWallet?: string | null, db: Queryable = dbPool): Promise<AuthenticatedUser> {
  const rows = (await db.query(`SELECT a.session_id,i.wallet_address,a.authorized_at,u.email_verified,u.role
    FROM network_wallet_authorizations a JOIN network_wallet_identities i ON i.id=a.identity_id
    JOIN auth_sessions s ON s.id=a.session_id JOIN app_users u ON u.id=a.user_id
    WHERE a.user_id=$1 AND i.user_id=$1 AND s.user_id=$1 AND a.chain='solana:devnet'
    AND a.revoked_at IS NULL AND i.revoked_at IS NULL AND a.expires_at>clock_timestamp()
    AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND u.status='active' AND u.email_verified
    AND u.moderation_status NOT IN ('restricted','suspended','banned')
    ORDER BY a.authorized_at DESC,a.id`, [userId])).rows;
  const addresses = new Set(rows.map(r => r.wallet_address));
  if (!rows.length) throw fail("SETTLEMENT_VERIFIED_WALLET_REQUIRED", "Reconnect and verify a wallet for autonomous settlement.");
  if (addresses.size !== 1) throw fail("SETTLEMENT_WALLET_AMBIGUOUS", "Choose one verified reward destination before settlement.");
  const selected = rows[0]!;
  if (boundWallet && selected.wallet_address !== boundWallet) throw fail("SETTLEMENT_DESTINATION_CHANGED");
  return { id: userId, sessionId: selected.session_id, role: selected.role, status: "active", emailVerified: true, provider: "system" };
}
export async function assertSettlementEvidence(id: string, userId: string, db: Queryable) {
  await assertSurgePayable(id, userId, db);
  const proof = await db.query(`SELECT 1 FROM surge_reward_entitlements e
    JOIN surge_participation_qualifications q ON q.id=e.qualification_id
    JOIN match_evidence_items m ON m.result_claim_id=q.result_claim_id AND m.match_room_id=e.match_room_id
    JOIN network_uploaded_proofs p ON p.uri=m.uri AND p.context_type='match_room'
      AND p.context_id=e.match_room_id::text AND p.uploaded_by_user_id=e.recipient_user_id
    JOIN app_users u ON u.id=e.recipient_user_id
    WHERE e.id=$1 AND e.recipient_user_id=$2 AND m.evidence_type='screenshot'
      AND p.sha256~'^[a-f0-9]{64}$' AND p.mime_type IN ('image/png','image/jpeg','image/webp')
      AND u.email_verified LIMIT 1`, [id,userId]);
  if (!proof.rowCount) throw fail("SETTLEMENT_VERIFIED_IMAGE_REQUIRED");
}
async function saveJob(job: SettlementJob, state: string, reason: string | null, delay = 5000) {
  return dbPool.query(`UPDATE network_settlement_jobs SET state=$3,reason=$4,
    lease_token=NULL,lease_kind=NULL,lease_expires_at=NULL,
    next_attempt_at=clock_timestamp()+$5::int*INTERVAL '1 millisecond',updated_at=clock_timestamp()
    WHERE id=$1 AND lease_token=$2 AND state<>'paid'`, [job.id,job.lease_token,state,reason,delay]);
}
export async function leaseSettlementJob(kind: "prepare" | "settle", entitlementId?: string, resourceId?: string): Promise<SettlementJob | null> {
  const token = randomUUID();
  return (await dbPool.query(`WITH candidate AS (
    SELECT id FROM network_settlement_jobs WHERE state<>'paid' AND next_attempt_at<=clock_timestamp()
    AND ($4::uuid IS NULL OR entitlement_id=$4)
    AND ($5::uuid IS NULL OR campaign_id IN (SELECT p.campaign_id FROM network_campaign_settlement_policies p
      JOIN network_settlement_treasuries t ON t.id=p.treasury_id WHERE t.resource_id=$5))
    AND (lease_expires_at IS NULL OR lease_expires_at<clock_timestamp())
    AND (state=ANY($1::text[]) OR (state='processing' AND lease_kind=$2))
    ORDER BY next_attempt_at,created_at FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE network_settlement_jobs j SET state='processing',lease_kind=$2,lease_token=$3,
    lease_expires_at=clock_timestamp()+INTERVAL '3 minutes',attempts=attempts+1,updated_at=clock_timestamp()
    FROM candidate c WHERE j.id=c.id RETURNING j.*`,
    [kind === "prepare" ? ["waiting","held"] : ["queued","pending"],kind,token,entitlementId??null,resourceId??null])).rows[0] ?? null;
}
export const campaignSettlementService = {
  async registerTreasury(input: { resourceId: string; address: string; allowanceLamports: number; maxSettlements: number; maxFundingLamports: number }, actor: AuthenticatedUser) {
    await requireNetworkOperator(actor);
    settlementAddress(input.address);
    if (!Number.isSafeInteger(input.allowanceLamports) || input.allowanceLamports<1 || input.allowanceLamports>200000000 ||
      !Number.isSafeInteger(input.maxSettlements) || input.maxSettlements<1 || input.maxSettlements>20 ||
      !Number.isSafeInteger(input.maxFundingLamports) || input.maxFundingLamports<1 || input.maxFundingLamports>250000000)
      throw fail("SETTLEMENT_EXPOSURE_CEILING");
    return networkTransaction(async db => {
      const t=(await db.query(`INSERT INTO network_settlement_treasuries(resource_id,address,allowance_lamports,max_settlements,max_funding_lamports)
        VALUES($1,$2,$3,$4,$5) RETURNING *`,[input.resourceId,input.address,input.allowanceLamports,input.maxSettlements,input.maxFundingLamports])).rows[0];
      await networkAudit(db,{event:"settlement.treasury_configured",type:"settlement_treasury",id:t.id,actor,details:{...input,enabled:false}});
      return t;
    });
  },
  async configure(campaignId: string, treasuryId: string, envelope: SettlementEnvelope, actor: AuthenticatedUser) {
    await requireNetworkOperator(actor);
    const p=settlementEnvelope.parse(envelope);
    return networkTransaction(async db => {
      const c=await requireCampaignAuthority(campaignId,actor,db);
      if (Number(c.max_incentive_microusd)>p.maxReferenceMicrousd) throw fail("SETTLEMENT_REFERENCE_CEILING");
      const row=(await db.query(`INSERT INTO network_campaign_settlement_policies(campaign_id,treasury_id,max_reference_microusd,max_reward_lamports,
        allowance_lamports,max_settlements,max_per_user,max_per_wallet,ancillary_reserve_lamports)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[campaignId,treasuryId,p.maxReferenceMicrousd,p.maxRewardLamports,p.allowanceLamports,p.maxSettlements,p.maxPerUser,p.maxPerWallet,p.ancillaryReserveLamports])).rows[0];
      await networkAudit(db,{event:"settlement.policy_configured",type:"campaign",id:campaignId,actor,details:p});return row;
    });
  },
  async govern(target: "global" | "treasury" | "campaign", id: string, enabled: boolean, actor: AuthenticatedUser) {
    await requireNetworkOperator(actor);
    return networkTransaction(async db => {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[settlementFence]);
      if(target==="campaign")await requireCampaignAuthority(id,actor,db);
      const row=target==="global"
        ? (await db.query("UPDATE network_settlement_controls SET enabled=$1,revision=revision+1,updated_at=clock_timestamp() WHERE singleton RETURNING *",[enabled])).rows[0]
        : (await db.query(target==="treasury" ? "UPDATE network_settlement_treasuries SET enabled=$2 WHERE id=$1 RETURNING *" : "UPDATE network_campaign_settlement_policies SET enabled=$2 WHERE campaign_id=$1 RETURNING *",[id,enabled])).rows[0];
      if(!row)throw fail("SETTLEMENT_POLICY_UNAVAILABLE");
      await networkAudit(db,{event:"settlement.policy_control",type:"settlement_control",id:target+":"+id,actor,to:enabled?"enabled":"paused"});return row;
    });
  },
  async enqueue() {
    await dbPool.query(`INSERT INTO network_settlement_jobs(entitlement_id,campaign_id,user_id)
      SELECT e.id,p.campaign_id,e.recipient_user_id FROM surge_reward_entitlements e
      JOIN network_reservations r ON r.entitlement_id=e.id
      JOIN network_campaign_settlement_policies p ON p.campaign_id=r.campaign_id
      WHERE e.status IN ('pending_quote','quoted','payout_pending') ON CONFLICT(entitlement_id) DO NOTHING`);
  },
  async prepareOne(quoteService = surgeRewardQuoteService, entitlementId?: string) {
    const job=await leaseSettlementJob("prepare",entitlementId);if(!job)return null;
    try {
      const p=await settlementPolicy(job.campaign_id);assertSettlementPolicy(p);
      const before=(await dbPool.query("SELECT transaction_signature FROM surge_reward_entitlements WHERE id=$1",[job.entitlement_id])).rows[0];
      const actor=await settlementActor(job.user_id,before?.transaction_signature?job.wallet_address:undefined);
      await quoteService.quoteEntitlement(job.entitlement_id,actor);
      await withSurgeEconomicLock(job.entitlement_id,job.user_id,async db=>{
        await db.query("BEGIN");
        await networkTrustService.inspectEntitlement(job.entitlement_id,db);
        await db.query("COMMIT");
        await db.query("BEGIN");
        const owned=await db.query("SELECT 1 FROM network_settlement_jobs WHERE id=$1 AND lease_token=$2 AND lease_expires_at>clock_timestamp() FOR UPDATE",[job.id,job.lease_token]);
        if(!owned.rowCount)throw fail("SETTLEMENT_LEASE_LOST");
        await assertSettlementEvidence(job.entitlement_id,job.user_id,db);
        await assertSurgePayable(job.entitlement_id,job.user_id,db);
        const wallet=await walletIdentityService.destination(actor,"solana:devnet",db);
        const e=(await db.query("SELECT * FROM surge_reward_entitlements WHERE id=$1",[job.entitlement_id])).rows[0];
        const debit=settlementAmount(e.reward_lamports,e.reference_reward_usd,p);
        const coverage=await marketTreasuryService.coverage(db,0n,0n,p.address);
        if(!coverage.covered)throw fail("SETTLEMENT_SIGNER_COVERAGE");
        let prior=(await db.query("SELECT * FROM network_settlement_allocations WHERE entitlement_id=$1 AND state<>'released'",[job.entitlement_id])).rows[0];
        if(prior && prior.wallet_address!==wallet && e.status==='quoted' && !e.transaction_signature){
          await db.query("UPDATE network_settlement_allocations SET state='released',updated_at=clock_timestamp() WHERE id=$1",[prior.id]);
          prior=undefined;
        }
        await db.query(`UPDATE network_settlement_jobs SET session_id=$2,wallet_address=$3,updated_at=clock_timestamp()
          WHERE id=$1 AND lease_token=$4`,[job.id,actor.sessionId,wallet,job.lease_token]);
        if(prior) {
          if(prior.state!=="reserved"||prior.wallet_address!==wallet||prior.user_id!==job.user_id)throw fail("SETTLEMENT_ALLOCATION_HELD");
        } else await db.query(`INSERT INTO network_settlement_allocations(entitlement_id,treasury_id,campaign_id,user_id,wallet_address,max_debit_lamports)
          VALUES($1,$2,$3,$4,$5,$6)`,[job.entitlement_id,p.treasury_id,job.campaign_id,job.user_id,wallet,debit.toString()]);
        await db.query("COMMIT");
      });
      await saveJob(job,"queued",null,0);return {id:job.id,state:"queued"};
    } catch(e) {
      const error=e as {code?:string;constraint?:string};
      const reason=error.code==="23505"?(error.constraint?.includes("wallet")?"SETTLEMENT_WALLET_LIMIT":"SETTLEMENT_USER_LIMIT")
        :error.code==="P2001"?"SETTLEMENT_ALLOWANCE_EXHAUSTED":error.code==="23514"?"SETTLEMENT_ALLOCATION_REJECTED":error.code??"SETTLEMENT_PREPARATION_UNAVAILABLE";
      await saveJob(job,"held",reason,15000);return {id:job.id,state:"held",reason};
    }
  },
  async statusForUser(userId: string) {
    return (await dbPool.query(`SELECT j.entitlement_id,j.state,j.reason,j.updated_at,
      p.max_reward_lamports,p.max_reference_microusd,p.max_settlements
      FROM network_settlement_jobs j JOIN network_campaign_settlement_policies p ON p.campaign_id=j.campaign_id WHERE j.user_id=$1 ORDER BY j.created_at DESC`,[userId])).rows;
  },
  saveJob,
};
