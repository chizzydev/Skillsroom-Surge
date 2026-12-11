import type { Queryable } from "../db/dbTypes.js";
import type { MatchRoom } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { assertMatchTransition } from "./matchStateMachine.js";

export async function lockCandidateAssignment(userId: string, db: Queryable) {
  await db.query("SET LOCAL lock_timeout='5s'");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('match-assignment:'||$1::text,0))", [userId]);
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
