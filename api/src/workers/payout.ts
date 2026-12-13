import { createServer } from "node:http";
import { env } from "../config/env.js";
import { dbPool } from "../config/db.js";
import { createSettlementWorkerRuntime } from "../services/network/settlementWorkerRuntime.js";
import { createAutonomousSettlementWorker } from "../services/network/autonomousSettlementWorker.js";
import { managedLoop } from "./managedLoop.js";
import { beginDraining,releaseReadiness } from "../services/releaseOperations.js";
import { reconcileSettlementReceipts } from "../services/network/chainReceiptService.js";

if(env.NODE_ENV!=="production"||env.SERVICE_ROLE!=="payout-worker")throw new Error("PAYOUT_WORKER_ROLE_REQUIRED");
const isolated=createSettlementWorkerRuntime();
// Identity validation is read-only and mandatory even when sending is disabled.
await isolated.boundary(env.SETTLEMENT_SIGNER_ADDRESS!);
const worker=createAutonomousSettlementWorker(isolated.runtime,{
  armed:()=>env.SETTLEMENT_ENABLED,resourceId:env.SETTLEMENT_RESOURCE_ID!,fee:isolated.fee,
});
const loop=managedLoop("autonomous-settlement",5000,async()=>{
  for(let i=0;i<2;i++)if(!await worker.settleOne())break;
  await reconcileSettlementReceipts(env.SETTLEMENT_RESOURCE_ID!,env.SETTLEMENT_SIGNER_ADDRESS!);
});
const server=createServer((_req,res)=>{
  void releaseReadiness().then(body=>{
    res.statusCode=loop.ready()?200:503;res.setHeader("content-type","application/json");res.end(JSON.stringify(body));
  }).catch(()=>{res.statusCode=503;res.end('{"ready":false}');});
});
server.listen(env.PORT,"0.0.0.0");
let closing=false;
for(const signal of ["SIGTERM","SIGINT"] as const)process.on(signal,()=>{
  if(closing)return;closing=true;beginDraining();server.close();server.closeIdleConnections();
  const deadline=setTimeout(()=>process.exit(1),25000);deadline.unref();
  void loop.stop().finally(()=>dbPool.end()).finally(()=>{clearTimeout(deadline);process.exit(0);});
});
