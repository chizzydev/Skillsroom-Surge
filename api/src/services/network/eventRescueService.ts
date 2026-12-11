import { randomUUID } from "node:crypto";
import type { Queryable } from "../../db/dbTypes.js";
import type { AuthenticatedUser } from "../../types/auth.js";
import { AppError } from "../../utils/AppError.js";
import {
  networkAudit,
  networkTransaction,
  requireCampaignAuthority,
} from "./networkDb.js";
import { campaignService } from "./campaignService.js";
import {
  lockFormationAssignments,
  assertCandidateUnassigned,
} from "../matchFormation.js";
const denied = (message: string) =>
  new AppError(message, 409, "NETWORK_EVENT_INELIGIBLE");
export const eventRescueService = {
  async open(
    matchId: string,
    campaignId: string,
    actor: AuthenticatedUser,
    sideIndex = 2,
  ) {
    return networkTransaction(async (db) => {
      const ref = (
        await db.query("SELECT * FROM tournament_matches WHERE id=$1", [
          matchId,
        ])
      ).rows[0];
      if (!ref) throw denied("Tournament match was not found.");
      await db.query(
        "SELECT 1 FROM match_challenges WHERE match_room_id=$1 FOR UPDATE",
        [ref.match_room_id],
      );
      await db.query("SELECT 1 FROM match_rooms WHERE id=$1 FOR UPDATE", [
        ref.match_room_id,
      ]);
      const match = (
        await db.query(
          "SELECT * FROM tournament_matches WHERE id=$1 FOR UPDATE",
          [matchId],
        )
      ).rows[0];
      if (!match) throw denied("Tournament match was not found.");
      const t = (
        await db.query("SELECT * FROM tournaments WHERE id=$1", [
          match.tournament_id,
        ])
      ).rows[0];
      const operator = (
        await db.query("SELECT role,status FROM app_users WHERE id=$1", [
          actor.id,
        ])
      ).rows[0];
      if (
        !operator ||
        operator.status !== "active" ||
        (t.created_by_user_id !== actor.id &&
          !["admin", "owner"].includes(operator.role))
      )
        throw new AppError(
          "Tournament organizer authority is required.",
          403,
          "NETWORK_EVENT_FORBIDDEN",
        );
      await requireCampaignAuthority(campaignId, actor, db);
      const prior = (
        await db.query(
          "SELECT * FROM network_event_vacancies WHERE tournament_match_id=$1 AND status='open'",
          [matchId],
        )
      ).rows[0];
      if (prior) return prior;
      if (match.match_room_id !== ref.match_room_id)
        throw denied("Event room changed; reload the current slot.");
      if (
        t.status !== "in_progress" ||
        t.entry_type !== "solo" ||
        t.fee_mode !== "free" ||
        t.entry_fee_amount_minor !== 0 ||
        t.settings?.allow_substitutes !== true ||
        !["room_open", "scheduled"].includes(match.status) ||
        !match.scheduled_at ||
        new Date(match.scheduled_at).getTime() > Date.now()
      )
        throw denied(
          "Only opted-in, due, free solo matches can use substitute rescue.",
        );
      const old = (
        await db.query("SELECT * FROM match_rooms WHERE id=$1 FOR UPDATE", [
          match.match_room_id,
        ])
      ).rows[0];
      const side = (
        await db.query(
          "SELECT s.*,e.captain_user_id FROM tournament_match_sides s JOIN tournament_entries e ON e.id=s.entry_id WHERE s.tournament_match_id=$1 AND s.side_index=$2 FOR UPDATE OF s",
          [matchId, sideIndex],
        )
      ).rows[0];
      const present = (
        await db.query(
          "SELECT e.captain_user_id FROM tournament_match_sides s JOIN tournament_entries e ON e.id=s.entry_id WHERE s.tournament_match_id=$1 AND s.side_index<>$2",
          [matchId, sideIndex],
        )
      ).rows[0];
      if (
        !old ||
        old.entry_amount_minor !== 0 ||
        old.status !== "funded" ||
        old.max_participants !== 2 ||
        !side ||
        !present
      )
        throw denied(
          "An unstarted, fully formed head-to-head slot is required.",
        );
      if (
        (
          await db.query(
            "SELECT 1 FROM tournament_match_check_ins WHERE tournament_match_id=$1 AND user_id=$2",
            [matchId, side.captain_user_id],
          )
        ).rowCount
      )
        throw denied("The original player has checked in.");
      if (
        (
          await db.query(
            "SELECT 1 FROM match_result_claims WHERE match_room_id=$1 UNION ALL SELECT 1 FROM surge_offers o JOIN surge_demands d ON d.id=o.demand_id WHERE d.match_room_id=$1 AND o.status='accepted'",
            [old.id],
          )
        ).rowCount
      )
        throw denied(
          "Existing results or reward obligations cannot be replaced.",
        );
      const existing = (
        await db.query(
          "SELECT * FROM network_event_vacancies WHERE tournament_match_id=$1 AND side_id=$2 AND status='open'",
          [matchId, side.id],
        )
      ).rows[0];
      if (existing) return existing;
      const newRoom = (
        await db.query(
          `INSERT INTO match_rooms(room_code,game_id,ruleset_id,created_by_user_id,entry_amount_minor,max_participants,status,title,metadata)
    VALUES($1,$2,$3,$4,0,2,'open',$5,$6) RETURNING *`,
          [
            `R${randomUUID().replaceAll("-", "").slice(0, 10)}`.toUpperCase(),
            old.game_id,
            old.ruleset_id,
            present.captain_user_id,
            "Event substitute rescue",
            JSON.stringify({
              tournament_id: t.id,
              tournament_match_id: matchId,
              replaced_room_id: old.id,
            }),
          ],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO match_participants(match_room_id,user_id,slot,funding_status) VALUES($1,$2,'player_a','approved')",
        [newRoom.id, present.captain_user_id],
      );
      const ch = (
        await db.query(
          `INSERT INTO match_challenges(match_room_id,creator_user_id,platform,region,skill_level,expires_at) SELECT $1,$2,platform,region,skill_level,LEAST(ends_at,clock_timestamp()+INTERVAL '5 minutes') FROM network_campaigns WHERE id=$3 RETURNING *`,
          [newRoom.id, present.captain_user_id, campaignId],
        )
      ).rows[0];
      const s = await campaignService.detect(campaignId, ch.id, actor, db);
      const vacancy = (
        await db.query(
          `INSERT INTO network_event_vacancies(tournament_match_id,side_id,original_entry_id,original_user_id,original_room_id,replacement_room_id,shortage_id,rules_snapshot,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [
            matchId,
            side.id,
            side.entry_id,
            side.captain_user_id,
            old.id,
            newRoom.id,
            s.id,
            JSON.stringify({
              tournament_id: t.id,
              solo: true,
              free: true,
              allow_substitutes: true,
              side_index: sideIndex,
              campaign_id: campaignId,
            }),
            ch.expires_at,
          ],
        )
      ).rows[0];
      await db.query(
        "UPDATE network_shortages SET kind='event',constraints_snapshot=constraints_snapshot||$2::jsonb WHERE id=$1",
        [
          s.id,
          JSON.stringify({
            vacancy_id: vacancy.id,
            slot_version: vacancy.version,
            rules: vacancy.rules_snapshot,
          }),
        ],
      );
      await db.query(
        "UPDATE tournament_matches SET match_room_id=$2,status='room_open',updated_at=clock_timestamp() WHERE id=$1",
        [matchId, newRoom.id],
      );
      await db.query(
        "UPDATE match_rooms SET status='cancelled',updated_at=clock_timestamp() WHERE id=$1",
        [old.id],
      );
      await networkAudit(db, {
        event: "event.vacancy_opened",
        type: "event_vacancy",
        id: vacancy.id,
        actor,
        to: "open",
        details: { ...vacancy, original_room_status: old.status },
      });
      return vacancy;
    });
  },
  async acceptForRoom(roomId: string, actor: AuthenticatedUser, db: Queryable) {
    const v = (
      await db.query(
        "SELECT * FROM network_event_vacancies WHERE replacement_room_id=$1 FOR UPDATE",
        [roomId],
      )
    ).rows[0];
    if (!v) return;
    if (
      v.status !== "open" ||
      new Date(v.expires_at).getTime() <= Date.now() ||
      v.original_user_id === actor.id
    )
      throw denied("This substitute slot is no longer available.");
    const t = (
      await db.query("SELECT * FROM tournament_matches WHERE id=$1", [
        v.tournament_match_id,
      ])
    ).rows[0];
    if (t.match_room_id !== roomId || t.status !== "room_open")
      throw denied("The event slot has changed.");
    const tournament = (
      await db.query("SELECT status FROM tournaments WHERE id=$1", [
        t.tournament_id,
      ])
    ).rows[0];
    if (tournament?.status !== "in_progress")
      throw denied("The event is no longer in progress.");
    if (
      (
        await db.query(
          "SELECT 1 FROM tournament_entry_members WHERE tournament_id=$1 AND user_id=$2 AND status='active'",
          [t.tournament_id, actor.id],
        )
      ).rowCount
    )
      throw denied("This candidate already occupies an event entry.");
    await db.query(
      "UPDATE tournament_entry_members SET status='removed',removed_at=clock_timestamp() WHERE entry_id=$1 AND user_id=$2",
      [v.original_entry_id, v.original_user_id],
    );
    await db.query(
      "INSERT INTO tournament_entry_members(entry_id,tournament_id,user_id,member_role,status) VALUES($1,$2,$3,'captain','active') ON CONFLICT(entry_id,user_id) DO UPDATE SET status='active',removed_at=NULL",
      [v.original_entry_id, t.tournament_id, actor.id],
    );
    await db.query(
      "UPDATE tournament_entries SET captain_user_id=$2,updated_at=clock_timestamp() WHERE id=$1",
      [v.original_entry_id, actor.id],
    );
    await db.query(
      "UPDATE network_event_vacancies SET status='filled',substitute_user_id=$2,version=version+1 WHERE id=$1",
      [v.id, actor.id],
    );
    await networkAudit(db, {
      event: "event.substitute_accepted",
      type: "event_vacancy",
      id: v.id,
      actor,
      from: "open",
      to: "filled",
      details: {
        version: v.version,
        room_id: roomId,
        entry_id: v.original_entry_id,
      },
    });
  },
  async originalReturn(id: string, version: number, actor: AuthenticatedUser) {
    return networkTransaction(async (db) => {
      const ref = (
        await db.query("SELECT * FROM network_event_vacancies WHERE id=$1", [
          id,
        ])
      ).rows[0];
      if (!ref || ref.original_user_id !== actor.id)
        throw new AppError(
          "Original player authority is required.",
          403,
          "NETWORK_EVENT_FORBIDDEN",
        );
      const originalPlayers = (
        await db.query(
          "SELECT user_id FROM match_participants WHERE match_room_id=$1 AND participant_status='joined'",
          [ref.original_room_id],
        )
      ).rows.map((p) => p.user_id);
      await lockFormationAssignments(originalPlayers, db);
      await db.query(
        "SELECT 1 FROM match_challenges WHERE match_room_id=$1 FOR UPDATE",
        [ref.replacement_room_id],
      );
      await db.query("SELECT 1 FROM match_rooms WHERE id=$1 FOR UPDATE", [
        ref.replacement_room_id,
      ]);
      const v = (
        await db.query(
          "SELECT * FROM network_event_vacancies WHERE id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      if (v.status === "original_returned") return v;
      if (!["open", "expired"].includes(v.status) || v.version !== version)
        throw denied("A substitute already filled or changed this slot.");
      for (const userId of originalPlayers)
        await assertCandidateUnassigned(userId, db);
      await db.query(
        "UPDATE surge_offers SET status='superseded',updated_at=clock_timestamp() WHERE demand_id=(SELECT demand_id FROM network_shortages WHERE id=$1) AND status IN ('created','delivered','viewed')",
        [v.shortage_id],
      );
      await db.query(
        "UPDATE network_reservations SET state='released',updated_at=clock_timestamp() WHERE round_id IN (SELECT id FROM network_dispatch_rounds WHERE shortage_id=$1) AND state='offered'",
        [v.shortage_id],
      );
      await db.query(
        "UPDATE surge_demands SET status='cancelled',updated_at=clock_timestamp() WHERE id=(SELECT demand_id FROM network_shortages WHERE id=$1)",
        [v.shortage_id],
      );
      await db.query(
        "UPDATE match_challenges SET status='cancelled',updated_at=clock_timestamp() WHERE match_room_id=$1",
        [v.replacement_room_id],
      );
      await db.query(
        "UPDATE match_rooms SET status='cancelled',updated_at=clock_timestamp() WHERE id=$1",
        [v.replacement_room_id],
      );
      await db.query(
        "UPDATE match_rooms SET status='funded',updated_at=clock_timestamp() WHERE id=$1",
        [v.original_room_id],
      );
      await db.query(
        "UPDATE tournament_matches SET match_room_id=$2,status='room_open',updated_at=clock_timestamp() WHERE id=$1",
        [v.tournament_match_id, v.original_room_id],
      );
      const next = (
        await db.query(
          "UPDATE network_event_vacancies SET status='original_returned',version=version+1 WHERE id=$1 RETURNING *",
          [id],
        )
      ).rows[0];
      await networkAudit(db, {
        event: "event.original_returned",
        type: "event_vacancy",
        id,
        actor,
        from: "open",
        to: next.status,
        details: { version, room_id: v.original_room_id },
      });
      return next;
    });
  },
};
