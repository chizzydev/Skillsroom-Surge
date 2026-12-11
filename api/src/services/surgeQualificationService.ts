import type { Queryable } from "../db/dbTypes.js";
import { surgeQualificationQueries, type SurgeParticipationQualification } from "../db/queries/surgeQualificationQueries.js";
import type { ResultReviewDecision } from "../types/domain.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { surgeQualificationOutcomeForReviewDecision } from "./surgeQualificationPolicy.js";
import { surgeRewardEntitlementService } from "./surgeRewardEntitlementService.js";
import { networkTrustService } from "./network/trustService.js";

async function emitQualificationEvent(
  qualification: SurgeParticipationQualification | null,
  eventType: string,
  actorUserId: string,
  db: Queryable
) {
  if (!qualification) return;
  await realtimeEventService.emitMatchRoomEvent(
    qualification.match_room_id,
    {
      eventType,
      entityType: "surge_participation_qualification",
      entityId: qualification.id,
      actorUserId,
      payload: {
        surge_offer_id: qualification.surge_offer_id,
        surge_demand_id: qualification.surge_demand_id,
        result_claim_id: qualification.result_claim_id,
        recipient_user_id: qualification.recipient_user_id,
        status: qualification.status,
        qualification_source: qualification.qualification_source
      }
    },
    db
  );
}

export const surgeQualificationService = {
  ensurePendingForClaim: async (
    input: { matchRoomId: string; resultClaimId: string; actorUserId: string },
    db: Queryable
  ) => {
    const qualification = await surgeQualificationQueries.ensurePendingForClaim(input, db);
    await emitQualificationEvent(qualification, "surge.participation.pending", input.actorUserId, db);
    return qualification;
  },

  applyOpponentResponse: async (
    input: {
      resultClaimId: string;
      response: "agree" | "dispute";
      actorUserId: string;
    },
    db: Queryable
  ) => {
    if (input.response === "agree") {
      const claim=(await db.query("SELECT match_room_id,claimant_user_id FROM match_result_claims WHERE id=$1",[input.resultClaimId])).rows[0];
      if(claim)await networkTrustService.inspectClaim(claim.match_room_id,input.resultClaimId,claim.claimant_user_id,db);
      const held=(await db.query(`SELECT 1 FROM room_moderation_holds h JOIN surge_demands d ON d.match_room_id=h.match_room_id JOIN network_shortages s ON s.demand_id=d.id
        WHERE h.match_room_id=$1 AND h.status='active'`,[claim?.match_room_id])).rowCount;
      if(held){
        const blocked=await surgeQualificationQueries.markBlocked({resultClaimId:input.resultClaimId,actorUserId:input.actorUserId},db);
        await emitQualificationEvent(blocked,"surge.participation.blocked",input.actorUserId,db);
        return blocked;
      }
      const qualification = await surgeQualificationQueries.markQualified(
        {
          resultClaimId: input.resultClaimId,
          source: "opponent_agreement",
          actorUserId: input.actorUserId
        },
        db
      );
      await emitQualificationEvent(qualification, "surge.participation.qualified", input.actorUserId, db);
      // SURGE_E3A_ENTITLEMENT_ON_AGREEMENT: paid + qualified creates exactly one entitlement.
      await surgeRewardEntitlementService.ensureForQualification(qualification, input.actorUserId, db);
      return qualification;
    }

    const qualification = await surgeQualificationQueries.markBlocked(
      { resultClaimId: input.resultClaimId, actorUserId: input.actorUserId },
      db
    );
    await emitQualificationEvent(qualification, "surge.participation.blocked", input.actorUserId, db);
    return qualification;
  },

  applyReviewDecision: async (
    input: { resultClaimId: string; decision: ResultReviewDecision; actorUserId: string },
    db: Queryable
  ) => {
    const outcome = surgeQualificationOutcomeForReviewDecision(input.decision);
    if (!outcome) return null;

    if (outcome === "qualified") {
      const qualification = await surgeQualificationQueries.markQualified(
        {
          resultClaimId: input.resultClaimId,
          source: "adjudication",
          actorUserId: input.actorUserId
        },
        db
      );
      await emitQualificationEvent(qualification, "surge.participation.qualified", input.actorUserId, db);
      // SURGE_E3A_ENTITLEMENT_ON_ADJUDICATION: adjudicated qualification follows the same economic law.
      await surgeRewardEntitlementService.ensureForQualification(qualification, input.actorUserId, db);
      return qualification;
    }

    if (outcome === "blocked") {
      const qualification = await surgeQualificationQueries.markBlocked(
        { resultClaimId: input.resultClaimId, actorUserId: input.actorUserId },
        db
      );
      await emitQualificationEvent(qualification, "surge.participation.blocked", input.actorUserId, db);
      return qualification;
    }

    const qualification = await surgeQualificationQueries.markRevoked(
      {
        resultClaimId: input.resultClaimId,
        source: input.decision === "void_match" ? "match_voided" : "result_rejected",
        actorUserId: input.actorUserId
      },
      db
    );
    await emitQualificationEvent(qualification, "surge.participation.revoked", input.actorUserId, db);
    return qualification;
  }
};
