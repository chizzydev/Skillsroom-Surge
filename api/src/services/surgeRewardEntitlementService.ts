import type { Queryable } from "../db/dbTypes.js";
import { surgeRewardEntitlementQueries } from "../db/queries/surgeRewardEntitlementQueries.js";
import type { SurgeParticipationQualification } from "../db/queries/surgeQualificationQueries.js";
import { realtimeEventService } from "./realtimeEventService.js";

export const surgeRewardEntitlementService = {
  ensureForQualification: async (
    qualification: SurgeParticipationQualification | null,
    actorUserId: string,
    db: Queryable
  ) => {
    if (!qualification || qualification.status !== "qualified") return null;
    const result = await surgeRewardEntitlementQueries.ensureForQualification(qualification.id, db);
    if (!result.entitlement || !result.created) return result.entitlement;

    await realtimeEventService.emitMatchRoomEvent(
      result.entitlement.match_room_id,
      {
        eventType: "surge.reward.entitlement.created",
        entityType: "surge_reward_entitlement",
        entityId: result.entitlement.id,
        actorUserId,
        payload: {
          qualification_id: result.entitlement.qualification_id,
          surge_offer_id: result.entitlement.surge_offer_id,
          recipient_user_id: result.entitlement.recipient_user_id,
          reference_reward_usd: result.entitlement.reference_reward_usd,
          coin_id: result.entitlement.coin_id,
          status: result.entitlement.status
        }
      },
      db
    );
    return result.entitlement;
  }
};
