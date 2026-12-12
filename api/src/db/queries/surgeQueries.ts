import { dbPool } from "../../config/db.js";
import type { Queryable } from "../dbTypes.js";

export type SurgeReadyWindow = {
  id:string; user_id:string; game_id:string; platform:string; region:string; skill_level:string;
  status:"ready"|"matched"|"expired"|"cancelled"; starts_at:string; expires_at:string;
  matched_at:string|null; cancelled_at:string|null; metadata:Record<string,unknown>;
  created_at:string; updated_at:string;
};
export type SurgeDemand = {
  id:string; match_challenge_id:string; match_room_id:string; creator_user_id:string; game_id:string;
  platform:string; region:string; skill_level:string; status:"open"|"matched"|"expired"|"cancelled";
  dispatch_mode:"targeted_unpaid"|"match_boost"|"surge"|"final_call"; dispatch_count:number; opened_at:string;
  last_dispatched_at:string|null; matched_at:string|null; matched_by_user_id:string|null;
  metadata:Record<string,unknown>; created_at:string; updated_at:string;
};
export type SurgeOffer = {
  id:string; demand_id:string; ready_window_id:string|null; recipient_user_id:string;
  status:"created"|"delivered"|"viewed"|"accepted"|"rejected"|"expired"|"superseded";
  incentive_tier:"normal"|"match_boost"|"surge"|"final_call"; incentive_reference_usd:string|null;
  created_at:string; delivered_at:string|null; viewed_at:string|null; accepted_at:string|null;
  rejected_at:string|null; expired_at:string|null; expires_at:string; metadata:Record<string,unknown>;
  updated_at:string;
};
export type SurgeReadyCandidate = SurgeReadyWindow & {
  username:string|null; display_name:string|null; compatibility_score:number;
};
export type SurgeOfferCard = SurgeOffer & {
  match_room_id:string; match_challenge_id:string; demand_status:SurgeDemand["status"];
  creator_user_id:string; creator_username:string|null; creator_display_name:string|null;
  game_slug:string|null; game_name:string|null; title:string|null; room_code:string;
  platform:string; region:string; skill_level:string;
};
export type SurgeDemandCard = SurgeDemand & {
  game_slug:string|null; game_name:string|null; title:string|null; room_code:string;
  offer_count:number; live_offer_count:number;
};

export const surgeQueries = {
  expireStale: async (db:Queryable=dbPool) => {
    await db.query(`UPDATE surge_ready_windows SET status='expired',updated_at=NOW()
      WHERE status='ready' AND expires_at<=NOW()`);
    await db.query(`UPDATE surge_offers SET status='expired',expired_at=COALESCE(expired_at,NOW()),updated_at=NOW()
      WHERE status IN ('created','delivered','viewed') AND expires_at<=NOW()`);
  },

  createReadyWindow: async (input:{userId:string;gameId:string;platform:string;region:string;skillLevel:string;expiresAt:Date}, db:Queryable=dbPool):Promise<SurgeReadyWindow> => {
    await db.query(`UPDATE surge_ready_windows SET status='cancelled',cancelled_at=NOW(),updated_at=NOW()
      WHERE user_id=$1 AND game_id=$2 AND status='ready'`,[input.userId,input.gameId]);
    const result=await db.query<SurgeReadyWindow>(`INSERT INTO surge_ready_windows
      (user_id,game_id,platform,region,skill_level,expires_at,metadata)
      VALUES($1,$2,$3,$4,$5,$6,'{"source":"explicit_ready_now"}'::jsonb) RETURNING *`,
      [input.userId,input.gameId,input.platform,input.region,input.skillLevel,input.expiresAt]);
    const row=result.rows[0]; if(!row) throw new Error("Surge ready window creation failed."); return row;
  },

  cancelReadyWindows: async (userId:string, db:Queryable=dbPool) => {
    const result=await db.query<SurgeReadyWindow>(`UPDATE surge_ready_windows
      SET status='cancelled',cancelled_at=NOW(),updated_at=NOW()
      WHERE user_id=$1 AND status='ready' RETURNING *`,[userId]);
    return result.rows;
  },

  currentReadyWindow: async (userId:string, db:Queryable=dbPool):Promise<SurgeReadyWindow|null> => {
    const result=await db.query<SurgeReadyWindow>(`SELECT * FROM surge_ready_windows
      WHERE user_id=$1 AND status='ready' AND expires_at>NOW()
      ORDER BY updated_at DESC LIMIT 1`,[userId]);
    return result.rows[0]??null;
  },

  createOrRefreshDemand: async (input:{challengeId:string;roomId:string;creatorUserId:string;gameId:string;platform:string;region:string;skillLevel:string}, db:Queryable=dbPool):Promise<SurgeDemand> => {
    const result=await db.query<SurgeDemand>(`INSERT INTO surge_demands
      (match_challenge_id,match_room_id,creator_user_id,game_id,platform,region,skill_level,status,dispatch_mode,last_dispatched_at,metadata)
      VALUES($1,$2,$3,$4,$5,$6,$7,'open','targeted_unpaid',NOW(),'{"e1":true}'::jsonb)
      ON CONFLICT(match_challenge_id) DO UPDATE SET
        status=CASE WHEN surge_demands.status='matched' THEN surge_demands.status ELSE 'open' END,
        last_dispatched_at=NOW(),updated_at=NOW()
      RETURNING *`,
      [input.challengeId,input.roomId,input.creatorUserId,input.gameId,input.platform,input.region,input.skillLevel]);
    const row=result.rows[0]; if(!row) throw new Error("Surge demand creation failed."); return row;
  },

  // SURGE_E3A_ESCALATION_STATE: only completed offer rounds advance the paid ladder.
  findDemandByChallengeId: async (challengeId:string, db:Queryable=dbPool):Promise<SurgeDemand|null> => {
    const result=await db.query<SurgeDemand>(`SELECT * FROM surge_demands WHERE match_challenge_id=$1 LIMIT 1`,[challengeId]);
    return result.rows[0]??null;
  },

  countLiveOffers: async (demandId:string, db:Queryable=dbPool):Promise<number> => {
    const result=await db.query<{count:number}>(`SELECT COUNT(*)::int AS count FROM surge_offers
      WHERE demand_id=$1 AND status IN ('created','delivered','viewed') AND expires_at>NOW()`,[demandId]);
    return result.rows[0]?.count??0;
  },

  recordDispatchRound: async (demandId:string, dispatchMode:SurgeDemand["dispatch_mode"], db:Queryable):Promise<SurgeDemand> => {
    const result=await db.query<SurgeDemand>(`UPDATE surge_demands
      SET dispatch_count=dispatch_count+1,dispatch_mode=$2,last_dispatched_at=NOW(),updated_at=NOW()
      WHERE id=$1 RETURNING *`,[demandId,dispatchMode]);
    const row=result.rows[0]; if(!row) throw new Error("Surge dispatch round update failed."); return row;
  },

  findCompatibleReadyWindows: async (input:{creatorUserId:string;gameId:string;platform:string;region:string;skillLevel:string;limit:number}, db:Queryable=dbPool):Promise<SurgeReadyCandidate[]> => {
    const result=await db.query<SurgeReadyCandidate>(`SELECT rw.*,pp.username,pp.display_name,
      (CASE WHEN LOWER(rw.platform)=LOWER($3) THEN 4 ELSE 0 END
       + CASE WHEN LOWER(rw.region)=LOWER($4) THEN 3 ELSE 0 END
       + CASE WHEN LOWER(rw.skill_level)=LOWER($5) THEN 2 ELSE 0 END)::int AS compatibility_score
      FROM surge_ready_windows rw
      LEFT JOIN player_profiles pp ON pp.user_id=rw.user_id
      WHERE rw.status='ready' AND rw.starts_at<=NOW() AND rw.expires_at>NOW() AND rw.user_id<>$1 AND rw.game_id=$2
        AND EXISTS(SELECT 1 FROM app_users u WHERE u.id=rw.user_id AND u.status='active' AND u.moderation_status NOT IN ('restricted','suspended','banned'))
        AND pp.age_confirmed_at IS NOT NULL
        AND EXISTS(SELECT 1 FROM user_game_accounts a WHERE a.user_id=rw.user_id AND a.game_id=rw.game_id AND a.is_primary)
        AND NOT EXISTS(SELECT 1 FROM match_participants p JOIN match_rooms busy ON busy.id=p.match_room_id WHERE p.user_id=rw.user_id AND p.participant_status='joined' AND busy.status IN ('awaiting_funding','funding_review','funded','active','awaiting_results','under_review','disputed','settlement_pending'))
        AND (LOWER(rw.platform)=LOWER($3) OR LOWER(rw.platform)='cross-play' OR LOWER($3)='cross-play')
        AND (LOWER(rw.region)=LOWER($4) OR LOWER(rw.region)='any region' OR LOWER($4)='any region')
        AND (LOWER(rw.skill_level)=LOWER($5) OR LOWER(rw.skill_level)='any' OR LOWER($5)='any')
      ORDER BY compatibility_score DESC,rw.updated_at DESC LIMIT $6`,
      [input.creatorUserId,input.gameId,input.platform,input.region,input.skillLevel,Math.min(Math.max(input.limit,1),12)]);
    return result.rows;
  },

  // SURGE_E3A_PAID_OFFER: reward amount is server policy, never caller-supplied.
  createOffer: async (input:{
    demandId:string;readyWindowId:string;recipientUserId:string;expiresAt:Date;
    incentiveTier:SurgeOffer["incentive_tier"];incentiveReferenceUsd:number|null;dispatchMode:SurgeDemand["dispatch_mode"];
  }, db:Queryable=dbPool):Promise<SurgeOffer> => {
    const result=await db.query<SurgeOffer>(`INSERT INTO surge_offers
      (demand_id,ready_window_id,recipient_user_id,status,incentive_tier,incentive_reference_usd,expires_at,delivered_at,metadata)
      VALUES($1::uuid,$2::uuid,$3::text,'delivered',$4::text,$5::numeric,$6::timestamptz,NOW(),jsonb_build_object('dispatch',$7::text,'reference_reward_usd',$5::numeric))
      ON CONFLICT(demand_id,recipient_user_id) WHERE network_round_id IS NULL DO UPDATE SET
        ready_window_id=EXCLUDED.ready_window_id,
        status=CASE WHEN surge_offers.status='accepted' THEN surge_offers.status ELSE 'delivered' END,
        incentive_tier=CASE WHEN surge_offers.status='accepted' THEN surge_offers.incentive_tier ELSE EXCLUDED.incentive_tier END,
        incentive_reference_usd=CASE WHEN surge_offers.status='accepted' THEN surge_offers.incentive_reference_usd ELSE EXCLUDED.incentive_reference_usd END,
        expires_at=CASE WHEN surge_offers.status='accepted' THEN surge_offers.expires_at ELSE EXCLUDED.expires_at END,
        delivered_at=CASE WHEN surge_offers.status='accepted' THEN surge_offers.delivered_at ELSE NOW() END,
        rejected_at=CASE WHEN surge_offers.status='accepted' THEN surge_offers.rejected_at ELSE NULL END,
        expired_at=CASE WHEN surge_offers.status='accepted' THEN surge_offers.expired_at ELSE NULL END,
        metadata=CASE WHEN surge_offers.status='accepted' THEN surge_offers.metadata ELSE surge_offers.metadata||EXCLUDED.metadata END,
        updated_at=NOW()
      RETURNING *`,[input.demandId,input.readyWindowId,input.recipientUserId,input.incentiveTier,input.incentiveReferenceUsd,input.expiresAt,input.dispatchMode]);
    const row=result.rows[0]; if(!row) throw new Error("Surge offer creation failed."); return row;
  },

  listMyOffers: async (userId:string, db:Queryable=dbPool):Promise<SurgeOfferCard[]> => {
    const result=await db.query<SurgeOfferCard>(`SELECT so.*,sd.match_room_id,sd.match_challenge_id,sd.status AS demand_status,
      sd.creator_user_id,pp.username AS creator_username,pp.display_name AS creator_display_name,
      g.slug AS game_slug,g.name AS game_name,mr.title,mr.room_code,sd.platform,sd.region,sd.skill_level,
      ns.id AS shortage_id,ns.kind AS rescue_kind,nc.name AS campaign_name
      FROM surge_offers so
      INNER JOIN surge_demands sd ON sd.id=so.demand_id
      INNER JOIN match_rooms mr ON mr.id=sd.match_room_id
      LEFT JOIN network_shortages ns ON ns.demand_id=sd.id
      LEFT JOIN network_campaigns nc ON nc.id=ns.campaign_id
      LEFT JOIN games g ON g.id=sd.game_id
      LEFT JOIN player_profiles pp ON pp.user_id=sd.creator_user_id
      WHERE so.recipient_user_id=$1 AND so.status IN ('delivered','viewed')
        AND so.expires_at>NOW() AND sd.status='open'
      ORDER BY so.created_at DESC LIMIT 20`,[userId]);
    return result.rows;
  },

  listMyDemands: async (userId:string, db:Queryable=dbPool):Promise<SurgeDemandCard[]> => {
    const result=await db.query<SurgeDemandCard>(`SELECT sd.*,g.slug AS game_slug,g.name AS game_name,mr.title,mr.room_code,
      (SELECT id FROM network_shortages WHERE demand_id=sd.id) AS shortage_id,
      COUNT(so.id)::int AS offer_count,
      COUNT(so.id) FILTER(WHERE so.status IN ('delivered','viewed') AND so.expires_at>NOW())::int AS live_offer_count
      FROM surge_demands sd
      INNER JOIN match_rooms mr ON mr.id=sd.match_room_id
      LEFT JOIN games g ON g.id=sd.game_id
      LEFT JOIN surge_offers so ON so.demand_id=sd.id
      WHERE sd.creator_user_id=$1
      GROUP BY sd.id,g.slug,g.name,mr.title,mr.room_code
      ORDER BY sd.updated_at DESC LIMIT 20`,[userId]);
    return result.rows;
  },

  findOfferForUpdate: async (offerId:string, db:Queryable) => {
    const result=await db.query<SurgeOffer & {match_challenge_id:string;match_room_id:string;demand_status:SurgeDemand["status"];creator_user_id:string}>(`SELECT so.*,sd.match_challenge_id,sd.match_room_id,
      sd.status AS demand_status,sd.creator_user_id
      FROM surge_offers so INNER JOIN surge_demands sd ON sd.id=so.demand_id
      WHERE so.id=$1 FOR UPDATE OF so,sd`,[offerId]);
    return result.rows[0]??null;
  },

  markOfferViewed: async (offerId:string,userId:string,db:Queryable=dbPool) => {
    const result=await db.query<SurgeOffer>(`UPDATE surge_offers SET
      status=CASE WHEN status='delivered' THEN 'viewed' ELSE status END,
      viewed_at=COALESCE(viewed_at,NOW()),updated_at=NOW()
      WHERE id=$1 AND recipient_user_id=$2 AND status IN ('delivered','viewed') AND expires_at>NOW()
      RETURNING *`,[offerId,userId]);
    return result.rows[0]??null;
  },

  rejectOffer: async (offerId:string,userId:string,db:Queryable=dbPool) => {
    const result=await db.query<SurgeOffer>(`UPDATE surge_offers SET status='rejected',rejected_at=NOW(),updated_at=NOW()
      WHERE id=$1 AND recipient_user_id=$2 AND status IN ('delivered','viewed') AND expires_at>NOW()
      RETURNING *`,[offerId,userId]);
    return result.rows[0]??null;
  },

  completeAcceptance: async (input:{offerId:string;demandId:string;readyWindowId:string|null;userId:string},db:Queryable) => {
    const offerResult=await db.query<SurgeOffer>(`UPDATE surge_offers SET status='accepted',accepted_at=NOW(),updated_at=NOW()
      WHERE id=$1 RETURNING *`,[input.offerId]);
    await db.query(`UPDATE surge_offers SET status='superseded',updated_at=NOW()
      WHERE demand_id=$1 AND id<>$2 AND status IN ('created','delivered','viewed')`,[input.demandId,input.offerId]);
    await db.query(`UPDATE surge_demands SET status='matched',matched_at=NOW(),matched_by_user_id=$2,updated_at=NOW()
      WHERE id=$1`,[input.demandId,input.userId]);
    if(input.readyWindowId) await db.query(`UPDATE surge_ready_windows SET status='matched',matched_at=NOW(),updated_at=NOW()
      WHERE id=$1 AND user_id=$2`,[input.readyWindowId,input.userId]);
    return offerResult.rows[0]??null;
  }
};
