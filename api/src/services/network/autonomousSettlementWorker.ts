import { PublicKey, type Transaction } from "@solana/web3.js";
import { dbPool } from "../../config/db.js";
import type { Queryable } from "../../db/dbTypes.js";
import { AppError } from "../../utils/AppError.js";
import { createSurgeRewardPayoutService } from "../surgeRewardPayoutService.js";
import type { SurgeEconomicRuntime } from "../surgeEconomicRuntime.js";
import { walletIdentityService } from "./walletIdentityService.js";
import { marketTreasuryService } from "./marketTreasuryService.js";
import { settlementAmount } from "./campaignSettlementPolicy.js";
import {
  assertSettlementEvidence, assertSettlementPolicy, campaignSettlementService,
  leaseSettlementJob, settlementActor, settlementFence, settlementPolicy,
  type SettlementJob,
} from "./campaignSettlementService.js";

const unavailable = (code: string) => new AppError("Autonomous settlement is held by its safety policy.",409,code);
export function createAutonomousSettlementWorker(base: SurgeEconomicRuntime, options: {
  armed: () => boolean;
  resourceId: string;
  fee: (transaction: Transaction) => Promise<number | null>;
}) {
  async function guard(job: SettlementJob, db: Queryable, payer: string, actor: Awaited<ReturnType<typeof settlementActor>>) {
    if(!options.armed())throw unavailable("SETTLEMENT_BROADCAST_DISABLED");
    const p=await settlementPolicy(job.campaign_id,db);assertSettlementPolicy(p);
    if(p.resource_id!==options.resourceId||p.address!==payer)throw unavailable("SETTLEMENT_SIGNER_BOUNDARY");
    const owned=(await db.query(`SELECT j.*,a.max_debit_lamports,a.state allocation_state,e.reward_lamports,e.reference_reward_usd
      FROM network_settlement_jobs j JOIN network_settlement_allocations a ON a.entitlement_id=j.entitlement_id AND a.state='reserved'
      JOIN surge_reward_entitlements e ON e.id=j.entitlement_id
      WHERE j.id=$1 AND j.lease_token=$2 AND j.lease_kind='settle' AND j.lease_expires_at>clock_timestamp()`,[job.id,job.lease_token])).rows[0];
    if(!owned||owned.allocation_state!=="reserved"||owned.wallet_address!==job.wallet_address||owned.user_id!==job.user_id)
      throw unavailable("SETTLEMENT_ALLOCATION_HELD");
    const debit=settlementAmount(owned.reward_lamports,owned.reference_reward_usd,p);
    if(debit.toString()!==owned.max_debit_lamports)throw unavailable("SETTLEMENT_ALLOCATION_MISMATCH");
    await assertSettlementEvidence(job.entitlement_id,job.user_id,db);
    if(await walletIdentityService.destination(actor,"solana:devnet",db)!==job.wallet_address)
      throw unavailable("SETTLEMENT_DESTINATION_CHANGED");
    const coverage=await marketTreasuryService.coverage(db,0n,0n,p.address);
    if(!coverage.covered||coverage.treasury_address!==payer)throw unavailable("SETTLEMENT_SIGNER_COVERAGE");
    const reserved=(await db.query("SELECT COALESCE(SUM(max_debit_lamports),0)::text total FROM network_settlement_allocations WHERE treasury_id=$1 AND state='reserved'",[p.treasury_id])).rows[0].total;
    const balance=await base.chain().getBalance(new PublicKey(payer),"confirmed");
    if(balance>Number(p.max_funding_lamports)||BigInt(balance)<BigInt(reserved)||BigInt(balance)<BigInt(coverage.required_lamports))
      throw unavailable("SETTLEMENT_SIGNER_COVERAGE");
    return {p,owned};
  }
  async function paid(job: SettlementJob) {
    const client=await dbPool.connect();
    try {
      await client.query("BEGIN");
      const e=(await client.query("SELECT status,transaction_signature FROM surge_reward_entitlements WHERE id=$1",[job.entitlement_id])).rows[0];
      if(e?.status!=="paid"||!e.transaction_signature)throw unavailable("SETTLEMENT_NOT_CONFIRMED");
      await client.query("UPDATE network_settlement_allocations SET state='spent',updated_at=clock_timestamp() WHERE entitlement_id=$1 AND state='reserved'",[job.entitlement_id]);
      await client.query(`UPDATE network_settlement_jobs SET state='paid',reason=NULL,lease_token=NULL,lease_kind=NULL,
        lease_expires_at=NULL,updated_at=clock_timestamp() WHERE id=$1 AND lease_token=$2`,[job.id,job.lease_token]);
      await client.query("COMMIT");
    } catch(e){await client.query("ROLLBACK");throw e;}finally{client.release();}
  }
  return {
    async settleOne(entitlementId?: string) {
      const job=await leaseSettlementJob("settle",entitlementId,options.resourceId);if(!job)return null;
      let fenceHeld=false;
      const runtime: SurgeEconomicRuntime={...base,allowReservedRebroadcast:true,
        beforeSign:async context=>{
          const {p}=await guard(job,context.db,context.payerPublicKey,context.actor);
          const fee=await options.fee(context.transaction);
          if(fee===null||!Number.isSafeInteger(fee)||fee<0||BigInt(context.bootstrapLamports)+BigInt(fee)>BigInt(p.ancillary_reserve_lamports))
            throw unavailable("SETTLEMENT_ANCILLARY_CEILING");
          await base.beforeSign?.(context);
        },
        authorizeBroadcast:async(payer,db)=>{
          if(!db)throw unavailable("SETTLEMENT_RESERVATION_REQUIRED");
          await db.query("SELECT pg_advisory_lock(hashtextextended($1,0))",[settlementFence]);fenceHeld=true;
          const actor=await settlementActor(job.user_id,job.wallet_address,db);
          await guard(job,db,payer,actor);
          const e=(await db.query("SELECT wallet_address,metadata FROM surge_reward_entitlements WHERE id=$1",[job.entitlement_id])).rows[0];
          if(e.wallet_address!==job.wallet_address||e.metadata.payout_payer!==payer)throw unavailable("SETTLEMENT_RESERVATION_MISMATCH");
          await base.authorizeBroadcast(payer,db);
        },
        releaseBroadcast:async db=>{
          if(fenceHeld){const r=await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0)) unlocked",[settlementFence]);fenceHeld=false;
            if(!r.rows[0]?.unlocked)throw unavailable("SETTLEMENT_FENCE_LOST");}
          await base.releaseBroadcast?.(db);
        },
      };
      const service=createSurgeRewardPayoutService(runtime);
      try {
        const e=(await dbPool.query("SELECT * FROM surge_reward_entitlements WHERE id=$1",[job.entitlement_id])).rows[0];
        if(e?.status==="paid"){await paid(job);return {id:job.id,state:"paid"};}
        // Reconciliation records an already-existing effect even while globally
        // disabled, revoked or paused. It never authorizes a new broadcast.
        if(e?.status==="payout_pending"){
          const result=await service.reconcileEntitlement(job.entitlement_id,{id:job.user_id,role:"player",status:"active",provider:"system"});
          if(result.entitlement.status==="paid"){await paid(job);return {id:job.id,state:"paid"};}
        }
        if(!options.armed())throw unavailable("SETTLEMENT_BROADCAST_DISABLED");
        const p=await settlementPolicy(job.campaign_id);assertSettlementPolicy(p);
        const actor=await settlementActor(job.user_id,job.wallet_address);
        const result=await service.payEntitlement(job.entitlement_id,job.wallet_address!,actor);
        if(result.entitlement.status==="paid"){await paid(job);return {id:job.id,state:"paid"};}
        const reason=String(result.entitlement.metadata.payout_reconciliation_state??"awaiting_confirmation");
        await campaignSettlementService.saveJob(job,"pending",reason,5000);return {id:job.id,state:"pending",reason};
      } catch(e) {
        const row=(await dbPool.query("SELECT status,transaction_signature FROM surge_reward_entitlements WHERE id=$1",[job.entitlement_id])).rows[0];
        if(row?.status==="paid"){await paid(job);return {id:job.id,state:"paid"};}
        const state=row?.transaction_signature?"pending":"held",reason=(e as {code?:string}).code??"SETTLEMENT_TEMPORARILY_UNAVAILABLE";
        await campaignSettlementService.saveJob(job,state,reason,15000);return {id:job.id,state,reason};
      }
    },
  };
}
