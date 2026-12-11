import type { Queryable } from "../db/dbTypes.js";
import type { MatchRoom } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { assertMatchTransition } from "./matchStateMachine.js";
import { networkAudit } from "./network/networkDb.js";
import type { AuthenticatedUser } from "../types/auth.js";

export async function lockCandidateAssignment(userId: string, db: Queryable) {
  await db.query("SET LOCAL lock_timeout='5s'");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('match-assignment:'||$1::text,0))", [userId]);
}
export async function lockFormationAssignments(users:string[],db:Queryable){
  for(const id of [...new Set(users)].sort())await lockCandidateAssignment(id,db);
}
export async function requireOrdinaryFormationPath(roomId:string,db:Queryable){
  if((await db.query(`SELECT 1 FROM network_shortages s JOIN surge_demands d ON d.id=s.demand_id JOIN network_campaigns c ON c.id=s.campaign_id WHERE d.match_room_id=$1 AND
    (s.kind='event' OR (c.status='active' AND d.status='open') OR EXISTS(SELECT 1 FROM network_dispatch_rounds r JOIN network_reservations n ON n.round_id=r.id WHERE r.shortage_id=s.id AND n.state NOT IN ('released','completed_free')))`,[roomId])).rowCount)
    throw new AppError('Accept the current Surge offer so the reserved obligation and event slot stay consistent.',409,'NETWORK_OFFER_REQUIRED');
}
export async function recordOrdinaryFormation(roomId:string,actor:AuthenticatedUser,db:Queryable){
  const s=(await db.query(`UPDATE surge_demands d SET status='matched',matched_at=clock_timestamp(),matched_by_user_id=$2,metadata=metadata||'{"formation_origin":"organic_unpaid"}'::jsonb,updated_at=clock_timestamp()
    WHERE d.match_room_id=$1 AND EXISTS(SELECT 1 FROM network_shortages s WHERE s.demand_id=d.id AND s.kind='match') RETURNING d.id`,[roomId,actor.id])).rows[0];
  if(s)await networkAudit(db,{event:'shortage.organic_unpaid_fill',type:'surge_demand',id:s.id,actor,to:'matched',details:{match_room_id:roomId}});
}
export async function assertCandidateUnassigned(userId: string, db: Queryable) {
  const active = (
    await db.query(
      `SELECT 1 FROM match_participants p JOIN match_rooms r ON r.id=p.match_room_id
    WHERE p.user_id=$1 AND p.participant_status='joined' AND r.status IN ('awaiting_funding','funding_review','funded','active','awaiting_results','under_review','disputed','settlement_pending') LIMIT 1`,
      [userId],
    )
  ).rowCount;
  if (active)
    throw new AppError(
      "Finish your current match before accepting another assignment.",
      409,
      "MATCH_CANDIDATE_ALREADY_ASSIGNED",
    );
}
export async function formationStatus(room: MatchRoom, db: Queryable) {
  if (room.entry_amount_minor !== 0) {
    assertMatchTransition(room.status, "awaiting_funding");
    return "awaiting_funding" as const;
  }
  if (room.status !== "open")
    throw new AppError("A free match must form from an open room.", 409, "INVALID_MATCH_STATE_TRANSITION");
  const count = (
    await db.query(
      "SELECT count(*)::int n FROM match_participants WHERE match_room_id=$1 AND participant_status='joined'",
      [room.id],
    )
  ).rows[0].n;
  if (count !== room.max_participants)
    throw new AppError("A free match needs its full participant set.", 409, "MATCH_FORMATION_INCOMPLETE");
  await db.query(
    `UPDATE match_participants SET funding_status='approved',metadata=metadata||'{"funding_mode":"not_required"}'::jsonb WHERE match_room_id=$1 AND participant_status='joined'`,
    [room.id],
  );
  return "funded" as const;
}
