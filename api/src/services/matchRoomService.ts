import { randomBytes } from "node:crypto";
import { dbPool } from "../config/db.js";
import type { Queryable } from "../db/dbTypes.js";
import { appUserQueries } from "../db/queries/appUserQueries.js";
import { challengeQueries } from "../db/queries/challengeQueries.js";
import { gameQueries } from "../db/queries/gameQueries.js";
import { matchRoomQueries, type CreateMatchRoomInput } from "../db/queries/matchRoomQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type {
  JsonRecord,
  MatchChallengeSkillLevel,
  MatchChallengeVisibility,
  MatchParticipant,
  MatchRoom,
  MatchRoomStatus,
} from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { isProfileComplete } from "../utils/identity.js";
import { communityReferralService } from "./communityReferralService.js";
import { assertMatchTransition } from "./matchStateMachine.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";
import { lockFormationAssignments, assertCandidateUnassigned, formationStatus,requireOrdinaryFormationPath,recordOrdinaryFormation } from "./matchFormation.js";

function generateRoomCode() {
  return randomBytes(5)
    .toString("base64url")
    .replace(/[^A-Z0-9]/gi, "")
    .slice(0, 8)
    .toUpperCase();
}

type CreateRoomInput = {
  gameSlug: string;
  rulesetSlug: string;
  actor: AuthenticatedUser;
  entryAmountMinor: number;
  commissionBps: number;
  title?: string;
  metadata?: JsonRecord;
  expiresAt?: Date;
  openOnCreate?: boolean;
};

type CreateChallengeInput = {
  gameSlug: string;
  rulesetSlug: string;
  actor: AuthenticatedUser;
  entryAmountMinor: number;
  commissionBps: number;
  title?: string;
  visibility: MatchChallengeVisibility;
  platform: string;
  region: string;
  skillLevel: MatchChallengeSkillLevel;
  expiresAt?: Date;
};

type TransitionInput = {
  matchRoomId: string;
  toStatus: MatchRoomStatus;
  actor: AuthenticatedUser;
  reason: string;
  metadata?: JsonRecord;
};

async function assertProfileReady(userId: string, db: Queryable = dbPool) {
  const profile = await profileQueries.findProfileByUserId(userId, db);
  const primaryCount = await profileQueries.countPrimaryGameAccounts(userId, db);

  const complete = isProfileComplete({
    username: profile?.username,
    ageConfirmedAt: profile?.age_confirmed_at,
    primaryGameAccountCount: primaryCount,
  });

  if (!complete) {
    throw new AppError(
      "Complete your player profile and primary game account before using match rooms.",
      409,
      "PLAYER_PROFILE_INCOMPLETE",
      {
        missing: [
          !profile?.username ? "username" : null,
          !profile?.age_confirmed_at ? "age_confirmation" : null,
          primaryCount <= 0 ? "primary_game_account" : null,
        ].filter(Boolean),
      },
    );
  }
}

function assertRoomCreatorOrOperator(room: MatchRoom, actor: AuthenticatedUser) {
  if (room.created_by_user_id === actor.id) return;
  if (["moderator", "admin", "owner"].includes(actor.role)) return;

  throw new AppError("Only the room creator or an operator can perform this action.", 403, "ROOM_ACTION_FORBIDDEN");
}

function metadataString(metadata: JsonRecord, key: string) {
  const value = metadata[key];
  return typeof value === "string" && value.length ? value : null;
}

function roomIsExpired(room: MatchRoom) {
  return Boolean(room.expires_at && new Date(room.expires_at).getTime() <= Date.now());
}

function assertRoomCanBeJoined(room: MatchRoom) {
  if (room.status !== "open") {
    throw new AppError("This room is not open for joining.", 409, "MATCH_ROOM_NOT_JOINABLE");
  }
  if (roomIsExpired(room)) {
    throw new AppError("This room has expired. Ask the creator to post a new challenge.", 409, "MATCH_ROOM_EXPIRED");
  }
}

function creatorTrustScore(profile: Awaited<ReturnType<typeof profileQueries.findTrustSummaryByUserId>>) {
  if (!profile) return 1000;
  const score =
    profile.reputation_score +
    profile.completed_matches * 3 +
    profile.wins * 2 -
    profile.losses -
    profile.disputes_lost * 60 -
    profile.no_shows * 40 -
    profile.open_risk_flags * 80;

  return Math.max(0, Math.round(score));
}

export const matchRoomService = {
  listLobby: async (status: MatchRoomStatus | undefined, actor: AuthenticatedUser) =>
    matchRoomQueries.listLobby(status, actor.id),

  listLobbySummary: async (status: MatchRoomStatus | undefined, actor: AuthenticatedUser) =>
    matchRoomQueries.listLobbySummary(status, actor.id),

  listChallenges: async (
    input: {
      gameSlug?: string;
      platform?: string;
      region?: string;
      skillLevel?: MatchChallengeSkillLevel;
      visibility?: MatchChallengeVisibility;
      scope?: "mine";
      limit?: number;
    },
    actor: AuthenticatedUser,
  ) => {
    await challengeQueries.markExpiredOpenChallenges();
    return {
      challenges: await challengeQueries.listMarketplace({
        actorUserId: actor.id,
        gameSlug: input.gameSlug,
        platform: input.platform,
        region: input.region,
        skillLevel: input.skillLevel,
        visibility: input.visibility,
        scope: input.scope,
        limit: input.limit,
        status: "open",
      }),
    };
  },

  listLobbySummaryPage: async (
    input: { status?: MatchRoomStatus; cursor?: string; limit?: number },
    actor: AuthenticatedUser,
  ) => matchRoomQueries.listLobbySummaryPage({ ...input, actorUserId: actor.id }),

  lobbyStatusCounts: async (actor: AuthenticatedUser) => matchRoomQueries.lobbyStatusCounts(actor.id),

  createRoom: async (input: CreateRoomInput): Promise<MatchRoom> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
        },
        client,
      );
      await assertProfileReady(input.actor.id, client);

      const game = await gameQueries.findBySlug(input.gameSlug, client);
      if (!game || game.status !== "active") {
        throw new AppError("Game is not available.", 404, "GAME_NOT_AVAILABLE");
      }

      const ruleset = await gameQueries.findRulesetBySlug(game.id, input.rulesetSlug, client);
      if (!ruleset || ruleset.status !== "active") {
        throw new AppError("Ruleset is not available.", 404, "RULESET_NOT_AVAILABLE");
      }

      const roomInput: CreateMatchRoomInput = {
        roomCode: generateRoomCode(),
        gameId: game.id,
        rulesetId: ruleset.id,
        createdByUserId: input.actor.id,
        entryAmountMinor: input.entryAmountMinor,
        commissionBps: input.commissionBps,
        title: input.title,
        metadata: input.metadata,
        expiresAt: input.expiresAt,
      };
      const room = await matchRoomQueries.create(roomInput, client);

      await matchRoomQueries.createParticipant(
        {
          matchRoomId: room.id,
          userId: input.actor.id,
          slot: "player_a",
          metadata: { creator: true },
        },
        client,
      );

      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: null,
          toStatus: "draft",
          actorUserId: input.actor.id,
          reason: "room_created",
          metadata: {
            game_slug: input.gameSlug,
            ruleset_slug: input.rulesetSlug,
          },
        },
        client,
      );

      let responseRoom = room;
      if (input.openOnCreate) {
        assertMatchTransition(room.status, "open");
        responseRoom = await matchRoomQueries.updateStatus(room.id, "open", client);
        await matchRoomQueries.createStateEvent(
          {
            matchRoomId: room.id,
            fromStatus: room.status,
            toStatus: "open",
            actorUserId: input.actor.id,
            reason: "room_opened_on_create",
            metadata: { room_code: room.room_code },
          },
          client,
        );
      }

      await realtimeEventService.emitForUsers(
        {
          userIds: [input.actor.id],
          eventType: input.openOnCreate ? "match.room.created_open" : "match.room.created",
          entityType: "match_room",
          entityId: room.id,
          actorUserId: input.actor.id,
          payload: { room_code: room.room_code, status: responseRoom.status },
        },
        client,
      );

      await client.query("COMMIT");
      void communityReferralService.refreshRewardStatusForUser(input.actor.id).catch(() => undefined);
      await securityEventService.record({
        event: "match_room.created",
        actor: input.actor,
        message: input.openOnCreate ? "Match room created and opened." : "Match room created.",
        metadata: {
          match_room_id: room.id,
          room_code: room.room_code,
          status: responseRoom.status,
        },
      });

      return responseRoom;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  createChallenge: async (input: CreateChallengeInput) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
        },
        client,
      );
      await assertProfileReady(input.actor.id, client);

      const game = await gameQueries.findBySlug(input.gameSlug, client);
      if (!game || game.status !== "active") {
        throw new AppError("Game is not available.", 404, "GAME_NOT_AVAILABLE");
      }

      const ruleset = await gameQueries.findRulesetBySlug(game.id, input.rulesetSlug, client);
      if (!ruleset || ruleset.status !== "active") {
        throw new AppError("Ruleset is not available.", 404, "RULESET_NOT_AVAILABLE");
      }

      const profile = await profileQueries.findTrustSummaryByUserId(input.actor.id, client);
      const room = await matchRoomQueries.create(
        {
          roomCode: generateRoomCode(),
          gameId: game.id,
          rulesetId: ruleset.id,
          createdByUserId: input.actor.id,
          entryAmountMinor: input.entryAmountMinor,
          commissionBps: input.commissionBps,
          title: input.title,
          metadata: {
            product_surface: "challenge_marketplace",
            challenge_visibility: input.visibility,
            challenge_platform: input.platform,
            challenge_region: input.region,
            challenge_skill_level: input.skillLevel,
          },
          expiresAt: input.expiresAt,
        },
        client,
      );

      await matchRoomQueries.createParticipant(
        {
          matchRoomId: room.id,
          userId: input.actor.id,
          slot: "player_a",
          metadata: { creator: true, source: "challenge_marketplace" },
        },
        client,
      );

      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: null,
          toStatus: "draft",
          actorUserId: input.actor.id,
          reason: "challenge_created",
          metadata: {
            game_slug: input.gameSlug,
            ruleset_slug: input.rulesetSlug,
          },
        },
        client,
      );

      const openedRoom = await matchRoomQueries.updateStatus(room.id, "open", client);
      const challenge = await challengeQueries.create(
        {
          matchRoomId: room.id,
          creatorUserId: input.actor.id,
          visibility: input.visibility,
          platform: input.platform,
          region: input.region,
          skillLevel: input.skillLevel,
          creatorTrustScore: creatorTrustScore(profile),
          expiresAt: input.expiresAt ?? null,
        },
        client,
      );

      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: "draft",
          toStatus: "open",
          actorUserId: input.actor.id,
          reason: "challenge_opened",
          metadata: { challenge_id: challenge.id, room_code: room.room_code },
        },
        client,
      );

      await realtimeEventService.emitForUsers(
        {
          userIds: [input.actor.id],
          eventType: "match.challenge.created",
          entityType: "match_challenge",
          entityId: challenge.id,
          actorUserId: input.actor.id,
          payload: {
            room_code: room.room_code,
            status: openedRoom.status,
            visibility: challenge.visibility,
          },
        },
        client,
      );

      if (challenge.visibility === "public") {
        const recipients = await appUserQueries.listRealtimeNotificationRecipients(input.actor.id, client);
        await realtimeEventService.emitForUsers(
          {
            userIds: recipients.map((recipient) => recipient.id),
            eventType: "match.challenge.created",
            entityType: "match_challenge",
            entityId: challenge.id,
            matchRoomId: openedRoom.id,
            actorUserId: input.actor.id,
            payload: {
              challenge_id: challenge.id,
              room_code: room.room_code,
              status: openedRoom.status,
              visibility: challenge.visibility,
              title: openedRoom.title ?? "New challenge",
              game_slug: input.gameSlug,
              platform: challenge.platform,
              region: challenge.region,
              skill_level: challenge.skill_level,
            },
          },
          client,
        );
      }

      await client.query("COMMIT");
      void communityReferralService.refreshRewardStatusForUser(input.actor.id).catch(() => undefined);
      await securityEventService.record({
        event: "match_challenge.created",
        actor: input.actor,
        message: "Challenge created.",
        metadata: {
          match_room_id: room.id,
          challenge_id: challenge.id,
          room_code: room.room_code,
        },
      });

      return { room: openedRoom, challenge };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  acceptChallenge: async (challengeId: string, actor: AuthenticatedUser) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const reference=(await client.query('SELECT creator_user_id FROM match_challenges WHERE id=$1',[challengeId])).rows[0];
      if(!reference)throw new AppError('Challenge was not found.',404,'CHALLENGE_NOT_FOUND');
      await lockFormationAssignments([actor.id,reference.creator_user_id],client);
      await appUserQueries.upsert(
        {
          id: actor.id,
          email: actor.email,
          role: actor.role,
        },
        client,
      );
      await assertProfileReady(actor.id, client);

      const challenge = await challengeQueries.findByIdForUpdate(challengeId, client);
      if (!challenge) throw new AppError("Challenge was not found.", 404, "CHALLENGE_NOT_FOUND");
      if (challenge.creator_user_id === actor.id) {
        throw new AppError("You cannot accept your own challenge.", 409, "CHALLENGE_CREATOR_CANNOT_ACCEPT");
      }
      if (challenge.status === "accepted" && challenge.accepted_by_user_id === actor.id) {
        const room = await matchRoomQueries.findByIdForUpdate(challenge.match_room_id, client);
        const participant = room && (await matchRoomQueries.findParticipant(room.id, actor.id, client));
        if (room && participant?.participant_status === "joined") {
          await client.query("COMMIT");
          return { room, participant, challenge };
        }
      }
      if (challenge.status !== "open") {
        throw new AppError("This challenge is no longer open.", 409, "CHALLENGE_NOT_OPEN");
      }
      if (challenge.expires_at && new Date(challenge.expires_at).getTime() <= Date.now()) {
        throw new AppError("This challenge has expired.", 409, "CHALLENGE_EXPIRED");
      }

      const room = await matchRoomQueries.findByIdForUpdate(challenge.match_room_id, client);
      if (!room) throw new AppError("Challenge room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      assertRoomCanBeJoined(room);

      const existing = await matchRoomQueries.findParticipant(room.id, actor.id, client);
      if (existing?.participant_status === "joined") {
        await challengeQueries.markAccepted(challenge.id, actor.id, client);
        await client.query("COMMIT");
        return { room, participant: existing, challenge };
      }

      const joinedCount = await matchRoomQueries.countJoinedParticipants(room.id, client);
      if (joinedCount >= room.max_participants) {
        throw new AppError("This challenge is already full.", 409, "CHALLENGE_FULL");
      }

      await assertCandidateUnassigned(actor.id, client);
      await assertCandidateUnassigned(challenge.creator_user_id,client);
      await requireOrdinaryFormationPath(room.id,client);

      const participant = await matchRoomQueries.createParticipant(
        {
          matchRoomId: room.id,
          userId: actor.id,
          slot: "player_b",
          metadata: { accepted_challenge: true, challenge_id: challenge.id },
          fundingStatus: room.entry_amount_minor === 0 ? "approved" : "pending",
        },
        client,
      );
      const nextStatus = await formationStatus(room, client);
      const updatedRoom = await matchRoomQueries.updateStatus(room.id, nextStatus, client);
      const acceptedChallenge = await challengeQueries.markAccepted(challenge.id, actor.id, client);
      await recordOrdinaryFormation(room.id,actor,client);

      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: room.status,
          toStatus: nextStatus,
          actorUserId: actor.id,
          reason: "challenge_accepted",
          metadata: {
            participant_id: participant.id,
            challenge_id: challenge.id,
          },
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.challenge.accepted",
          entityType: "match_challenge",
          entityId: challenge.id,
          actorUserId: actor.id,
          payload: {
            room_code: room.room_code,
            participant_id: participant.id,
            status: updatedRoom.status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      void communityReferralService.refreshRewardStatusForUser(actor.id).catch(() => undefined);
      await securityEventService.record({
        event: "match_challenge.accepted",
        actor,
        message: "Challenge accepted.",
        metadata: {
          match_room_id: room.id,
          challenge_id: challenge.id,
          room_code: room.room_code,
        },
      });

      return { room: updatedRoom, participant, challenge: acceptedChallenge };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  openRoom: async (matchRoomId: string, actor: AuthenticatedUser): Promise<MatchRoom> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const room = await matchRoomQueries.findByIdForUpdate(matchRoomId, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");

      assertRoomCreatorOrOperator(room, actor);
      assertMatchTransition(room.status, "open");

      const updated = await matchRoomQueries.updateStatus(room.id, "open", client);
      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: room.status,
          toStatus: "open",
          actorUserId: actor.id,
          reason: "room_opened",
          metadata: { room_code: room.room_code },
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.room.opened",
          entityType: "match_room",
          entityId: room.id,
          actorUserId: actor.id,
          payload: { room_code: room.room_code, status: updated.status },
        },
        client,
      );

      await client.query("COMMIT");
      void communityReferralService.refreshRewardStatusForUser(actor.id).catch(() => undefined);
      await securityEventService.record({
        event: "match_room.opened",
        actor,
        message: "Match room opened.",
        metadata: { match_room_id: room.id, room_code: room.room_code },
      });

      return updated;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  startPlay: async (matchRoomId: string, actor: AuthenticatedUser): Promise<MatchRoom> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: actor.id,
          email: actor.email,
          role: actor.role,
        },
        client,
      );

      const room = await matchRoomQueries.findByIdForUpdate(matchRoomId, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      if (room.status !== "funded") {
        throw new AppError("This room is not ready to start play yet.", 409, "ROOM_NOT_READY_TO_START");
      }

      const participants = await matchRoomQueries.listParticipants(room.id, client);
      const joinedParticipants = participants.filter((participant) => participant.participant_status === "joined");
      const actorParticipant = joinedParticipants.find((participant) => participant.user_id === actor.id);
      if (!actorParticipant) {
        throw new AppError("Only joined room players can confirm match readiness.", 403, "ROOM_START_FORBIDDEN");
      }

      if (joinedParticipants.length !== room.max_participants) {
        throw new AppError("All player slots must be joined before the match can start.", 409, "ROOM_NOT_FULL");
      }

      const unapprovedParticipant = joinedParticipants.find((participant) => participant.funding_status !== "approved");
      if (unapprovedParticipant) {
        throw new AppError(
          "All player funding must be approved before the match can start.",
          409,
          "ROOM_FUNDING_NOT_APPROVED",
        );
      }

      const tournamentId = metadataString(room.metadata, "tournament_id");
      const tournamentMatchId = metadataString(room.metadata, "tournament_match_id");
      if (tournamentId && tournamentMatchId) {
        const checkIns = await matchRoomQueries.listTournamentMatchCheckIns(room.id, client);
        const checkedInParticipantIds = new Set(checkIns.map((item) => item.participant_id));
        const missingCheckIn = joinedParticipants.find((participant) => !checkedInParticipantIds.has(participant.id));
        if (missingCheckIn) {
          throw new AppError(
            "Both tournament players must check in before the match can start.",
            409,
            "TOURNAMENT_MATCH_CHECK_IN_REQUIRED",
          );
        }
      }

      const startConfirmation = await matchRoomQueries.createStartConfirmation(
        {
          matchRoomId: room.id,
          participantId: actorParticipant.id,
          userId: actor.id,
          metadata: {
            slot: actorParticipant.slot,
            room_status: room.status,
            source: "player_match_workspace",
          },
        },
        client,
      );

      const confirmations = await matchRoomQueries.listStartConfirmations(room.id, client);
      const confirmedParticipantIds = new Set(confirmations.map((confirmation) => confirmation.participant_id));
      const missingConfirmation = joinedParticipants.find(
        (participant) => !confirmedParticipantIds.has(participant.id),
      );

      if (missingConfirmation) {
        await matchRoomQueries.createStateEvent(
          {
            matchRoomId: room.id,
            fromStatus: room.status,
            toStatus: room.status,
            actorUserId: actor.id,
            reason: "match_start_confirmed",
            metadata: {
              participant_id: actorParticipant.id,
              start_confirmation_id: startConfirmation.id,
              confirmed_count: confirmations.length,
              required_count: joinedParticipants.length,
            },
          },
          client,
        );
        await realtimeEventService.emitMatchRoomEvent(
          room.id,
          {
            eventType: "match.room.start_confirmed",
            entityType: "match_start_confirmation",
            entityId: startConfirmation.id,
            actorUserId: actor.id,
            tournamentId: tournamentId ?? undefined,
            payload: {
              participant_id: actorParticipant.id,
              confirmed_count: confirmations.length,
              required_count: joinedParticipants.length,
              room_status: room.status,
            },
          },
          client,
        );

        await client.query("COMMIT");
        await securityEventService.record({
          event: "match_room.start_confirmed",
          actor,
          message: "Match room player confirmed readiness.",
          metadata: {
            match_room_id: room.id,
            participant_id: actorParticipant.id,
            confirmed_count: confirmations.length,
            required_count: joinedParticipants.length,
          },
        });

        return room;
      }

      const updated = await matchRoomQueries.updateStatus(room.id, "active", client);
      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: room.status,
          toStatus: "active",
          actorUserId: actor.id,
          reason: "match_play_started",
          metadata: {
            started_by_user_id: actor.id,
            start_confirmation_id: startConfirmation.id,
            confirmed_participant_ids: confirmations.map((confirmation) => confirmation.participant_id),
            tournament_id: tournamentId,
            tournament_match_id: tournamentMatchId,
          },
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.room.play_started",
          entityType: "match_room",
          entityId: room.id,
          actorUserId: actor.id,
          tournamentId: tournamentId ?? undefined,
          payload: {
            from_status: room.status,
            to_status: updated.status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "match_room.play_started",
        actor,
        message: "Match room moved into active play.",
        metadata: {
          match_room_id: room.id,
          from_status: room.status,
          to_status: updated.status,
        },
      });

      return updated;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  joinRoomByCode: async (
    roomCode: string,
    actor: AuthenticatedUser,
  ): Promise<{ room: MatchRoom; participant: MatchParticipant }> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const reference=(await client.query('SELECT id,created_by_user_id FROM match_rooms WHERE room_code=$1',[roomCode.toUpperCase()])).rows[0];
      if(!reference)throw new AppError('Match room was not found.',404,'MATCH_ROOM_NOT_FOUND');
      await lockFormationAssignments([actor.id,reference.created_by_user_id],client);
      const linkedChallenge=(await client.query('SELECT id,status FROM match_challenges WHERE match_room_id=$1 FOR UPDATE',[reference.id])).rows[0];
      await appUserQueries.upsert(
        {
          id: actor.id,
          email: actor.email,
          role: actor.role,
        },
        client,
      );
      await assertProfileReady(actor.id, client);

      const room = await matchRoomQueries.findByCodeForUpdate(roomCode, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      if (room.created_by_user_id === actor.id) {
        throw new AppError("Room creator cannot join their own room as opponent.", 409, "CREATOR_CANNOT_JOIN");
      }

      const existing = await matchRoomQueries.findParticipant(room.id, actor.id, client);
      if (existing?.participant_status === "joined") {
        await client.query("COMMIT");
        return { room, participant: existing };
      }
      assertRoomCanBeJoined(room);
      await assertCandidateUnassigned(actor.id, client);
      await assertCandidateUnassigned(room.created_by_user_id,client);
      await requireOrdinaryFormationPath(room.id,client);

      const joinedCount = await matchRoomQueries.countJoinedParticipants(room.id, client);
      if (joinedCount >= room.max_participants) {
        throw new AppError("Match room is already full.", 409, "MATCH_ROOM_FULL");
      }

      const participant = await matchRoomQueries.createParticipant(
        {
          matchRoomId: room.id,
          userId: actor.id,
          slot: "player_b",
          metadata: { joined_by_code: true },
          fundingStatus: room.entry_amount_minor === 0 ? "approved" : "pending",
        },
        client,
      );

      const nextStatus = await formationStatus(room, client);
      const updatedRoom = await matchRoomQueries.updateStatus(room.id, nextStatus, client);
      if(linkedChallenge?.status==='open')await challengeQueries.markAccepted(linkedChallenge.id,actor.id,client);
      await recordOrdinaryFormation(room.id,actor,client);
      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: room.status,
          toStatus: nextStatus,
          actorUserId: actor.id,
          reason: "opponent_joined",
          metadata: { participant_id: participant.id },
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.participant.joined",
          entityType: "match_participant",
          entityId: participant.id,
          actorUserId: actor.id,
          payload: {
            room_code: room.room_code,
            participant_id: participant.id,
            status: updatedRoom.status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "match_room.joined",
        actor,
        message: "Player joined match room.",
        metadata: { match_room_id: room.id, room_code: room.room_code },
      });

      return { room: updatedRoom, participant };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  transitionRoom: async (input: TransitionInput): Promise<MatchRoom> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
        },
        client,
      );

      const room = await matchRoomQueries.findByIdForUpdate(input.matchRoomId, client);
      if (!room) {
        throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      }

      assertMatchTransition(room.status, input.toStatus);
      const updated = await matchRoomQueries.updateStatus(room.id, input.toStatus, client);
      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: room.status,
          toStatus: input.toStatus,
          actorUserId: input.actor.id,
          reason: input.reason,
          metadata: input.metadata,
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.room.transitioned",
          entityType: "match_room",
          entityId: room.id,
          actorUserId: input.actor.id,
          payload: {
            from_status: room.status,
            to_status: input.toStatus,
            reason: input.reason,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "match_room.transitioned",
        actor: input.actor,
        message: "Match room state changed.",
        metadata: {
          match_room_id: room.id,
          from_status: room.status,
          to_status: input.toStatus,
          reason: input.reason,
        },
      });

      return updated;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  getTimeline: async (matchRoomId: string) => {
    const shell = await matchRoomQueries.findShellById(matchRoomId);
    if (!shell) {
      throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
    }

    const events = await matchRoomQueries.listStateEvents(matchRoomId);
    return {
      room: shell.room,
      participants: shell.participants,
      events,
      tournament_match_check_ins: shell.tournament_match_check_ins,
      start_confirmations: shell.start_confirmations,
    };
  },

  getSummary: async (matchRoomId: string) => {
    const room = await matchRoomQueries.findSummaryById(matchRoomId);
    if (!room) {
      throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
    }

    return { room };
  },

  getShell: async (matchRoomId: string) => {
    const shell = await matchRoomQueries.findShellById(matchRoomId);
    if (!shell) {
      throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
    }

    return shell;
  },

  checkInTournamentMatch: async (matchRoomId: string, actor: AuthenticatedUser) => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: actor.id,
          email: actor.email,
          role: actor.role,
        },
        client,
      );

      const room = await matchRoomQueries.findByIdForUpdate(matchRoomId, client);
      if (!room) throw new AppError("Match room was not found.", 404, "MATCH_ROOM_NOT_FOUND");
      const tournamentId = metadataString(room.metadata, "tournament_id");
      const tournamentMatchId = metadataString(room.metadata, "tournament_match_id");
      if (!tournamentId || !tournamentMatchId) {
        throw new AppError("This room is not linked to a tournament match.", 409, "ROOM_NOT_TOURNAMENT_MATCH");
      }
      if (!["funded", "active", "awaiting_results", "under_review"].includes(room.status)) {
        throw new AppError(
          "This tournament match is not ready for player check-in.",
          409,
          "TOURNAMENT_MATCH_CHECK_IN_CLOSED",
        );
      }

      const participant = await matchRoomQueries.findParticipant(room.id, actor.id, client);
      if (!participant || participant.participant_status !== "joined") {
        throw new AppError("Only tournament match participants can check in.", 403, "ROOM_PARTICIPANT_REQUIRED");
      }

      const checkIn = await matchRoomQueries.createTournamentMatchCheckIn(
        {
          tournamentId,
          tournamentMatchId,
          matchRoomId: room.id,
          participantId: participant.id,
          userId: actor.id,
          metadata: {
            slot: participant.slot,
            room_status: room.status,
            source: "player_match_workspace",
          },
        },
        client,
      );

      await matchRoomQueries.createStateEvent(
        {
          matchRoomId: room.id,
          fromStatus: room.status,
          toStatus: room.status,
          actorUserId: actor.id,
          reason: "tournament_match_player_checked_in",
          metadata: {
            tournament_id: tournamentId,
            tournament_match_id: tournamentMatchId,
            participant_id: participant.id,
            check_in_id: checkIn.id,
          },
        },
        client,
      );
      await realtimeEventService.emitMatchRoomEvent(
        room.id,
        {
          eventType: "match.check_in.recorded",
          entityType: "tournament_match_check_in",
          entityId: checkIn.id,
          actorUserId: actor.id,
          tournamentId,
          payload: {
            tournament_match_id: tournamentMatchId,
            participant_id: participant.id,
            room_status: room.status,
          },
        },
        client,
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "tournament_match.checked_in",
        actor,
        message: "Tournament match player checked in.",
        metadata: {
          tournament_id: tournamentId,
          tournament_match_id: tournamentMatchId,
          match_room_id: room.id,
          participant_id: participant.id,
        },
      });

      return { check_in: checkIn };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
};
