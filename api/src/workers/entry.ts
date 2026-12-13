import { createServer } from "node:http";
import { env } from "../config/env.js";
import { dbPool } from "../config/db.js";
import { networkCoordinator } from "../services/network/networkCoordinator.js";
import { marketTreasuryService } from "../services/network/marketTreasuryService.js";
import { mobilePushNotificationService } from "../services/mobilePushNotificationService.js";
import { internalJobService } from "../services/internalJobService.js";
import { surgeRewardPayoutService } from "../services/surgeRewardPayoutService.js";
import { processDueChatAnnouncements } from "../services/communityMessagingService.js";
import {
  releaseReadiness,
  beginDraining,
} from "../services/releaseOperations.js";
import { managedLoop } from "./managedLoop.js";
import { campaignSettlementService } from "../services/network/campaignSettlementService.js";
if (env.SERVICE_ROLE !== "worker")
  throw new Error("WORKER_ENTRY_REQUIRES_WORKER_ROLE");
const roles: Record<
  string,
  { interval: number; work: (id: string) => Promise<unknown> }
> = {
  notifications: {
    interval: 5000,
    work: () => mobilePushNotificationService.processPending(),
  },
  dispatch: { interval: 5000, work: (id) => networkCoordinator.tick(id) },
  market: {
    interval: 30000,
    work: async () => {
      const results = await Promise.allSettled([
        marketTreasuryService.ingest(),
        marketTreasuryService.observeTreasury(),
        (async()=>{
          const treasuries=(await dbPool.query("SELECT address FROM network_settlement_treasuries WHERE enabled")).rows;
          for(const treasury of treasuries)await marketTreasuryService.observeTreasury(treasury.address);
        })(),
      ]);
      if (results.some((r) => r.status === "rejected"))
        throw new Error("MARKET_OR_TREASURY_UNAVAILABLE");
    },
  },
  reconciliation: {
    interval: 30000,
    work: async () =>
      env.SURGE_RECONCILIATION_ENABLED
        ? surgeRewardPayoutService.reconcilePending(20)
        : undefined,
  },
  jobs: { interval: 5000, work: async () => {
    const result=await internalJobService.processDue(25);
    await campaignSettlementService.enqueue();
    for(let i=0;i<2;i++)if(!await campaignSettlementService.prepareOne())break;
    await dbPool.query("DELETE FROM release_rate_limits WHERE ctid IN (SELECT ctid FROM release_rate_limits WHERE expires_at<clock_timestamp()-INTERVAL '1 hour' LIMIT 1000)");
    await dbPool.query("DELETE FROM release_worker_heartbeats WHERE last_seen_at<clock_timestamp()-INTERVAL '7 days'");
    return result;
  } },
  scheduler: { interval: 60000, work: () => processDueChatAnnouncements() },
};
const selected = [
  ...new Set(
    env.WORKER_ROLES.split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
if (!selected.length || selected.some((role) => !roles[role]))
  throw new Error("INVALID_WORKER_ROLES");
const loops = selected.map((role) =>
  managedLoop(role, roles[role]!.interval, roles[role]!.work),
);
const server = createServer((_req, res) => {
  void releaseReadiness()
    .then((body) => {
      if(loops.some(loop=>!loop.ready())){res.statusCode=503;res.end('{"ready":false}');return;}
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    })
    .catch(() => {
      res.statusCode = 503;
      res.end('{"ready":false}');
    });
});
server.listen(env.PORT, "0.0.0.0");
let closing = false;
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    beginDraining();
    const deadline = setTimeout(() => process.exit(1), 25000);
    deadline.unref();
    server.close();
    server.closeIdleConnections();
    void Promise.all(loops.map((loop) => loop.stop()))
      .finally(() => dbPool.end())
      .finally(() => {
        clearTimeout(deadline);
        process.exit(0);
      });
  });
