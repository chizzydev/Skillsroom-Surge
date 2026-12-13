import { Keypair } from "@solana/web3.js";
import { env } from "../../config/env.js";
import { dbPool } from "../../config/db.js";
import type { Queryable } from "../../db/dbTypes.js";
import { AppError } from "../../utils/AppError.js";
import { surgeEconomicRuntime, type SurgeEconomicRuntime } from "../surgeEconomicRuntime.js";
import { DEVNET_GENESIS, releaseDevnetConnection } from "../surgeSolanaNetwork.js";
import { settlementAddress } from "./campaignSettlementPolicy.js";

const denied=()=>new AppError("The isolated settlement worker boundary is not satisfied.",503,"SETTLEMENT_WORKER_BOUNDARY");
export async function assertWorkerResource(db:Queryable,expected:{resourceId:string;databaseId:string;address:string},genesis:()=>Promise<string>){
  const row=(await db.query(`SELECT i.resource_id database_id,t.resource_id,t.address
    FROM network_settlement_runtime_identity i CROSS JOIN network_settlement_treasuries t
    WHERE i.singleton AND t.resource_id=$1`,[expected.resourceId])).rows[0];
  if(!row||row.database_id!==expected.databaseId||row.resource_id!==expected.resourceId||row.address!==expected.address||
    await genesis()!==DEVNET_GENESIS)throw denied();
}
export function readWorkerSigner(config: {
  NODE_ENV:string; SERVICE_ROLE:string; SETTLEMENT_SIGNER_SECRET?:string;
  SETTLEMENT_SIGNER_ADDRESS?:string; DEPLOYMENT_REVISION:string; SETTLEMENT_APPROVED_REVISION?:string;
}) {
  if(config.NODE_ENV!=="production"||config.SERVICE_ROLE!=="payout-worker"||
    !/^[a-f0-9]{64}$/.test(config.DEPLOYMENT_REVISION)||config.DEPLOYMENT_REVISION!==config.SETTLEMENT_APPROVED_REVISION)
    throw denied();
  try {
    const bytes:unknown=JSON.parse(config.SETTLEMENT_SIGNER_SECRET??"");
    if(!Array.isArray(bytes)||bytes.length!==64||!bytes.every(x=>Number.isInteger(x)&&x>=0&&x<=255))throw denied();
    const key=Keypair.fromSecretKey(Uint8Array.from(bytes));
    if(settlementAddress(key.publicKey.toBase58())!==config.SETTLEMENT_SIGNER_ADDRESS)throw denied();
    return key;
  }catch{throw denied();}
}

// Loaded exclusively by the dedicated entrypoint. API and ordinary workers
// reject this secret at startup; legacy local-E5 signer loading is untouched.
export function createSettlementWorkerRuntime() {
  const key=readWorkerSigner(env), rpc=releaseDevnetConnection();
  async function boundary(payer: string, db: Queryable=dbPool) {
    if(env.SERVICE_ROLE!=="payout-worker"||payer!==key.publicKey.toBase58())throw denied();
    await assertWorkerResource(db,{resourceId:env.SETTLEMENT_RESOURCE_ID!,databaseId:env.SETTLEMENT_DATABASE_ID!,address:payer},()=>rpc.getGenesisHash());
  }
  const runtime:SurgeEconomicRuntime={
    now:()=>new Date(),chain:()=>rpc,payer:()=>key,
    market:surgeEconomicRuntime.market,checkpoint:async()=>{},
    authorizeBroadcast:async(payer,db)=>{
      if(!env.SETTLEMENT_ENABLED)throw denied();
      await boundary(payer,db);
    },
    beforeSign:async context=>boundary(context.payerPublicKey,context.db),
  };
  return {runtime,boundary,fee:async(transaction:import("@solana/web3.js").Transaction)=>
    (await rpc.getFeeForMessage(transaction.compileMessage(),"confirmed")).value};
}
