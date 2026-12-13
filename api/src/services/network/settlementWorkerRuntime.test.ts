import { describe,it,expect } from "vitest";
import { Keypair } from "@solana/web3.js";
import { readWorkerSigner,assertWorkerResource } from "./settlementWorkerRuntime.js";
import { DEVNET_GENESIS } from "../surgeSolanaNetwork.js";
import type { Queryable } from "../../db/dbTypes.js";
import { prohibitedSettlementSigners,settlementAddress,settlementEnvelope } from "./campaignSettlementPolicy.js";
const key=Keypair.generate(), revision='a'.repeat(64);
const config={NODE_ENV:'production',SERVICE_ROLE:'payout-worker',SETTLEMENT_SIGNER_SECRET:JSON.stringify([...key.secretKey]),SETTLEMENT_SIGNER_ADDRESS:key.publicKey.toBase58(),DEPLOYMENT_REVISION:revision,SETTLEMENT_APPROVED_REVISION:revision};
describe('worker-only signer boundary',()=>{
  it('loads only the exact worker signer for the qualified build',()=>expect(readWorkerSigner(config).publicKey.toBase58()).toBe(key.publicKey.toBase58()));
  it.each([
    {SERVICE_ROLE:'api'}, {SERVICE_ROLE:'worker'}, {NODE_ENV:'development'},
    {SETTLEMENT_APPROVED_REVISION:'b'.repeat(64)}, {SETTLEMENT_SIGNER_ADDRESS:Keypair.generate().publicKey.toBase58()},
    {SETTLEMENT_SIGNER_SECRET:'invalid-private-test-value'}, {SETTLEMENT_SIGNER_SECRET:JSON.stringify(Array(64).fill(256))},
  ])('rejects a mismatched boundary without exposing secret material',changes=>{
    expect(()=>readWorkerSigner({...config,...changes})).toThrow('The isolated settlement worker boundary is not satisfied.');
  });
  it.each([...prohibitedSettlementSigners])('protects historical/reserve address %s',address=>expect(()=>settlementAddress(address)).toThrow());
  it.each([{maxRewardLamports:20000001},{allowanceLamports:200000001},{maxSettlements:21},{maxPerUser:2},{maxPerWallet:2},{maxReferenceMicrousd:500001}])('rejects looser exposure',input=>expect(()=>settlementEnvelope.parse(input)).toThrow());
  it.each(['valid','database','resource','address','chain','missing'])('checks the live %s binding before worker authorization',async fault=>{
    const expected={resourceId:'resource',databaseId:'database',address:key.publicKey.toBase58()};
    const row={database_id:fault==='database'?'other':expected.databaseId,resource_id:fault==='resource'?'other':expected.resourceId,address:fault==='address'?'other':expected.address};
    const db={query:async()=>({rows:fault==='missing'?[]:[row]})} as unknown as Queryable;
    const check=assertWorkerResource(db,expected,async()=>fault==='chain'?'wrong-genesis':DEVNET_GENESIS);
    if(fault==='valid')await expect(check).resolves.toBeUndefined();else await expect(check).rejects.toMatchObject({code:'SETTLEMENT_WORKER_BOUNDARY'});
  });
});
