import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
vi.mock("../mobilePushNotificationService.js",()=>({mobilePushNotificationService:{kick:vi.fn(),processPending:vi.fn()}}));
vi.mock("../emailNotificationService.js",()=>({scheduleNotificationEmails:vi.fn()}));
import { randomUUID } from "node:crypto";
import { dbPool } from "../../config/db.js";
import { assertE5dDatabase, openFixture, readyActor } from "../e5d/fixtures.js";
import { controlledRuntime } from "../e5d/runtime.js";
import { campaignService } from "./campaignService.js";
import { surgeService } from "../surgeService.js";
import { resultReviewService } from "../resultReviewService.js";
import { createSurgeRewardQuoteService } from "../surgeRewardQuoteService.js";
import { DEVNET_GENESIS } from "../surgeSolanaNetwork.js";
import { campaignSettlementService as settlements,leaseSettlementJob } from "./campaignSettlementService.js";
import { createAutonomousSettlementWorker } from "./autonomousSettlementWorker.js";
import { settlementEnvelope } from "./campaignSettlementPolicy.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { walletIdentityService } from "./walletIdentityService.js";
import { marketTreasuryService } from "./marketTreasuryService.js";
import { AppError } from "../../utils/AppError.js";
import request from "supertest";
import { createApp } from "../../app.js";
import { createDevAccessToken } from "../devAuthTokenService.js";
import { createChainReceiptService,reconcileSettlementReceipts } from "./chainReceiptService.js";
import { Transaction } from "@solana/web3.js";

async function fixture(overrides: Partial<ReturnType<typeof settlementEnvelope.parse>> = {}, shared?: {
  net: ReturnType<typeof controlledRuntime>; treasury: {id:string}; resourceId:string; user?: AuthenticatedUser;
}, treasuryOverrides: {allowanceLamports?:number;maxSettlements?:number} = {}) {
  const f=await openFixture(),net=shared?.net??controlledRuntime();
  if(shared?.user){
    f.b=shared.user;await readyActor(f.b,f.game.id);
    await dbPool.query('UPDATE surge_ready_windows SET user_id=$2 WHERE id=$1',[f.rw.id,f.b.id]);
  }
  await dbPool.query("UPDATE app_users SET email_verified=TRUE WHERE id=$1",[f.b.id]);
  net.runtime.chain().getBalance=async()=>250000000;
  const payer=net.runtime.payer().publicKey.toBase58(),resourceId=shared?.resourceId??randomUUID();
  await dbPool.query("UPDATE surge_offers SET status='expired' WHERE id=$1",[f.offer.id]);
  const c=await campaignService.create({name:"Autonomous policy isolated test",gameId:f.game.id,platform:"Mobile",region:"Nigeria",skillLevel:"competitive",startsAt:new Date(Date.now()-60000).toISOString(),endsAt:new Date(Date.now()+3600000).toISOString(),budgetMicrousd:10000000,maximumMicrousd:500000,concurrency:5},f.reviewer);
  const t=shared?.treasury??await settlements.registerTreasury({resourceId,address:payer,allowanceLamports:200000000,maxSettlements:20,maxFundingLamports:250000000,...treasuryOverrides},f.reviewer);
  await settlements.configure(c.id,t.id,settlementEnvelope.parse(overrides),f.reviewer);
  await settlements.govern("global","global",true,f.reviewer);
  await settlements.govern("treasury",t.id,true,f.reviewer);
  await settlements.govern("campaign",c.id,true,f.reviewer);
  await campaignService.transition(c.id,"scheduled",f.reviewer,randomUUID());
  await campaignService.transition(c.id,"active",f.reviewer,randomUUID());
  const s=await campaignService.detect(c.id,f.challenge.id,f.reviewer);
  await campaignService.dispatch(s.id,randomUUID());
  await dbPool.query("UPDATE surge_offers SET status='rejected' WHERE network_round_id IN (SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1) AND status='delivered'",[s.id]);
  await dbPool.query("INSERT INTO network_market_observations(coin_id,price_usd,market_timestamp,source,response_sha256,endpoint) VALUES('solana',100,clock_timestamp(),'coingecko_simple_price','isolated-auto-fixture','https://synthetic.invalid')");
  await dbPool.query("INSERT INTO network_treasury_observations(address,chain,genesis_hash,balance_lamports,slot) VALUES($1,'solana:devnet',$2,250000000,1)",[payer,DEVNET_GENESIS]);
  const round=await campaignService.dispatch(s.id,randomUUID());
  const offer=(await dbPool.query("SELECT id FROM surge_offers WHERE network_round_id=$1",[round.round.id])).rows[0];
  await surgeService.acceptOffer(offer.id,f.b);
  await dbPool.query("UPDATE match_rooms SET status='active' WHERE id=$1",[f.room.id]);
  await dbPool.query("UPDATE surge_offers SET accepted_at=clock_timestamp()-INTERVAL '1 minute' WHERE id=$1",[offer.id]);
  const participant=(await dbPool.query("SELECT id FROM match_participants WHERE match_room_id=$1 AND user_id=$2",[f.room.id,f.b.id])).rows[0];
  const uri=`https://synthetic.invalid/auto-${f.id}.png`;
  await dbPool.query("INSERT INTO network_uploaded_proofs(uri,file_name,context_type,context_id,uploaded_by_user_id,sha256,mime_type,byte_size) VALUES($1,$2,'match_room',$3,$4,encode(digest($2,'sha256'),'hex'),'image/png',100)",[uri,f.id+'.png',f.room.id,f.b.id]);
  const claim=await resultReviewService.submitResultClaim({matchRoomId:f.room.id,actor:f.b,claimedWinnerParticipantId:participant.id,evidence:[{evidenceType:"screenshot",uri,title:"Explicit isolated test proof"}]});
  await resultReviewService.respondToClaim({claimId:claim.id,actor:f.a,response:"agree"});
  const e=(await dbPool.query("SELECT * FROM surge_reward_entitlements WHERE match_room_id=$1",[f.room.id])).rows[0];
  await net.bind(f.b);
  await settlements.enqueue();
  const worker=createAutonomousSettlementWorker(net.runtime,{armed:()=>true,resourceId,fee:async()=>5000});
  const prepare=()=>settlements.prepareOne(createSurgeRewardQuoteService(net.runtime),e.id);
  const due=()=>dbPool.query("UPDATE network_settlement_jobs SET next_attempt_at=clock_timestamp() WHERE entitlement_id=$1",[e.id]);
  const state=async()=>({entitlement:(await dbPool.query("SELECT * FROM surge_reward_entitlements WHERE id=$1",[e.id])).rows[0],job:(await dbPool.query("SELECT * FROM network_settlement_jobs WHERE entitlement_id=$1",[e.id])).rows[0],allocation:(await dbPool.query("SELECT * FROM network_settlement_allocations WHERE entitlement_id=$1",[e.id])).rows[0]});
  return {...f,net,c,t:{...t,address:payer},s,e,claim,resourceId,worker,prepare,due,state};
}

describe.skipIf(!process.env.E5D_TEST_DATABASE_URL)("autonomous campaign settlement on isolated PostgreSQL",()=>{
  beforeAll(assertE5dDatabase);
  afterAll(()=>dbPool.end());
  it('restricts settlement resource/controls inspection to a real operator',async()=>{
    const f=await fixture(),app=createApp();
    expect((await request(app).get('/network/operator/settlement').set('Authorization',`Bearer ${createDevAccessToken(f.b)}`)).status).toBe(403);
    const response=await request(app).get('/network/operator/settlement').set('Authorization',`Bearer ${createDevAccessToken(f.reviewer)}`);
    expect(response.status).toBe(200);
    const data=response.body.data as {database_id:string;treasuries:{id:string}[]};
    expect(data.database_id).toMatch(/^[a-f0-9-]{36}$/);
    expect(data.treasuries.some(x=>x.id===f.t.id)).toBe(true);
    expect(JSON.stringify(response.body)).not.toContain('secretKey');
  });
  it("settles after ordinary agreement without a per-payment approval or claim action",async()=>{
    const f=await fixture();expect(await f.prepare()).toMatchObject({state:"queued"});
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:"paid"});
    const a=await f.state();expect(a.entitlement.status).toBe("paid");expect(a.allocation.state).toBe("spent");
    expect(a.entitlement.reward_lamports).toBe("5000000");expect(f.net.counts().sendCount).toBe(1);
    await settlements.enqueue();expect(await f.worker.settleOne(f.e.id)).toBeNull();
    expect(f.net.counts().sendCount).toBe(1);
  });
  it("never clamps a legitimate reference obligation to the safety ceiling",async()=>{
    const f=await fixture({maxRewardLamports:4999999});
    expect(await f.prepare()).toMatchObject({state:"held",reason:"SETTLEMENT_AMOUNT_CEILING"});
    const a=await f.state();expect(a.entitlement.reference_reward_usd).toBe("0.500000");expect(a.entitlement.reward_lamports).toBe("5000000");
    expect(a.entitlement.transaction_signature).toBeNull();expect(a.allocation).toBeUndefined();expect(f.net.counts().sendCount).toBe(0);
  });
  it("reserves allowance including fees/bootstrap before any signing and fails closed when exhausted",async()=>{
    const f=await fixture({allowanceLamports:5999999});expect(await f.prepare()).toMatchObject({state:"held",reason:"SETTLEMENT_ALLOWANCE_EXHAUSTED"});
    expect((await f.state()).allocation).toBeUndefined();expect(f.net.counts().sendCount).toBe(0);
  });
  it("rejects a globally paused campaign while preserving qualification and its quote",async()=>{
    const f=await fixture();expect(await f.prepare()).toMatchObject({state:"queued"});
    await settlements.govern("global","global",false,f.reviewer);
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:"held",reason:"SETTLEMENT_GLOBALLY_PAUSED"});
    const a=await f.state();expect(a.entitlement.status).toBe("quoted");expect(a.entitlement.reward_lamports).toBe("5000000");expect(f.net.counts().sendCount).toBe(0);
  });
  it("racing workers cannot settle an entitlement twice",async()=>{
    const f=await fixture();await f.prepare();
    const results=await Promise.all(Array.from({length:8},()=>f.worker.settleOne(f.e.id)));
    expect(results.filter(x=>x?.state==="paid")).toHaveLength(1);expect(f.net.counts().sendCount).toBe(1);
  });
  it("recovers a lost broadcast response by reconciling the same signature",async()=>{
    const f=await fixture();await f.prepare();f.net.controls.failAfterSend=true;
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:"paid"});
    expect(f.net.counts().sendCount).toBe(1);expect(f.net.ledger.size).toBe(1);
  });
  it.each(["treasury","campaign"] as const)("honors the %s pause independently",async target=>{
    const f=await fixture();await f.prepare();
    await settlements.govern(target,target==='treasury'?f.t.id:f.c.id,false,f.reviewer);
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'held',reason:target==='treasury'?'SETTLEMENT_TREASURY_PAUSED':'SETTLEMENT_CAMPAIGN_PAUSED'});
    expect(f.net.counts().sendCount).toBe(0);
  });
  it.each([0,250000001])("rejects unsafe live signer balance %s despite a funded observation",async balance=>{
    const f=await fixture();await f.prepare();f.net.runtime.chain().getBalance=async()=>balance;
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'held',reason:balance===0?'SURGE_PAYOUT_PAYER_INSUFFICIENT':'SETTLEMENT_SIGNER_COVERAGE'});
    expect(f.net.counts().sendCount).toBe(0);expect((await f.state()).entitlement.transaction_signature).toBeNull();
  });
  it("rechecks wallet revocation after allocation and before signing",async()=>{
    const f=await fixture();await f.prepare();
    await dbPool.query("UPDATE network_wallet_authorizations SET revoked_at=clock_timestamp() WHERE user_id=$1",[f.b.id]);
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'held',reason:'SETTLEMENT_VERIFIED_WALLET_REQUIRED'});
    expect(f.net.counts().sendCount).toBe(0);
  });
  it("rejects logout after allocation",async()=>{
    const f=await fixture();await f.prepare();
    await dbPool.query("UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE user_id=$1",[f.b.id]);
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'held',reason:'SETTLEMENT_VERIFIED_WALLET_REQUIRED'});
    expect(f.net.counts().sendCount).toBe(0);
  });
  it("rejects account restriction after allocation",async()=>{
    const f=await fixture();await f.prepare();
    await dbPool.query("UPDATE app_users SET moderation_status='restricted' WHERE id=$1",[f.b.id]);
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'held',reason:'SETTLEMENT_VERIFIED_WALLET_REQUIRED'});
    expect(f.net.counts().sendCount).toBe(0);
  });
  it("requires fresh payer-specific coverage immediately before signing",async()=>{
    const f=await fixture();await f.prepare();
    const coverage=vi.spyOn(marketTreasuryService,'coverage').mockRejectedValueOnce(new AppError('Stale isolated treasury observation',503,'NETWORK_TREASURY_STALE'));
    try{
      expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'held',reason:'NETWORK_TREASURY_STALE'});
      expect(f.net.counts().sendCount).toBe(0);
    }finally{coverage.mockRestore();}
  });
  it("holds fees above the reserved ancillary ceiling without reducing the reward",async()=>{
    const f=await fixture();await f.prepare();
    const worker=createAutonomousSettlementWorker(f.net.runtime,{armed:()=>true,resourceId:f.resourceId,fee:async()=>1000001});
    expect(await worker.settleOne(f.e.id)).toMatchObject({state:'held',reason:'SETTLEMENT_ANCILLARY_CEILING'});
    expect((await f.state()).entitlement.reward_lamports).toBe('5000000');expect(f.net.counts().sendCount).toBe(0);
  });
  it("refuses a worker belonging to another treasury resource",async()=>{
    const f=await fixture();await f.prepare();
    const worker=createAutonomousSettlementWorker(f.net.runtime,{armed:()=>true,resourceId:randomUUID(),fee:async()=>5000});
    expect(await worker.settleOne(f.e.id)).toBeNull();
    expect(f.net.counts().sendCount).toBe(0);
  });
  it("rechecks global kill after durable signing but before broadcast",async()=>{
    const f=await fixture();await f.prepare();
    const checkpoint=f.net.runtime.checkpoint;
    f.net.runtime.checkpoint=async(name,context)=>{
      await checkpoint(name,context);
      if(name==='payout.reserved')await settlements.govern('global','global',false,f.reviewer);
    };
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'pending',reason:'SETTLEMENT_GLOBALLY_PAUSED'});
    const a=await f.state();expect(a.entitlement.transaction_signature).toBeTruthy();expect(a.allocation.state).toBe('reserved');expect(f.net.counts().sendCount).toBe(0);
    await expect(dbPool.query("UPDATE network_settlement_allocations SET state='released' WHERE entitlement_id=$1",[f.e.id])).rejects.toMatchObject({code:'23514'});
  });
  it("records a confirmed chain effect after pause instead of erasing its receipt",async()=>{
    const f=await fixture();await f.prepare();
    f.net.controls.confirmed=false;
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'pending'});
    const signature=(await f.state()).entitlement.transaction_signature;
    await settlements.govern('global','global',false,f.reviewer);f.net.controls.confirmed=true;await f.due();
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'paid'});
    expect((await f.state()).entitlement.transaction_signature).toBe(signature);expect(f.net.counts().sendCount).toBe(1);
  });
  it("retains an expired ambiguous payment and never creates another signature",async()=>{
    const f=await fixture();await f.prepare();f.net.controls.confirmed=false;
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'pending'});
    const signature=(await f.state()).entitlement.transaction_signature;
    f.net.controls.height=201;await f.due();
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'pending'});
    const a=await f.state();expect(a.entitlement.transaction_signature).toBe(signature);expect(a.allocation.state).toBe('reserved');expect(f.net.counts().sendCount).toBe(1);
  });
  it("preserves immutable envelope and terminal allowance accounting",async()=>{
    const f=await fixture();await f.prepare();await f.worker.settleOne(f.e.id);
    await expect(dbPool.query("UPDATE network_campaign_settlement_policies SET allowance_lamports=199999999 WHERE campaign_id=$1",[f.c.id])).rejects.toMatchObject({code:'23514'});
    await expect(dbPool.query("UPDATE network_settlement_allocations SET state='released' WHERE entitlement_id=$1",[f.e.id])).rejects.toMatchObject({code:'23514'});
    await expect(dbPool.query("UPDATE network_settlement_jobs SET state='waiting' WHERE entitlement_id=$1",[f.e.id])).rejects.toMatchObject({code:'23514'});
    await expect(dbPool.query("DELETE FROM network_settlement_allocations WHERE entitlement_id=$1",[f.e.id])).rejects.toThrow('Lifecycle history is append only');
    await expect(dbPool.query("DELETE FROM network_settlement_runtime_identity")).rejects.toThrow('Lifecycle history is append only');
  });
  it("enforces the AuthUser limit across different verified wallets and campaigns",async()=>{
    const first=await fixture();await first.prepare();expect(await first.worker.settleOne(first.e.id)).toMatchObject({state:'paid'});
    await dbPool.query("UPDATE match_rooms SET status='completed' WHERE id=$1",[first.room.id]);
    await walletIdentityService.disconnect(first.b);
    const net=controlledRuntime();net.runtime.payer=first.net.runtime.payer;
    const second=await fixture({}, {net,treasury:first.t,resourceId:first.resourceId,user:first.b});
    expect(net.destination).not.toBe(first.net.destination);
    expect(await second.prepare()).toMatchObject({state:'held',reason:'SETTLEMENT_USER_LIMIT'});
    expect(net.counts().sendCount).toBe(0);
  });
  it("enforces the wallet limit independently across different AuthUsers",async()=>{
    const first=await fixture();await first.prepare();expect(await first.worker.settleOne(first.e.id)).toMatchObject({state:'paid'});
    const identity=(await dbPool.query('SELECT id FROM network_wallet_identities WHERE user_id=$1 AND revoked_at IS NULL',[first.b.id])).rows[0];
    await walletIdentityService.revoke(identity.id,first.b);
    const second=await fixture({}, {net:first.net,treasury:first.t,resourceId:first.resourceId});
    expect(second.b.id).not.toBe(first.b.id);
    expect(await second.prepare()).toMatchObject({state:'held',reason:'SETTLEMENT_WALLET_LIMIT'});
    expect(first.net.counts().sendCount).toBe(1);
  });
  it("allows at most twenty successful settlements across campaigns sharing the bounded treasury",async()=>{
    const first=await fixture();await first.prepare();expect(await first.worker.settleOne(first.e.id)).toMatchObject({state:'paid'});
    for(let i=1;i<21;i++){
      const net=controlledRuntime();net.runtime.payer=first.net.runtime.payer;
      const f=await fixture({}, {net,treasury:first.t,resourceId:first.resourceId});
      if(i<20){expect(await f.prepare()).toMatchObject({state:'queued'});expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'paid'});}
      else{expect(await f.prepare()).toMatchObject({state:'held',reason:'SETTLEMENT_ALLOWANCE_EXHAUSTED'});expect(net.counts().sendCount).toBe(0);}
    }
    const totals=(await dbPool.query("SELECT COUNT(*)::int count,SUM(max_debit_lamports)::text debit FROM network_settlement_allocations WHERE treasury_id=$1 AND state='spent'",[first.t.id])).rows[0];
    expect(totals).toEqual({count:20,debit:'120000000'});
  },60000);
  it.each(['payout.signed','payout.reserved','payout.broadcastIntentCommitted'])("recovers a worker failure at %s without duplicating an economic effect",async boundary=>{
    const f=await fixture();await f.prepare();
    const checkpoint=f.net.runtime.checkpoint;let failed=false;
    f.net.runtime.checkpoint=async(name,context)=>{
      await checkpoint(name,context);
      if(name===boundary&&!failed){failed=true;throw new Error('isolated process-failure boundary');}
    };
    const first=await f.worker.settleOne(f.e.id);expect(['held','pending']).toContain(first?.state);
    const signature=(await f.state()).entitlement.transaction_signature;
    await f.due();if(first?.state==='held')await f.prepare();
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'paid'});
    const a=await f.state();if(signature)expect(a.entitlement.transaction_signature).toBe(signature);
    expect(f.net.counts().sendCount).toBe(1);expect(f.net.ledger.size).toBe(1);
  });
  it.each([{maxSettlements:1},{allowanceLamports:11999999}])('serializes racing campaigns at the last shared count/budget reservation',async limits=>{
    const first=await fixture({},undefined,limits),net=controlledRuntime();net.runtime.payer=first.net.runtime.payer;
    const second=await fixture({}, {net,treasury:first.t,resourceId:first.resourceId});
    const results=await Promise.all([first.prepare(),second.prepare()]);
    expect(results.filter(x=>x?.state==='queued')).toHaveLength(1);
    expect(results.filter(x=>x?.reason==='SETTLEMENT_ALLOWANCE_EXHAUSTED')).toHaveLength(1);
    const totals=(await dbPool.query("SELECT COUNT(*)::int count,SUM(max_debit_lamports)::text debit FROM network_settlement_allocations WHERE treasury_id=$1 AND state<>'released'",[first.t.id])).rows[0];
    expect(totals).toEqual({count:1,debit:'6000000'});expect(first.net.counts().sendCount+net.counts().sendCount).toBe(0);
  });
  it('recovers an expired process lease and fences the stale worker owner',async()=>{
    const f=await fixture();await f.prepare();
    const old=await leaseSettlementJob('settle',f.e.id,f.resourceId);expect(old).toBeTruthy();
    expect(await f.worker.settleOne(f.e.id)).toBeNull();
    await dbPool.query("UPDATE network_settlement_jobs SET lease_expires_at=clock_timestamp()-INTERVAL '1 second' WHERE id=$1",[old!.id]);
    expect(await f.worker.settleOne(f.e.id)).toMatchObject({state:'paid'});
    await settlements.saveJob(old!,'held','stale-worker-must-not-rewind');
    expect((await f.state()).job.state).toBe('paid');expect(f.net.counts().sendCount).toBe(1);
  });
  it('automatically hydrates finalized fees/receipts for its own paid job without another send',async()=>{
    const f=await fixture();await f.prepare();let reads=0;
    const observer=createChainReceiptService({getGenesisHash:async()=>DEVNET_GENESIS,
      getSignatureStatuses:async()=>({context:{slot:1},value:[{slot:1,confirmations:null,confirmationStatus:'finalized',err:null}]}),
      getTransaction:async(signature:string)=>{
        reads++;const e=(await f.state()).entitlement,tx=Transaction.from(Buffer.from(e.metadata.payout_raw_transaction_base64,'base64'));
        return {slot:1,meta:{err:null,fee:5000},transaction:{message:tx.compileMessage(),signatures:[signature]}};
      }} as never);
    expect(await reconcileSettlementReceipts(f.resourceId,f.t.address,observer)).toEqual([]);
    await f.worker.settleOne(f.e.id);
    await settlements.govern('global','global',false,f.reviewer);
    expect(await reconcileSettlementReceipts(randomUUID(),f.t.address,observer)).toEqual([]);
    expect(await reconcileSettlementReceipts(f.resourceId,f.net.destination,observer)).toEqual([]);
    expect(reads).toBe(0);
    expect(await reconcileSettlementReceipts(f.resourceId,f.t.address,observer)).toMatchObject([{observed:true,receipt:{fee_lamports:'5000',commitment:'finalized'}}]);
    expect(await reconcileSettlementReceipts(f.resourceId,f.t.address,observer)).toEqual([]);
    expect(reads).toBe(1);expect(f.net.counts().sendCount).toBe(1);
  });
  it('retries failed receipt observation while preserving paid identity and spent allowance',async()=>{
    const f=await fixture();await f.prepare();await f.worker.settleOne(f.e.id);
    const signature=(await f.state()).entitlement.transaction_signature;
    await expect(reconcileSettlementReceipts(f.resourceId,f.t.address,{observe:async()=>{throw Error('isolated read-only RPC failure');}})).rejects.toMatchObject({code:'SETTLEMENT_RECEIPT_RECONCILIATION_REQUIRED'});
    const a=await f.state();expect(a.job.state).toBe('paid');expect(a.allocation.state).toBe('spent');expect(a.entitlement.transaction_signature).toBe(signature);expect(f.net.counts().sendCount).toBe(1);
    let retries=0;await reconcileSettlementReceipts(f.resourceId,f.t.address,{observe:async()=>{retries++;return {observed:false,reason:'not_confirmed'};}});
    expect(retries).toBe(1);expect(f.net.counts().sendCount).toBe(1);
  });
});
