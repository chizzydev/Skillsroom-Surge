import { dbPool } from "../../config/db.js";
import { campaignService } from "./campaignService.js";
import { eventRescueService } from "./eventRescueService.js";
import { networkTransaction, networkAudit } from "./networkDb.js";
import { AppError } from "../../utils/AppError.js";
import type { AuthenticatedUser } from "../../types/auth.js";
export const networkCoordinator = {
  async discoverEvents(workerId: string) {
    const due = (
      await dbPool.query(`SELECT tm.id match_id,c.id campaign_id,c.owner_user_id,u.role,missing.side_index
   FROM tournament_matches tm JOIN tournaments t ON t.id=tm.tournament_id JOIN match_rooms room ON room.id=tm.match_room_id
   JOIN tournament_match_sides missing ON missing.tournament_match_id=tm.id JOIN tournament_entries absent ON absent.id=missing.entry_id
   JOIN network_campaigns c ON c.game_id=t.game_id AND c.status='active' AND c.starts_at<=clock_timestamp() AND c.ends_at>clock_timestamp()
   JOIN app_users u ON u.id=c.owner_user_id AND u.status='active'
   WHERE t.status='in_progress' AND t.entry_type='solo' AND t.fee_mode='free' AND t.entry_fee_amount_minor=0 AND t.settings->>'allow_substitutes'='true'
    AND room.status='funded' AND room.entry_amount_minor=0 AND tm.status='room_open' AND tm.scheduled_at<=clock_timestamp()-INTERVAL '60 seconds'
    AND NOT EXISTS(SELECT 1 FROM tournament_match_check_ins checkin WHERE checkin.tournament_match_id=tm.id AND checkin.user_id=absent.captain_user_id)
    AND EXISTS(SELECT 1 FROM tournament_match_check_ins checkin WHERE checkin.tournament_match_id=tm.id AND checkin.user_id<>absent.captain_user_id AND checkin.match_room_id=room.id)
    AND NOT EXISTS(SELECT 1 FROM network_event_vacancies v WHERE v.tournament_match_id=tm.id)
   ORDER BY tm.scheduled_at,tm.id,c.created_at LIMIT 25`)
    ).rows;
    const rescues: string[] = [],
      errors: Array<{ id: string; code: string }> = [];
    for (const target of due) {
      try {
        const actor: AuthenticatedUser = {
          id: target.owner_user_id,
          role: target.role,
          status: "active",
          provider: "network-worker",
        };
        const v = await eventRescueService.open(
          target.match_id,
          target.campaign_id,
          actor,
          target.side_index,
        );
        await networkTransaction((db) =>
          networkAudit(db, {
            event: "event.absence_detected",
            type: "event_vacancy",
            id: v.id,
            idempotency: `event-absence:${v.id}`,
            details: {
              worker_id: workerId,
              grace_seconds: 60,
              side_index: target.side_index,
              shortage_id: v.shortage_id,
            },
          }),
        );
        await campaignService.dispatch(
          v.shortage_id,
          `autonomous:${v.shortage_id}:1`,
        );
        rescues.push(v.id);
      } catch (e) {
        errors.push({
          id: target.match_id,
          code: (e as AppError).code ?? "event_rescue_failed",
        });
      }
    }
    return { rescues, errors };
  },
  async tick(workerId: string) {
    const result = await campaignService.tick(workerId),
      events = await networkCoordinator.discoverEvents(workerId);
    await dbPool.query(
      "UPDATE network_worker_runs SET finished_at=clock_timestamp(),processed=processed+$2,errors=$3 WHERE id=$1",
      [
        result.run_id,
        events.rescues.length,
        JSON.stringify([...result.errors, ...events.errors]),
      ],
    );
    return {
      ...result,
      processed: result.processed + events.rescues.length,
      events,
      errors: [...result.errors, ...events.errors],
    };
  },
};
