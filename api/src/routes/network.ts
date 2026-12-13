import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/requireAuth.js";
import { sensitiveMutationLimiter } from "../middleware/rateLimiter.js";
import { validateRequest } from "../middleware/validateRequest.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ok } from "../utils/apiResponse.js";
import { campaignService } from "../services/network/campaignService.js";
import { eventRescueService } from "../services/network/eventRescueService.js";
import {
  projectionService,
  requireNetworkOperator,
} from "../services/network/projectionService.js";
import { chainReceiptService } from "../services/network/chainReceiptService.js";
import { surgeRewardPayoutService } from "../services/surgeRewardPayoutService.js";
import { networkTrustService } from "../services/network/trustService.js";
import { requireCampaignAuthority } from "../services/network/networkDb.js";
import { dbPool } from "../config/db.js";
import { campaignSettlementService } from "../services/network/campaignSettlementService.js";
import { settlementEnvelope } from "../services/network/campaignSettlementPolicy.js";
import { requireAdminStepUp } from "../middleware/requireAdminStepUp.js";

export const networkRouter = Router();
networkRouter.use(requireAuth);
networkRouter.get('/settlement/status',asyncHandler(async(req,res)=>{
  res.json(ok(await campaignSettlementService.statusForUser(req.authUser!.id)));
}));
networkRouter.get('/operator/settlement',asyncHandler(async(req,res)=>{
  await requireNetworkOperator(req.authUser!);
  const identity=(await dbPool.query('SELECT resource_id FROM network_settlement_runtime_identity WHERE singleton')).rows[0];
  const controls=(await dbPool.query('SELECT enabled,revision,updated_at FROM network_settlement_controls WHERE singleton')).rows[0];
  const treasuries=(await dbPool.query('SELECT * FROM network_settlement_treasuries ORDER BY created_at DESC LIMIT 50')).rows;
  const policies=(await dbPool.query('SELECT * FROM network_campaign_settlement_policies ORDER BY created_at DESC LIMIT 100')).rows;
  res.json(ok({database_id:identity.resource_id,controls,treasuries,policies}));
}));
networkRouter.post('/operator/settlement/treasuries',sensitiveMutationLimiter,requireAdminStepUp,
  validateRequest({body:z.object({resourceId:z.string().uuid(),address:z.string().min(32).max(44),allowanceLamports:z.number().int().min(1).max(200000000),maxSettlements:z.number().int().min(1).max(20),maxFundingLamports:z.number().int().min(1).max(250000000)}).strict()}),
  asyncHandler(async(req,res)=>{res.json(ok(await campaignSettlementService.registerTreasury(req.body,req.authUser!)));}));
networkRouter.post('/operator/settlement/campaigns/:id',sensitiveMutationLimiter,requireAdminStepUp,
  validateRequest({params:z.object({id:z.string().uuid()}),body:z.object({treasuryId:z.string().uuid(),policy:settlementEnvelope}).strict()}),
  asyncHandler(async(req,res)=>{res.json(ok(await campaignSettlementService.configure(String(req.params.id),req.body.treasuryId,req.body.policy,req.authUser!)));}));
networkRouter.post('/operator/settlement/control',sensitiveMutationLimiter,requireAdminStepUp,
  validateRequest({body:z.object({target:z.enum(['global','campaign','treasury']),id:z.string().min(1).max(64),enabled:z.boolean()}).strict()}),
  asyncHandler(async(req,res)=>{res.json(ok(await campaignSettlementService.govern(req.body.target,req.body.id,req.body.enabled,req.authUser!)));}));
networkRouter.get('/push/status',asyncHandler(async(req,res)=>{
  const deliveries=(await dbPool.query("SELECT id,notification_id,state,error_code,created_at,receipt_checked_at FROM mobile_push_deliveries WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20",[req.authUser!.id])).rows;
  const events=(await dbPool.query("SELECT notification_id,event,installation_id,observed_at FROM mobile_push_device_events WHERE user_id=$1 ORDER BY observed_at DESC LIMIT 20",[req.authUser!.id])).rows;
  res.json(ok({deliveries,events,provider_receipt_means:'FCM handoff; device presentation is separate'}));
}));
networkRouter.post('/push/events',sensitiveMutationLimiter,validateRequest({body:z.object({notificationId:z.string().uuid(),installationId:z.string().min(6).max(200),event:z.enum(['received','opened'])}).strict()}),asyncHandler(async(req,res)=>{
  const inserted=await dbPool.query(`INSERT INTO mobile_push_device_events(notification_id,user_id,installation_id,event)
   SELECT n.id,n.user_id,$3,$4 FROM user_notifications n WHERE n.id=$1 AND n.user_id=$2 AND EXISTS(SELECT 1 FROM mobile_push_devices d WHERE d.user_id=$2 AND d.installation_id=$3 AND d.enabled)
   ON CONFLICT(notification_id,user_id,installation_id,event) DO NOTHING RETURNING id`,[req.body.notificationId,req.authUser!.id,req.body.installationId,req.body.event]);
  res.json(ok({recorded:Boolean(inserted.rowCount)}));
}));
networkRouter.get("/status", asyncHandler(async (_req,res) => {
  res.json(ok(await projectionService.playerStatus()));
}));
networkRouter.get("/activity", asyncHandler(async (req,res) => {
  res.json(ok(await projectionService.activity(req.authUser!)));
}));
networkRouter.get(
  "/operator/audit/:type/:id",
  validateRequest({
    params: z.object({
      type: z.string().min(2).max(80),
      id: z.string().min(1).max(96),
    }),
    query: z.object({
      after: z
        .string()
        .regex(/^\d{1,18}$/)
        .default("0"),
    }),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await projectionService.audit(
          String(req.params.type),
          String(req.params.id),
          String(req.query.after ?? "0"),
          req.authUser!,
        ),
      ),
    );
  }),
);
networkRouter.get(
  "/radar",
  asyncHandler(async (_req, res) => {
    res.json(ok(await projectionService.radar()));
  }),
);
networkRouter.get(
  "/operator",
  asyncHandler(async (req, res) => {
    res.json(ok(await projectionService.operator(req.authUser!)));
  }),
);
networkRouter.post(
  "/operator/findings/:id/review",
  sensitiveMutationLimiter,
  validateRequest({
    params: z.object({ id: z.string().uuid() }),
    body: z
      .object({
        decision: z.enum(["allow", "deny"]),
        reason: z.string().min(10).max(2000),
        requestKey: z.string().min(8).max(160),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await networkTrustService.review(
          String(req.params.id),
          req.body.decision,
          req.body.reason,
          req.body.requestKey,
          req.authUser!,
        ),
      ),
    );
  }),
);
networkRouter.post(
  "/operator/entitlements/:id/reconcile",
  sensitiveMutationLimiter,
  validateRequest({ params: z.object({ id: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    await requireNetworkOperator(req.authUser!);
    const e = (
      await dbPool.query(
        "SELECT recipient_user_id FROM surge_reward_entitlements WHERE id=$1",
        [req.params.id],
      )
    ).rows[0];
    if (e)
      await surgeRewardPayoutService.reconcileEntitlement(
        String(req.params.id),
        { id: e.recipient_user_id, role: "player", status: "active" },
      );
    res.json(
      ok(
        await chainReceiptService.observe(String(req.params.id), req.authUser!),
      ),
    );
  }),
);
networkRouter.get(
  "/shortages/:id",
  validateRequest({ params: z.object({ id: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await projectionService.shortage(String(req.params.id), req.authUser!),
      ),
    );
  }),
);
networkRouter.get(
  "/shortages/:id/receipt",
  validateRequest({ params: z.object({ id: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(await projectionService.receipt(String(req.params.id), req.authUser!)),
    );
  }),
);
networkRouter.post(
  "/campaigns",
  sensitiveMutationLimiter,
  validateRequest({
    body: z
      .object({
        name: z.string().min(3).max(120),
        gameId: z.string().uuid(),
        platform: z.string().min(2).max(40),
        region: z.string().min(2).max(80),
        skillLevel: z.enum([
          "beginner",
          "casual",
          "competitive",
          "expert",
          "any",
        ]),
        startsAt: z.string().datetime(),
        endsAt: z.string().datetime(),
        budgetMicrousd: z.number().int().positive().safe(),
        maximumMicrousd: z.union([
          z.literal(0),
          z.literal(500000),
          z.literal(1000000),
          z.literal(2000000),
        ]),
        concurrency: z.number().int().min(1).max(100),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(ok(await campaignService.create(req.body, req.authUser!)));
  }),
);
networkRouter.post(
  "/campaigns/:id/state",
  sensitiveMutationLimiter,
  validateRequest({
    params: z.object({ id: z.string().uuid() }),
    body: z
      .object({
        state: z.enum(["scheduled", "active", "paused", "ended", "cancelled"]),
        requestKey: z.string().min(8).max(160),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await campaignService.transition(
          String(req.params.id),
          req.body.state,
          req.authUser!,
          req.body.requestKey,
        ),
      ),
    );
  }),
);
networkRouter.post(
  "/campaigns/:id/shortages",
  sensitiveMutationLimiter,
  validateRequest({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ challengeId: z.string().uuid() }).strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await campaignService.detect(
          String(req.params.id),
          req.body.challengeId,
          req.authUser!,
        ),
      ),
    );
  }),
);
networkRouter.post(
  "/shortages/:id/dispatch",
  sensitiveMutationLimiter,
  validateRequest({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ requestKey: z.string().min(8).max(160) }).strict(),
  }),
  asyncHandler(async (req, res) => {
    const s = (
      await dbPool.query(
        "SELECT campaign_id FROM network_shortages WHERE id=$1",
        [req.params.id],
      )
    ).rows[0];
    await requireCampaignAuthority(s?.campaign_id, req.authUser!, dbPool);
    res.json(
      ok(
        await campaignService.dispatch(
          String(req.params.id),
          req.body.requestKey,
          req.authUser!,
        ),
      ),
    );
  }),
);
networkRouter.post(
  "/events/:id/rescue",
  sensitiveMutationLimiter,
  validateRequest({
    params: z.object({ id: z.string().uuid() }),
    body: z
      .object({
        campaignId: z.string().uuid(),
        sideIndex: z.union([z.literal(1), z.literal(2)]).default(2),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await eventRescueService.open(
          String(req.params.id),
          req.body.campaignId,
          req.authUser!,
          req.body.sideIndex,
        ),
      ),
    );
  }),
);
networkRouter.post(
  "/vacancies/:id/return",
  sensitiveMutationLimiter,
  validateRequest({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ version: z.number().int().positive() }).strict(),
  }),
  asyncHandler(async (req, res) => {
    res.json(
      ok(
        await eventRescueService.originalReturn(
          String(req.params.id),
          req.body.version,
          req.authUser!,
        ),
      ),
    );
  }),
);
