import { dbPool } from "../config/db.js";
import type { Queryable } from "../db/dbTypes.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { challengeQueries } from "../db/queries/challengeQueries.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import { gameQueries } from "../db/queries/gameQueries.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import { surgeQueries } from "../db/queries/surgeQueries.js";
import { surgeQualificationQueries } from "../db/queries/surgeQualificationQueries.js";
import { surgeRewardEntitlementQueries } from "../db/queries/surgeRewardEntitlementQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import { AppError } from "../utils/AppError.js";
import { isProfileComplete } from "../utils/identity.js";
import { mobilePushNotificationService } from "./mobilePushNotificationService.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";
import { surgeIncentiveForCompletedDispatches, surgeRewardLabel } from "./surgeEscalationPolicy.js";

const OFFER_TTL_MS=5*60_000;
const MAX_DISPATCH_RECIPIENTS=5;

async function assertProfileReady(userId:string, db:Queryable) {
  const profile=await profileQueries.findProfileByUserId(userId,db);
  const primaryCount=await profileQueries.countPrimaryGameAccounts(userId,db);
  const complete=isProfileComplete({
    username:profile?.username,
    ageConfirmedAt:profile?.age_confirmed_at,
    primaryGameAccountCount:primaryCount
  });
  if(!complete) throw new AppError(
    "Complete your player profile and primary game account before using Ready Now.",
    409,"SURGE_PROFILE_INCOMPLETE"
  );
}
async function upsertActor(actor:AuthenticatedUser, db:Queryable) {
  await appUserQueries.upsert({id:actor.id,email:actor.email,role:actor.role,status:actor.status},db);
}

export const surgeService={
  setReady:async(actor:AuthenticatedUser,input:{gameSlug:string;platform:string;region:string;skillLevel:string;durationMinutes:number})=>{
    const client=await dbPool.connect();
    try{
      await client.query("BEGIN");
      await upsertActor(actor,client);
      await assertProfileReady(actor.id,client);
      await surgeQueries.expireStale(client);
      const game=await gameQueries.findBySlug(input.gameSlug,client);
      if(!game||game.status!=="active") throw new AppError("That game is not available for Ready Now.",404,"SURGE_GAME_NOT_AVAILABLE");
      const readyWindow=await surgeQueries.createReadyWindow({
        userId:actor.id,gameId:game.id,platform:input.platform,region:input.region,
        skillLevel:input.skillLevel,expiresAt:new Date(Date.now()+input.durationMinutes*60_000)
      },client);
      await client.query("COMMIT");
      return {ready_window:readyWindow};
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  },

  cancelReady:async(actor:AuthenticatedUser)=>{
    const cancelled=await surgeQueries.cancelReadyWindows(actor.id);
    return {cancelled_count:cancelled.length};
  },

  me:async(actor:AuthenticatedUser)=>{
    await surgeQueries.expireStale();
    const [readyWindow,offers,demands,qualifications,rewardEntitlements]=await Promise.all([
      surgeQueries.currentReadyWindow(actor.id),
      surgeQueries.listMyOffers(actor.id),
      surgeQueries.listMyDemands(actor.id),
      surgeQualificationQueries.listForUser(actor.id),
      surgeRewardEntitlementQueries.listForUser(actor.id)
    ]);
    return {ready_window:readyWindow,offers,demands,qualifications,reward_entitlements:rewardEntitlements};
  },

  dispatchChallenge:async(challengeId:string,actor:AuthenticatedUser)=>{
    const client=await dbPool.connect();
    let notificationsCreated=0;
    try{
      await client.query("BEGIN");
      await upsertActor(actor,client);
      await surgeQueries.expireStale(client);

      const challenge=await challengeQueries.findByIdForUpdate(challengeId,client);
      if(!challenge) throw new AppError("Challenge was not found.",404,"CHALLENGE_NOT_FOUND");
      if(challenge.creator_user_id!==actor.id) throw new AppError("Only the challenge creator can start a Surge dispatch.",403,"SURGE_DISPATCH_FORBIDDEN");
      if(challenge.status!=="open") throw new AppError("Only an open challenge can request an opponent.",409,"SURGE_CHALLENGE_NOT_OPEN");
      if(challenge.expires_at&&new Date(challenge.expires_at).getTime()<=Date.now()) throw new AppError("This challenge has expired.",409,"SURGE_CHALLENGE_EXPIRED");

      const room=await matchRoomQueries.findByIdForUpdate(challenge.match_room_id,client);
      if(!room) throw new AppError("Challenge room was not found.",404,"MATCH_ROOM_NOT_FOUND");
      if(room.status!=="open") throw new AppError("This room is no longer waiting for an opponent.",409,"SURGE_ROOM_NOT_OPEN");
      if(room.entry_amount_minor!==0) throw new AppError(
        "Surge incentives are platform-funded. The competitive room itself must remain zero-entry.",
        409,"SURGE_ZERO_ENTRY_REQUIRED"
      );

      // SURGE_E3A_ESCALATION_GUARD: never increase spend while a prior offer is still live.
      const existingDemand=await surgeQueries.findDemandByChallengeId(challenge.id,client);
      if(existingDemand?.status==="open"){
        const liveOffers=await surgeQueries.countLiveOffers(existingDemand.id,client);
        if(liveOffers>0) throw new AppError(
          "A Surge offer is still live. Wait for it to expire or be declined before escalating.",
          409,"SURGE_DISPATCH_STILL_LIVE"
        );
      }

      let demand=await surgeQueries.createOrRefreshDemand({
        challengeId:challenge.id,roomId:room.id,creatorUserId:actor.id,gameId:room.game_id,
        platform:challenge.platform,region:challenge.region,skillLevel:challenge.skill_level
      },client);
      if(demand.status==="matched") throw new AppError("This challenge has already been matched.",409,"SURGE_DEMAND_ALREADY_MATCHED");
      const incentive=surgeIncentiveForCompletedDispatches(demand.dispatch_count);

      const candidates=await surgeQueries.findCompatibleReadyWindows({
        creatorUserId:actor.id,gameId:room.game_id,platform:challenge.platform,region:challenge.region,
        skillLevel:challenge.skill_level,limit:MAX_DISPATCH_RECIPIENTS
      },client);

      const offers=[];
      for(const candidate of candidates){
        const offer=await surgeQueries.createOffer({
          demandId:demand.id,readyWindowId:candidate.id,recipientUserId:candidate.user_id,
          incentiveTier:incentive.incentiveTier,incentiveReferenceUsd:incentive.referenceUsd,dispatchMode:incentive.dispatchMode,
          expiresAt:new Date(Date.now()+OFFER_TTL_MS)
        },client);
        offers.push(offer);
        await communityQueries.createNotification({
          userId:candidate.user_id,actorUserId:actor.id,
          title:"Opponent needed now",
          body:incentive.referenceUsd
            ?`${room.title??"A Skillsroom challenge"} matches your Ready Now window. Surge reward: ${surgeRewardLabel(incentive.referenceUsd)} after qualified play.`
            :`${room.title??"A Skillsroom challenge"} matches your Ready Now window. No incentive needed yet.`,
          actionUrl:`/surge?offer=${offer.id}`,
          notificationType:"surge_match_offer",
          matchRoomId:room.id,
          metadata:{
            offer_id:offer.id,demand_id:demand.id,challenge_id:challenge.id,game_id:room.game_id,
            platform:challenge.platform,region:challenge.region,skill_level:challenge.skill_level,
            incentive_tier:incentive.incentiveTier,incentive_reference_usd:incentive.referenceUsd
          }
        },client);
        notificationsCreated+=1;
      }

      if(offers.length){
        demand=await surgeQueries.recordDispatchRound(demand.id,incentive.dispatchMode,client);
      }

      if(candidates.length){
        await realtimeEventService.emitForUsers({
          userIds:candidates.map((candidate)=>candidate.user_id),
          eventType:"surge.offer.delivered",entityType:"surge_demand",entityId:demand.id,
          matchRoomId:room.id,actorUserId:actor.id,
          payload:{challenge_id:challenge.id,offer_count:offers.length,incentive_tier:incentive.incentiveTier,incentive_reference_usd:incentive.referenceUsd,dispatch_mode:incentive.dispatchMode}
        },client);
      }

      await client.query("COMMIT");
      if(notificationsCreated>0) mobilePushNotificationService.kick();

      await securityEventService.record({
        event:"surge.dispatch.created",actor,message:"Competitive-liquidity dispatch created.",
        metadata:{
          surge_demand_id:demand.id,challenge_id:challenge.id,match_room_id:room.id,
          recipient_count:offers.length,incentive_tier:incentive.incentiveTier,incentive_reference_usd:incentive.referenceUsd,dispatch_mode:incentive.dispatchMode
        }
      });

      return {
        demand,offers,candidate_count:candidates.length,dispatch_mode:incentive.dispatchMode,
        incentive_tier:incentive.incentiveTier,incentive_reference_usd:incentive.referenceUsd
      };
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  },

  viewOffer:async(offerId:string,actor:AuthenticatedUser)=>{
    await surgeQueries.expireStale();
    const offer=await surgeQueries.markOfferViewed(offerId,actor.id);
    if(!offer) throw new AppError("This Surge offer is no longer available.",409,"SURGE_OFFER_NOT_AVAILABLE");
    return {offer};
  },

  rejectOffer:async(offerId:string,actor:AuthenticatedUser)=>{
    await surgeQueries.expireStale();
    const offer=await surgeQueries.rejectOffer(offerId,actor.id);
    if(!offer) throw new AppError("This Surge offer is no longer available.",409,"SURGE_OFFER_NOT_AVAILABLE");
    return {offer};
  },

  acceptOffer:async(offerId:string,actor:AuthenticatedUser)=>{
    const client=await dbPool.connect();
    try{
      await client.query("BEGIN");
      await upsertActor(actor,client);
      await assertProfileReady(actor.id,client);
      await surgeQueries.expireStale(client);

      const offer=await surgeQueries.findOfferForUpdate(offerId,client);
      if(!offer) throw new AppError("Surge offer was not found.",404,"SURGE_OFFER_NOT_FOUND");
      if(offer.recipient_user_id!==actor.id) throw new AppError("This Surge offer belongs to another player.",403,"SURGE_OFFER_FORBIDDEN");
      if(!["delivered","viewed"].includes(offer.status)) throw new AppError("This Surge offer is no longer available.",409,"SURGE_OFFER_NOT_AVAILABLE");
      if(new Date(offer.expires_at).getTime()<=Date.now()) throw new AppError("This Surge offer has expired.",409,"SURGE_OFFER_EXPIRED");
      if(offer.demand_status!=="open") throw new AppError("Another player already filled this demand.",409,"SURGE_DEMAND_ALREADY_MATCHED");

      const challenge=await challengeQueries.findByIdForUpdate(offer.match_challenge_id,client);
      if(!challenge) throw new AppError("Challenge was not found.",404,"CHALLENGE_NOT_FOUND");
      if(challenge.creator_user_id===actor.id) throw new AppError("You cannot accept your own challenge.",409,"CHALLENGE_CREATOR_CANNOT_ACCEPT");
      if(challenge.status!=="open") throw new AppError("Another player already took this challenge.",409,"CHALLENGE_NOT_OPEN");
      if(challenge.expires_at&&new Date(challenge.expires_at).getTime()<=Date.now()) throw new AppError("This challenge has expired.",409,"CHALLENGE_EXPIRED");

      const room=await matchRoomQueries.findByIdForUpdate(challenge.match_room_id,client);
      if(!room) throw new AppError("Challenge room was not found.",404,"MATCH_ROOM_NOT_FOUND");
      if(room.status!=="open") throw new AppError("This room is no longer open.",409,"MATCH_ROOM_NOT_JOINABLE");
      if(room.entry_amount_minor!==0) throw new AppError("Surge accepts only zero-entry competitive matches; incentives are separate from entry fees.",409,"SURGE_ZERO_ENTRY_REQUIRED");
      if(room.expires_at&&new Date(room.expires_at).getTime()<=Date.now()) throw new AppError("This room has expired.",409,"MATCH_ROOM_EXPIRED");

      const existing=await matchRoomQueries.findParticipant(room.id,actor.id,client);
      if(existing?.participant_status==="joined") throw new AppError("You are already in this room.",409,"SURGE_ALREADY_JOINED");
      const joinedCount=await matchRoomQueries.countJoinedParticipants(room.id,client);
      if(joinedCount>=room.max_participants) throw new AppError("Another player already filled this match.",409,"SURGE_ROOM_FULL");

      const participant=await matchRoomQueries.createParticipant({
        matchRoomId:room.id,userId:actor.id,slot:"player_b",fundingStatus:"approved",
        metadata:{
          accepted_challenge:true,challenge_id:challenge.id,surge_offer_id:offer.id,
          surge_demand_id:offer.demand_id,funding_mode:"not_required"
        }
      },client);

      await client.query(`UPDATE match_participants
        SET funding_status='approved',metadata=metadata||'{"surge_free_match":true}'::jsonb
        WHERE match_room_id=$1 AND participant_status='joined'`,[room.id]);

      const updatedRoom=await matchRoomQueries.updateStatus(room.id,"funded",client);
      const acceptedChallenge=await challengeQueries.markAccepted(challenge.id,actor.id,client);
      const acceptedOffer=await surgeQueries.completeAcceptance({
        offerId:offer.id,demandId:offer.demand_id,readyWindowId:offer.ready_window_id,userId:actor.id
      },client);

      await matchRoomQueries.createStateEvent({
        matchRoomId:room.id,fromStatus:room.status,toStatus:"funded",actorUserId:actor.id,
        reason:"surge_free_match_formed",
        metadata:{
          participant_id:participant.id,challenge_id:challenge.id,surge_offer_id:offer.id,
          surge_demand_id:offer.demand_id,funding_mode:"not_required"
        }
      },client);

      await realtimeEventService.emitMatchRoomEvent(room.id,{
        eventType:"surge.match.formed",entityType:"surge_demand",entityId:offer.demand_id,
        actorUserId:actor.id,
        payload:{
          challenge_id:challenge.id,participant_id:participant.id,room_code:room.room_code,
          status:updatedRoom.status,incentive_tier:offer.incentive_tier,incentive_reference_usd:offer.incentive_reference_usd
        }
      },client);

      await communityQueries.createNotification({
        userId:challenge.creator_user_id,actorUserId:actor.id,title:"Opponent found",
        body:"Your Ready Now dispatch found a qualified player.",
        actionUrl:`/matches/${room.id}`,notificationType:"surge_opponent_found",matchRoomId:room.id,
        metadata:{
          surge_demand_id:offer.demand_id,surge_offer_id:offer.id,challenge_id:challenge.id,
          opponent_user_id:actor.id
        }
      },client);

      await client.query("COMMIT");
      mobilePushNotificationService.kick();

      await securityEventService.record({
        event:"surge.offer.accepted",actor,message:"Surge offer accepted and free match formed.",
        metadata:{
          surge_offer_id:offer.id,surge_demand_id:offer.demand_id,
          challenge_id:challenge.id,match_room_id:room.id,
          incentive_tier:offer.incentive_tier,incentive_reference_usd:offer.incentive_reference_usd
        }
      });

      return {
        offer:acceptedOffer,challenge:acceptedChallenge,room:updatedRoom,participant,
        opponent_found:true,funding_mode:"not_required" as const
      };
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  }
};
