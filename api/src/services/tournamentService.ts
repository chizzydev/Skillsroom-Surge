import { randomBytes, randomUUID } from "node:crypto";
import { dbPool } from "../config/db.js";
import { appUserQueries, type AppUserRow } from "../db/queries/appUserQueries.js";
import { communityClanQueries } from "../db/queries/communityClanQueries.js";
import { communityReferralService } from "./communityReferralService.js";
import { communityQueries } from "../db/queries/communityQueries.js";
import { gameQueries } from "../db/queries/gameQueries.js";
import { matchRoomQueries } from "../db/queries/matchRoomQueries.js";
import { profileQueries } from "../db/queries/profileQueries.js";
import { resultQueries } from "../db/queries/resultQueries.js";
import { walletQueries } from "../db/queries/walletQueries.js";
import {
  tournamentQueries,
  type TournamentMatchLinkCandidate,
  type TournamentMatchSideForStage,
  type TournamentMatchSideWithEntry,
  type TournamentListFilters
} from "../db/queries/tournamentQueries.js";
import type { Queryable } from "../db/dbTypes.js";
import type { AuthenticatedUser } from "../types/auth.js";
import type {
  JsonRecord,
  MatchRoom,
  MatchRoomStatus,
  TournamentEntry,
  Tournament,
  TournamentHostRole,
  MatchParticipant,
  TournamentContributionStatus,
  TournamentPrizeContribution,
  TournamentPayout,
  TournamentPayoutStatus,
  TournamentRefund,
  TournamentRefundStatus,
  TournamentSettlement,
  TournamentSettlementStatus,
  TournamentPrizeSource,
  TournamentFormat,
  TournamentScoringMode,
  TournamentEntryType,
  TournamentFeeMode,
  TournamentPrizeDistributionMode,
  TournamentMatch,
  TournamentStanding,
  TournamentStage,
  TournamentRound,
  TournamentResultReviewDecision,
  TournamentSideResult,
  TournamentStatus,
  UserNotification,
  PlayerPayoutProfile
} from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { isProfileComplete, normalizeUsername } from "../utils/identity.js";
import { logger } from "../utils/logger.js";
import { assertTournamentTransition } from "./tournamentStateMachine.js";
import { assertMatchTransition } from "./matchStateMachine.js";
import { ledgerService } from "./ledgerService.js";
import { scheduleNotificationEmails } from "./emailNotificationService.js";
import { realtimeEventService } from "./realtimeEventService.js";
import { securityEventService } from "./securityEventService.js";
import { assertManualCollectionAccount } from "./manualCollectionAccount.js";
import { walletService } from "./walletService.js";
import { entryFundingReservationDeltas, holdReleaseDeltas } from "./walletAccounting.js";

const cumulativeTournamentFormats = new Set<TournamentFormat>(["free_for_all", "leaderboard", "race", "time_trial", "grand_prix"]);

function slugify(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function uniqueSlug(title: string) {
  const base = slugify(title) || "tournament";
  const suffix = randomBytes(4).toString("hex");
  return `${base}-${suffix}`;
}

function generateRoomCode() {
  return randomBytes(5).toString("base64url").replace(/[^A-Z0-9]/gi, "").slice(0, 8).toUpperCase();
}

type CreateTournamentInput = {
  actor: AuthenticatedUser;
  title: string;
  description?: string;
  slug?: string;
  gameSlug: string;
  rulesetSlug?: string;
  format: TournamentFormat;
  entryType: TournamentEntryType;
  feeMode: TournamentFeeMode;
  scoringMode: TournamentScoringMode;
  prizeDistributionMode: TournamentPrizeDistributionMode;
  currency: string;
  entryFeeAmountMinor: number;
  sponsoredPrizePoolMinor: number;
  guaranteedPrizePoolMinor: number;
  commissionBps: number;
  minEntries: number;
  maxEntries: number;
  teamSizeMin: number;
  teamSizeMax: number;
  registrationOpensAt?: Date;
  registrationClosesAt?: Date;
  startsAt?: Date;
  endsAt?: Date;
  settings?: JsonRecord;
  metadata?: JsonRecord;
};

type TransitionTournamentInput = {
  tournamentId: string;
  toStatus: TournamentStatus;
  actor: AuthenticatedUser;
  reason: string;
  metadata?: JsonRecord;
};

type RegisterTournamentInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  displayName?: string;
  teamName?: string;
  metadata?: JsonRecord;
};

type CheckInTournamentInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
};

type SubmitContributionInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  source: TournamentPrizeSource;
  amountMinor: number;
  collectionBankName?: string;
  collectionAccountNumber?: string;
  collectionAccountName?: string;
  externalReference?: string;
  proofUrl?: string;
  payoutRecipientName?: string;
  payoutBankName?: string;
  payoutAccountNumber?: string;
  payoutBankCode?: string;
  payoutNote?: string;
  notes?: string;
  metadata?: JsonRecord;
};

type PayTournamentEntryWithBalanceInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
};

type ReviewContributionInput = {
  contributionId: string;
  actor: AuthenticatedUser;
  decision: "approve" | "reject";
  note?: string;
};

type SeedTournamentInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  mode: "registration_order" | "random" | "reputation" | "manual";
  entryIds?: string[];
  reason: string;
};

type GenerateTournamentStructureInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  force?: boolean;
  reason: string;
};

type LinkTournamentMatchRoomsInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  roundId?: string;
  matchId?: string;
  reason: string;
};

type CumulativeScoreResultInput = {
  entryId: string;
  placement?: number;
  score?: number;
  kills?: number;
  timeMs?: number;
  bonusPoints?: number;
  penaltyPoints?: number;
  metadata?: JsonRecord;
};

type ApplyCumulativeScoresInput = {
  tournamentId: string;
  matchId: string;
  actor: AuthenticatedUser;
  results: CumulativeScoreResultInput[];
  reason: string;
  metadata?: JsonRecord;
};

type ReviewTournamentMatchResultInput = {
  tournamentId: string;
  matchId: string;
  actor: AuthenticatedUser;
  decision: TournamentResultReviewDecision;
  winningEntryId?: string;
  penalizedEntryId?: string;
  resultClaimId?: string;
  scoreSummary?: string;
  note?: string;
  metadata?: JsonRecord;
};

type ReserveTournamentSettlementInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  notes?: string;
};

type ReserveTournamentRefundsInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  reason: string;
};

type CompleteTournamentPayoutInput = {
  payoutId: string;
  actor: AuthenticatedUser;
  payoutReference?: string;
  completionProofUrl: string;
};

type CompleteTournamentRefundInput = {
  refundId: string;
  actor: AuthenticatedUser;
  refundReference?: string;
  completionProofUrl: string;
};

type UpdateTournamentInstructionInput = {
  recipientName?: string;
  bankName?: string;
  accountNumber?: string;
  bankCode?: string;
  payoutNote?: string;
  useFallback?: boolean;
};

type GrantTournamentHostInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  userId?: string;
  username?: string;
  role: TournamentHostRole;
  permissions?: JsonRecord;
  notes?: string;
};

type UpdateTournamentHostEventInput = {
  tournamentId: string;
  actor: AuthenticatedUser;
  title?: string;
  description?: string;
  registrationOpensAt?: Date;
  registrationClosesAt?: Date;
  startsAt?: Date;
  endsAt?: Date;
  settings?: JsonRecord;
};

type SeededEntry = TournamentEntry & { seed: number };
type MatchSlot = { id: string; seed?: number | null };
type LinkedTournamentRoomResult = {
  tournament_match_id: string;
  match_room_id: string;
  room_code: string;
  already_linked?: boolean;
};
type SkippedTournamentRoomLink = {
  tournament_match_id: string;
  reason: string;
  side_count: number;
  resolved_side_count: number;
};

function isOperator(actor: AuthenticatedUser) {
  return ["support", "moderator", "admin", "owner"].includes(actor.role);
}

async function assertTournamentActorCanCompete(
  input: { actor: AuthenticatedUser; user: AppUserRow; action: "register" | "check_in" | "fund_entry" | "sponsor_contribution"; tournamentId: string }
) {
  if (["restricted", "suspended", "banned"].includes(input.user.moderation_status)) {
    await securityEventService.record({
      event: "tournament.abuse_guard.blocked",
      severity: "warning",
      actor: input.actor,
      message: "Tournament action blocked by moderation status.",
      metadata: {
        tournament_id: input.tournamentId,
        action: input.action,
        moderation_status: input.user.moderation_status
      }
    });
    throw new AppError(
      "Your account is not eligible for tournament actions while moderation restrictions are active.",
      403,
      "TOURNAMENT_ACCOUNT_RESTRICTED",
      { moderation_status: input.user.moderation_status }
    );
  }

  if (input.user.moderation_status === "watchlisted") {
    await securityEventService.record({
      event: "tournament.abuse_guard.watchlisted_action",
      severity: "warning",
      actor: input.actor,
      message: "Watchlisted account performed a tournament action.",
      metadata: { tournament_id: input.tournamentId, action: input.action }
    });
  }
}

async function assertTournamentHostTargetAllowed(
  input: { actor: AuthenticatedUser; user: AppUserRow; tournamentId: string; role: TournamentHostRole }
) {
  if (["suspended", "banned"].includes(input.user.moderation_status) || input.user.status !== "active") {
    await securityEventService.record({
      event: "tournament.host_grant.blocked",
      severity: "warning",
      actor: input.actor,
      targetUserId: input.user.id,
      message: "Tournament host grant blocked by target account status.",
      metadata: {
        tournament_id: input.tournamentId,
        host_role: input.role,
        account_status: input.user.status,
        moderation_status: input.user.moderation_status
      }
    });
    throw new AppError(
      "This account is not eligible for tournament host access.",
      403,
      "TOURNAMENT_HOST_TARGET_RESTRICTED",
      { moderation_status: input.user.moderation_status, account_status: input.user.status }
    );
  }
}

function isHostPermissionEnabled(permissions: JsonRecord, permission: string) {
  return permissions[permission] === true;
}

function defaultHostPermissions(role: TournamentHostRole): JsonRecord {
  if (role === "sponsor") {
    return { view_finances: true, manage_sponsors: false, manage_event: false };
  }

  return { manage_event: true, manage_sponsors: true, view_finances: true };
}

function shuffleEntries<T>(entries: T[]) {
  const result = [...entries];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const randomIndex = Number.parseInt(randomBytes(4).toString("hex"), 16) % (index + 1);
    const current = result[index]!;
    result[index] = result[randomIndex]!;
    result[randomIndex] = current;
  }
  return result;
}

function assertManualSeedOrder(allEntryIds: string[], requestedEntryIds?: string[]) {
  if (!requestedEntryIds) {
    throw new AppError("Manual seeding requires entry IDs.", 400, "TOURNAMENT_MANUAL_SEEDS_REQUIRED");
  }
  const requested = new Set(requestedEntryIds);
  const available = new Set(allEntryIds);
  if (requested.size !== requestedEntryIds.length) {
    throw new AppError("Manual seed entries must be unique.", 400, "TOURNAMENT_DUPLICATE_SEEDS");
  }
  if (requested.size !== available.size || requestedEntryIds.some((id) => !available.has(id))) {
    throw new AppError(
      "Manual seed order must include every checked-in entry exactly once.",
      409,
      "TOURNAMENT_SEED_SET_MISMATCH"
    );
  }
}

function assertTournamentMoneyPolicy(input: Pick<CreateTournamentInput, "feeMode" | "entryFeeAmountMinor">) {
  if (input.feeMode === "free" && input.entryFeeAmountMinor !== 0) {
    throw new AppError("Free tournaments cannot require an entry fee.", 400, "INVALID_TOURNAMENT_FEE_POLICY");
  }

  if ((input.feeMode === "paid" || input.feeMode === "hybrid") && input.entryFeeAmountMinor <= 0) {
    throw new AppError("Paid or hybrid tournaments require an entry fee.", 400, "INVALID_TOURNAMENT_FEE_POLICY");
  }
}

function assertSchedule(input: Pick<CreateTournamentInput, "registrationOpensAt" | "registrationClosesAt" | "startsAt" | "endsAt">) {
  if (
    input.registrationOpensAt &&
    input.registrationClosesAt &&
    input.registrationClosesAt < input.registrationOpensAt
  ) {
    throw new AppError("Registration close time cannot be before registration open time.", 400, "INVALID_TOURNAMENT_SCHEDULE");
  }

  if (input.startsAt && input.endsAt && input.endsAt < input.startsAt) {
    throw new AppError("Tournament end time cannot be before start time.", 400, "INVALID_TOURNAMENT_SCHEDULE");
  }
}

function positiveIntSetting(settings: JsonRecord, key: string, fallback: number, min = 1, max = 100000) {
  const value = settings[key];
  const numberValue = typeof value === "number" ? value : typeof value === "string" ? Number(value) : fallback;
  if (!Number.isFinite(numberValue)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(numberValue)));
}

function nextPowerOfTwo(value: number) {
  let size = 1;
  while (size < value) size *= 2;
  return size;
}

function roundCountForBracket(size: number) {
  return Math.ceil(Math.log2(Math.max(2, size)));
}

function seedOrderForBracket(size: number): number[] {
  if (size <= 1) return [1];
  const previous = seedOrderForBracket(size / 2);
  return previous.flatMap((seed) => [seed, size + 1 - seed]);
}

function seededEntryMap(entries: SeededEntry[]) {
  return new Map(entries.map((entry) => [entry.seed, entry]));
}

function nextSingleEliminationSlot(match: TournamentMatch) {
  const parsed = parseSingleEliminationPath(match.bracket_path);
  if (!parsed) return null;
  const { roundNumber, matchNumber } = parsed;
  if (!Number.isInteger(roundNumber) || !Number.isInteger(matchNumber)) return null;
  return {
    bracketPath: `winners:r${roundNumber + 1}:m${Math.ceil(matchNumber / 2)}`,
    sideIndex: matchNumber % 2 === 1 ? 1 : 2
  };
}

function parseSingleEliminationPath(bracketPath?: string | null) {
  const parsed = /winners:r(\d+):m(\d+)/.exec(bracketPath ?? "");
  if (!parsed) return null;
  return {
    roundNumber: Number(parsed[1]),
    matchNumber: Number(parsed[2])
  };
}

function jsonString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function jsonNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : null;
}

function numericTiebreaker(standing: TournamentStanding, key: string) {
  const value = standing.tiebreakers?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function pointsSetting(settings: JsonRecord, key: string, fallback: number) {
  const value = settings[key];
  const numberValue = typeof value === "number" ? value : typeof value === "string" ? Number(value) : fallback;
  if (!Number.isFinite(numberValue)) return fallback;
  return numberValue;
}

function dateSetting(settings: JsonRecord, key: string) {
  const value = settings[key];
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : new Date(value);
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function addMinutes(date: Date, minutes: number) {
  const next = new Date(date);
  next.setUTCMinutes(next.getUTCMinutes() + minutes);
  return next;
}

function parseScoreSummary(scoreSummary?: string) {
  const scores = (scoreSummary ?? "").match(/\d+(?:\.\d+)?/g)?.map((value) => Number(value)) ?? [];
  if (scores.length < 2 || scores.some((score) => !Number.isFinite(score))) return null;
  const [first, second] = scores;
  if (first === undefined || second === undefined) return null;
  return {
    winnerScore: Math.max(first, second),
    loserScore: Math.min(first, second),
    raw: scoreSummary ?? null
  };
}

function chunkEntries<T>(entries: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < entries.length; index += size) {
    chunks.push(entries.slice(index, index + size));
  }
  return chunks;
}

function buildRoundRobinPairings(entries: SeededEntry[]) {
  const entrants: Array<SeededEntry | null> = [...entries];
  if (entrants.length % 2 === 1) entrants.push(null);
  const rounds: Array<Array<[SeededEntry | null, SeededEntry | null]>> = [];
  const rotating = [...entrants];
  const roundTotal = rotating.length - 1;
  const half = rotating.length / 2;

  for (let roundIndex = 0; roundIndex < roundTotal; roundIndex += 1) {
    const pairings: Array<[SeededEntry | null, SeededEntry | null]> = [];
    for (let pairIndex = 0; pairIndex < half; pairIndex += 1) {
      const left = rotating[pairIndex] ?? null;
      const right = rotating[rotating.length - 1 - pairIndex] ?? null;
      if (left || right) pairings.push(roundIndex % 2 === 0 ? [left, right] : [right, left]);
    }
    rounds.push(pairings);
    const fixed = rotating[0]!;
    const tail = rotating.slice(1);
    const last = tail.pop();
    rotating.splice(0, rotating.length, fixed, last ?? null, ...tail);
  }

  return rounds;
}

function buildRepeatedRoundRobinPairings(entries: SeededEntry[], repeatRounds: number) {
  const baseRounds = buildRoundRobinPairings(entries);
  const rounds: Array<{
    cycle: number;
    cycleRound: number;
    pairings: Array<[SeededEntry | null, SeededEntry | null]>;
  }> = [];

  for (let cycle = 1; cycle <= repeatRounds; cycle += 1) {
    for (let roundIndex = 0; roundIndex < baseRounds.length; roundIndex += 1) {
      const pairings = baseRounds[roundIndex]!.map(([left, right]) =>
        cycle % 2 === 0 ? ([right, left] as [SeededEntry | null, SeededEntry | null]) : ([left, right] as [SeededEntry | null, SeededEntry | null])
      );
      rounds.push({ cycle, cycleRound: roundIndex + 1, pairings });
    }
  }

  return rounds;
}

async function createStandingRows(tournamentId: string, stageId: string, entries: SeededEntry[], client: Queryable) {
  for (const entry of entries) {
    await tournamentQueries.createStanding(
      {
        tournamentId,
        stageId,
        entryId: entry.id,
        rank: entry.seed,
        metadata: { initial_seed: entry.seed }
      },
      client
    );
  }
}

async function createTwoSideMatch(
  input: {
    tournamentId: string;
    stage: TournamentStage;
    round: TournamentRound;
    matchNumber: number;
    left?: MatchSlot | null;
    right?: MatchSlot | null;
    bracketPath?: string;
    scheduledAt?: Date;
    metadata?: JsonRecord;
  },
  client: Queryable
) {
  const match = await tournamentQueries.createMatch(
    {
      tournamentId: input.tournamentId,
      stageId: input.stage.id,
      roundId: input.round.id,
      matchNumber: input.matchNumber,
      bracketPath: input.bracketPath,
      scheduledAt: input.scheduledAt,
      metadata: input.metadata
    },
    client
  );

  await tournamentQueries.createMatchSide(
    {
      tournamentId: input.tournamentId,
      matchId: match.id,
      sideIndex: 1,
      entryId: input.left?.id,
      seed: input.left?.seed ?? undefined,
      metadata: input.left ? { source: "seed", seed: input.left.seed } : { source: "slot" }
    },
    client
  );
  await tournamentQueries.createMatchSide(
    {
      tournamentId: input.tournamentId,
      matchId: match.id,
      sideIndex: 2,
      entryId: input.right?.id,
      seed: input.right?.seed ?? undefined,
      metadata: input.right ? { source: "seed", seed: input.right.seed } : { source: "slot" }
    },
    client
  );

  return match;
}

async function advanceSingleEliminationWinner(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    winnerSide: TournamentMatchSideWithEntry;
    reason: string;
    actorUserId?: string;
  },
  client: Queryable
) {
  const nextSlot = nextSingleEliminationSlot(input.match);
  if (!nextSlot) return { advanced: false, completedTournament: true };

  const nextMatch = await tournamentQueries.findMatchByBracketPathForUpdate(
    {
      tournamentId: input.tournamentId,
      bracketPath: nextSlot.bracketPath
    },
    client
  );
  if (!nextMatch) return { advanced: false, completedTournament: true };

  await tournamentQueries.assignEntryToMatchSide(
    {
      matchId: nextMatch.id,
      sideIndex: nextSlot.sideIndex,
      entryId: input.winnerSide.entry_id!,
      seed: input.winnerSide.seed ?? undefined,
      metadata: {
        source_match_id: input.match.id,
        source_bracket_path: input.match.bracket_path,
        advancement_reason: input.reason,
        advanced_by_user_id: input.actorUserId ?? null
      }
    },
    client
  );

  const nextSides = await tournamentQueries.listMatchSidesWithEntries(nextMatch.id, client);
  const resolvedSides = nextSides.filter((side) => side.entry_id);
  if (resolvedSides.length === 2 && nextMatch.match_room_id === null && nextMatch.status === "scheduled") {
    await tournamentQueries.updateMatchStatus(
      {
        id: nextMatch.id,
        status: "scheduled",
        metadata: { ready_for_match_room_link: true }
      },
      client
    );
  }

  return { advanced: true, completedTournament: false };
}

async function completeSingleEliminationBye(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    entrantSide: TournamentMatchSideWithEntry;
    byeSide: TournamentMatchSideWithEntry;
  },
  client: Queryable
) {
  await tournamentQueries.updateMatchSideResult(
    {
      id: input.entrantSide.id,
      result: "won",
      isWinner: true,
      metadata: { auto_advanced_by_bye: true }
    },
    client
  );
  await tournamentQueries.updateMatchSideResult(
    {
      id: input.byeSide.id,
      result: "bye",
      isWinner: false,
      metadata: { bye_slot: true }
    },
    client
  );
  await tournamentQueries.updateMatchStatus(
    {
      id: input.match.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: `Bye advanced seed ${input.entrantSide.seed ?? "unknown"}.`,
      metadata: { completed_by_bye: true }
    },
    client
  );
  await advanceSingleEliminationWinner(
    {
      tournamentId: input.tournamentId,
      match: input.match,
      winnerSide: input.entrantSide,
      reason: "bye_auto_advance"
    },
    client
  );
}

async function advanceSingleEliminationLoserToBronze(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    loserSide: TournamentMatchSideWithEntry;
  },
  client: Queryable
) {
  const parsed = parseSingleEliminationPath(input.match.bracket_path);
  if (!parsed) return;
  const nextSlot = nextSingleEliminationSlot(input.match);
  if (!nextSlot) return;
  const nextMatch = await tournamentQueries.findMatchByBracketPathForUpdate(
    { tournamentId: input.tournamentId, bracketPath: nextSlot.bracketPath },
    client
  );
  if (nextMatch?.metadata?.final_match !== true) return;

  const bronzeMatch = await tournamentQueries.findMatchByBracketPathForUpdate(
    { tournamentId: input.tournamentId, bracketPath: "bronze:m1" },
    client
  );
  if (!bronzeMatch || !input.loserSide.entry_id) return;

  await tournamentQueries.assignEntryToMatchSide(
    {
      matchId: bronzeMatch.id,
      sideIndex: parsed.matchNumber % 2 === 1 ? 1 : 2,
      entryId: input.loserSide.entry_id,
      seed: input.loserSide.seed ?? undefined,
      metadata: {
        source_match_id: input.match.id,
        source_bracket_path: input.match.bracket_path,
        advancement_reason: "semifinal_loss_to_bronze"
      }
    },
    client
  );
}

async function applySingleEliminationApprovedResult(
  input: {
    matchRoomId: string;
    winnerParticipantId: string;
    participants: MatchParticipant[];
    actorUserId: string;
    resultClaimId: string;
    scoreSummary?: string;
  },
  client: Queryable
) {
  const tournamentMatch = await tournamentQueries.findMatchByRoomForUpdate(input.matchRoomId, client);
  if (!tournamentMatch) return { applied: false, reason: "not_tournament_match" };

  const tournament = await tournamentQueries.findByIdForUpdate(tournamentMatch.tournament_id, client);
  if (!tournament || tournament.format !== "single_elimination") {
    return { applied: false, reason: "not_single_elimination" };
  }
  if (tournamentMatch.status === "completed") {
    return { applied: false, reason: "already_completed" };
  }

  const winnerParticipant = input.participants.find((participant) => participant.id === input.winnerParticipantId);
  if (!winnerParticipant) throw new AppError("Approved winner participant was not found.", 409, "TOURNAMENT_WINNER_NOT_FOUND");

  const sides = await tournamentQueries.listMatchSidesWithEntries(tournamentMatch.id, client);
  const winnerSide = sides.find((side) => side.captain_user_id === winnerParticipant.user_id);
  if (!winnerSide?.entry_id) {
    throw new AppError("Approved winner is not attached to this tournament match.", 409, "TOURNAMENT_WINNER_NOT_IN_MATCH");
  }
  const loserSides = sides.filter((side) => side.id !== winnerSide.id && side.entry_id);
  const loserSide = loserSides[0];

  await tournamentQueries.updateMatchSideResult(
    {
      id: winnerSide.id,
      result: "won",
      isWinner: true,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId
      }
    },
    client
  );
  if (loserSide) {
    await tournamentQueries.updateMatchSideResult(
      {
        id: loserSide.id,
        result: "lost",
        isWinner: false,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId
        }
      },
      client
    );
  }

  await tournamentQueries.updateStandingRecord(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      entryId: winnerSide.entry_id,
      winsDelta: 1,
      pointsDelta: 3,
      metadata: { last_result_claim_id: input.resultClaimId }
    },
    client
  );
  if (loserSide?.entry_id) {
    await tournamentQueries.updateStandingRecord(
      {
        tournamentId: tournament.id,
        stageId: tournamentMatch.stage_id,
        entryId: loserSide.entry_id,
        lossesDelta: 1,
        metadata: { last_result_claim_id: input.resultClaimId }
      },
      client
    );
  }

  await tournamentQueries.updateMatchStatus(
    {
      id: tournamentMatch.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: input.scoreSummary,
      metadata: {
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        winner_seed: winnerSide.seed ?? null
      }
    },
    client
  );

  if (loserSide) {
    await advanceSingleEliminationLoserToBronze(
      {
        tournamentId: tournament.id,
        match: tournamentMatch,
        loserSide
      },
      client
    );
  }

  const advancement = await advanceSingleEliminationWinner(
    {
      tournamentId: tournament.id,
      match: tournamentMatch,
      winnerSide,
      reason: "result_approved",
      actorUserId: input.actorUserId
    },
    client
  );

  await tournamentQueries.createStateEvent(
    {
      tournamentId: tournament.id,
      fromStatus: tournament.status,
      toStatus: tournament.status,
      actorUserId: input.actorUserId,
      reason: "single_elimination_match_advanced",
      metadata: {
        tournament_match_id: tournamentMatch.id,
        match_room_id: input.matchRoomId,
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        advanced: advancement.advanced,
        completed_tournament_path: advancement.completedTournament
      }
    },
    client
  );

  return { applied: true, advanced: advancement.advanced };
}

async function maybeCompleteDoubleEliminationBye(
  input: {
    tournamentId: string;
    match: TournamentMatch;
  },
  client: Queryable
) {
  const currentMatch = await tournamentQueries.findMatchByBracketPathForUpdate(
    { tournamentId: input.tournamentId, bracketPath: input.match.bracket_path ?? "" },
    client
  );
  const match = currentMatch ?? input.match;
  if (match.status === "completed") return { completed: false };

  const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
  const entrantSides = sides.filter((side) => side.entry_id);
  const byeSides = sides.filter((side) => !side.entry_id && side.result === "bye");
  if (entrantSides.length === 0 && byeSides.length === 2) {
    await tournamentQueries.updateMatchStatus(
      {
        id: match.id,
        status: "completed",
        completedAt: new Date(),
        resultSummary: "No entrant advanced from bye-only double-elimination slot.",
        metadata: { completed_by_bye: true, bye_only_match: true, bracket_format: "double_elimination" }
      },
      client
    );

    const nextPath = jsonString(match.metadata?.next_winner_bracket_path);
    const nextSideIndex = jsonNumber(match.metadata?.next_winner_side_index);
    if (nextPath && nextSideIndex) {
      await markDoubleEliminationDropSlotAsBye(
        {
          tournamentId: input.tournamentId,
          bracketPath: nextPath,
          sideIndex: nextSideIndex,
          sourceMatch: match
        },
        client
      );
    }
    return { completed: true };
  }
  if (entrantSides.length !== 1 || byeSides.length !== 1) return { completed: false };

  await tournamentQueries.updateMatchSideResult(
    {
      id: entrantSides[0]!.id,
      result: "won",
      isWinner: true,
      metadata: { auto_advanced_by_bye: true, bracket_format: "double_elimination" }
    },
    client
  );
  await tournamentQueries.updateMatchStatus(
    {
      id: match.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: `Bye advanced seed ${entrantSides[0]!.seed ?? "unknown"}.`,
      metadata: { completed_by_bye: true, bracket_format: "double_elimination" }
    },
    client
  );

  await advanceDoubleEliminationWinner(
    {
      tournamentId: input.tournamentId,
      match,
      winnerSide: entrantSides[0]!,
      reason: "bye_auto_advance"
    },
    client
  );

  return { completed: true };
}

async function assignDoubleEliminationSlot(
  input: {
    tournamentId: string;
    bracketPath: string;
    sideIndex: number;
    entrySide: TournamentMatchSideWithEntry;
    reason: string;
    actorUserId?: string;
    sourceMatch: TournamentMatch;
  },
  client: Queryable
) {
  if (!input.entrySide.entry_id) return { assigned: false };
  const targetMatch = await tournamentQueries.findMatchByBracketPathForUpdate(
    { tournamentId: input.tournamentId, bracketPath: input.bracketPath },
    client
  );
  if (!targetMatch) return { assigned: false };

  await tournamentQueries.assignEntryToMatchSide(
    {
      matchId: targetMatch.id,
      sideIndex: input.sideIndex,
      entryId: input.entrySide.entry_id,
      seed: input.entrySide.seed ?? undefined,
      metadata: {
        source_match_id: input.sourceMatch.id,
        source_bracket_path: input.sourceMatch.bracket_path,
        advancement_reason: input.reason,
        advanced_by_user_id: input.actorUserId ?? null
      }
    },
    client
  );

  const nextSides = await tournamentQueries.listMatchSidesWithEntries(targetMatch.id, client);
  const resolvedSides = nextSides.filter((side) => side.entry_id);
  if (resolvedSides.length === 2 && targetMatch.match_room_id === null && targetMatch.status === "scheduled") {
    await tournamentQueries.updateMatchStatus(
      {
        id: targetMatch.id,
        status: "scheduled",
        metadata: { ready_for_match_room_link: true }
      },
      client
    );
  } else {
    await maybeCompleteDoubleEliminationBye({ tournamentId: input.tournamentId, match: targetMatch }, client);
  }

  return { assigned: true };
}

async function markDoubleEliminationDropSlotAsBye(
  input: {
    tournamentId: string;
    bracketPath: string;
    sideIndex: number;
    sourceMatch: TournamentMatch;
  },
  client: Queryable
) {
  const targetMatch = await tournamentQueries.findMatchByBracketPathForUpdate(
    { tournamentId: input.tournamentId, bracketPath: input.bracketPath },
    client
  );
  if (!targetMatch) return;
  const sides = await tournamentQueries.listMatchSidesWithEntries(targetMatch.id, client);
  const targetSide = sides.find((side) => side.side_index === input.sideIndex && !side.entry_id);
  if (!targetSide) return;

  await tournamentQueries.updateMatchSideResult(
    {
      id: targetSide.id,
      result: "bye",
      isWinner: false,
      metadata: {
        missing_source_match_id: input.sourceMatch.id,
        missing_source_bracket_path: input.sourceMatch.bracket_path,
        advancement_reason: "source_bye_no_loser"
      }
    },
    client
  );
  await maybeCompleteDoubleEliminationBye({ tournamentId: input.tournamentId, match: targetMatch }, client);
}

async function advanceDoubleEliminationWinner(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    winnerSide: TournamentMatchSideWithEntry;
    loserSide?: TournamentMatchSideWithEntry;
    reason: string;
    actorUserId?: string;
  },
  client: Queryable
) {
  const resetPath = jsonString(input.match.metadata?.reset_match_path);
  if (input.match.bracket_path === "grand_final:m1" && resetPath && input.winnerSide.side_index === 2 && input.loserSide?.entry_id) {
    await assignDoubleEliminationSlot(
      {
        tournamentId: input.tournamentId,
        bracketPath: resetPath,
        sideIndex: 1,
        entrySide: input.loserSide,
        reason: "grand_final_reset_winners_side_first_loss",
        actorUserId: input.actorUserId,
        sourceMatch: input.match
      },
      client
    );
    await assignDoubleEliminationSlot(
      {
        tournamentId: input.tournamentId,
        bracketPath: resetPath,
        sideIndex: 2,
        entrySide: input.winnerSide,
        reason: "grand_final_reset_losers_side_win",
        actorUserId: input.actorUserId,
        sourceMatch: input.match
      },
      client
    );
    return { advanced: true, completedTournament: false, resetRequired: true };
  }

  const nextPath = jsonString(input.match.metadata?.next_winner_bracket_path);
  const nextSideIndex = jsonNumber(input.match.metadata?.next_winner_side_index);
  if (!nextPath || !nextSideIndex) return { advanced: false, completedTournament: true, resetRequired: false };

  const assignment = await assignDoubleEliminationSlot(
    {
      tournamentId: input.tournamentId,
      bracketPath: nextPath,
      sideIndex: nextSideIndex,
      entrySide: input.winnerSide,
      reason: input.reason,
      actorUserId: input.actorUserId,
      sourceMatch: input.match
    },
    client
  );

  return { advanced: assignment.assigned, completedTournament: !assignment.assigned, resetRequired: false };
}

async function advanceDoubleEliminationLoser(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    loserSide?: TournamentMatchSideWithEntry;
    reason: string;
    actorUserId?: string;
  },
  client: Queryable
) {
  const loserPath = jsonString(input.match.metadata?.loser_bracket_path);
  const loserSideIndex = jsonNumber(input.match.metadata?.loser_side_index);
  if (!loserPath || !loserSideIndex || !input.loserSide?.entry_id) {
    return { advanced: false, eliminated: Boolean(input.loserSide?.entry_id) };
  }

  const assignment = await assignDoubleEliminationSlot(
    {
      tournamentId: input.tournamentId,
      bracketPath: loserPath,
      sideIndex: loserSideIndex,
      entrySide: input.loserSide,
      reason: input.reason,
      actorUserId: input.actorUserId,
      sourceMatch: input.match
    },
    client
  );

  return { advanced: assignment.assigned, eliminated: !assignment.assigned };
}

async function completeDoubleEliminationBye(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    entrantSide: TournamentMatchSideWithEntry;
    byeSide: TournamentMatchSideWithEntry;
  },
  client: Queryable
) {
  await tournamentQueries.updateMatchSideResult(
    {
      id: input.byeSide.id,
      result: "bye",
      isWinner: false,
      metadata: { bye_slot: true, bracket_format: "double_elimination" }
    },
    client
  );
  await maybeCompleteDoubleEliminationBye({ tournamentId: input.tournamentId, match: input.match }, client);

  const loserPath = jsonString(input.match.metadata?.loser_bracket_path);
  const loserSideIndex = jsonNumber(input.match.metadata?.loser_side_index);
  if (loserPath && loserSideIndex) {
    await markDoubleEliminationDropSlotAsBye(
      {
        tournamentId: input.tournamentId,
        bracketPath: loserPath,
        sideIndex: loserSideIndex,
        sourceMatch: input.match
      },
      client
    );
  }
}

async function applyDoubleEliminationApprovedResult(
  input: {
    matchRoomId: string;
    winnerParticipantId: string;
    participants: MatchParticipant[];
    actorUserId: string;
    resultClaimId: string;
    scoreSummary?: string;
  },
  client: Queryable
) {
  const tournamentMatch = await tournamentQueries.findMatchByRoomForUpdate(input.matchRoomId, client);
  if (!tournamentMatch) return { applied: false, reason: "not_tournament_match" };

  const tournament = await tournamentQueries.findByIdForUpdate(tournamentMatch.tournament_id, client);
  if (!tournament || tournament.format !== "double_elimination") {
    return { applied: false, reason: "not_double_elimination" };
  }
  if (tournamentMatch.status === "completed") {
    return { applied: false, reason: "already_completed" };
  }

  const winnerParticipant = input.participants.find((participant) => participant.id === input.winnerParticipantId);
  if (!winnerParticipant) throw new AppError("Approved winner participant was not found.", 409, "TOURNAMENT_WINNER_NOT_FOUND");

  const sides = await tournamentQueries.listMatchSidesWithEntries(tournamentMatch.id, client);
  const winnerSide = sides.find((side) => side.captain_user_id === winnerParticipant.user_id);
  if (!winnerSide?.entry_id) {
    throw new AppError("Approved winner is not attached to this tournament match.", 409, "TOURNAMENT_WINNER_NOT_IN_MATCH");
  }
  const loserSide = sides.find((side) => side.id !== winnerSide.id && side.entry_id);

  await tournamentQueries.updateMatchSideResult(
    {
      id: winnerSide.id,
      result: "won",
      isWinner: true,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId
      }
    },
    client
  );
  if (loserSide) {
    await tournamentQueries.updateMatchSideResult(
      {
        id: loserSide.id,
        result: "lost",
        isWinner: false,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId
        }
      },
      client
    );
  }

  await tournamentQueries.updateStandingRecord(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      entryId: winnerSide.entry_id,
      winsDelta: 1,
      pointsDelta: 3,
      metadata: { last_result_claim_id: input.resultClaimId }
    },
    client
  );
  if (loserSide?.entry_id) {
    await tournamentQueries.updateStandingRecord(
      {
        tournamentId: tournament.id,
        stageId: tournamentMatch.stage_id,
        entryId: loserSide.entry_id,
        lossesDelta: 1,
        metadata: { last_result_claim_id: input.resultClaimId }
      },
      client
    );
  }

  await tournamentQueries.updateMatchStatus(
    {
      id: tournamentMatch.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: input.scoreSummary,
      metadata: {
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        winner_seed: winnerSide.seed ?? null,
        bracket_format: "double_elimination"
      }
    },
    client
  );

  const winnerAdvancement = await advanceDoubleEliminationWinner(
    {
      tournamentId: tournament.id,
      match: tournamentMatch,
      winnerSide,
      loserSide,
      reason: "result_approved",
      actorUserId: input.actorUserId
    },
    client
  );
  const loserAdvancement =
    tournamentMatch.bracket_path === "grand_final:m1" && winnerAdvancement.resetRequired
      ? { advanced: false, eliminated: false }
      : await advanceDoubleEliminationLoser(
          {
            tournamentId: tournament.id,
            match: tournamentMatch,
            loserSide,
            reason: "result_approved_loss",
            actorUserId: input.actorUserId
          },
          client
        );

  await tournamentQueries.createStateEvent(
    {
      tournamentId: tournament.id,
      fromStatus: tournament.status,
      toStatus: tournament.status,
      actorUserId: input.actorUserId,
      reason: winnerAdvancement.resetRequired
        ? "double_elimination_grand_final_reset_required"
        : "double_elimination_match_advanced",
      metadata: {
        tournament_match_id: tournamentMatch.id,
        match_room_id: input.matchRoomId,
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        loser_entry_id: loserSide?.entry_id ?? null,
        winner_advanced: winnerAdvancement.advanced,
        loser_advanced: loserAdvancement.advanced,
        loser_eliminated: loserAdvancement.eliminated,
        reset_required: winnerAdvancement.resetRequired,
        completed_tournament_path: winnerAdvancement.completedTournament
      }
    },
    client
  );

  return { applied: true, advanced: winnerAdvancement.advanced || loserAdvancement.advanced };
}

async function updateRoundRobinStandingForResult(
  input: {
    tournamentId: string;
    stageId: string;
    entrySide: TournamentMatchSideWithEntry;
    opponentSide: TournamentMatchSideWithEntry;
    result: "win" | "loss";
    scoreFor: number | null;
    scoreAgainst: number | null;
    points: number;
    resultClaimId: string;
  },
  standingsByEntry: Map<string, TournamentStanding>,
  client: Queryable
) {
  if (!input.entrySide.entry_id) return;
  const standing = standingsByEntry.get(input.entrySide.entry_id);
  const currentMatches = standing ? numericTiebreaker(standing, "matches_played") : 0;
  const currentPointsFor = standing ? numericTiebreaker(standing, "points_for") : 0;
  const currentPointsAgainst = standing ? numericTiebreaker(standing, "points_against") : 0;
  const currentHeadToHeadWins = standing ? numericTiebreaker(standing, "head_to_head_wins") : 0;
  const nextMatches = currentMatches + 1;
  const nextPointsFor = currentPointsFor + (input.scoreFor ?? 0);
  const nextPointsAgainst = currentPointsAgainst + (input.scoreAgainst ?? 0);
  const nextWins = (standing?.wins ?? 0) + (input.result === "win" ? 1 : 0);

  const updated = await tournamentQueries.updateStandingRecord(
    {
      tournamentId: input.tournamentId,
      stageId: input.stageId,
      entryId: input.entrySide.entry_id,
      winsDelta: input.result === "win" ? 1 : 0,
      lossesDelta: input.result === "loss" ? 1 : 0,
      pointsDelta: input.points,
      tiebreakers: {
        matches_played: nextMatches,
        win_percentage: nextMatches > 0 ? Number((nextWins / nextMatches).toFixed(4)) : 0,
        points_for: nextPointsFor,
        points_against: nextPointsAgainst,
        score_diff: nextPointsFor - nextPointsAgainst,
        head_to_head_wins: currentHeadToHeadWins + (input.result === "win" ? 1 : 0),
        last_opponent_entry_id: input.opponentSide.entry_id ?? null
      },
      metadata: { last_result_claim_id: input.resultClaimId }
    },
    client
  );
  standingsByEntry.set(input.entrySide.entry_id, updated);
}

async function rerankRoundRobinStandings(
  input: {
    tournamentId: string;
    stageId: string;
    settings: JsonRecord;
  },
  client: Queryable
) {
  const standings = await tournamentQueries.listStageStandingsForUpdate(
    { tournamentId: input.tournamentId, stageId: input.stageId },
    client
  );
  const tiebreakers = Array.isArray(input.settings.tie_breakers)
    ? input.settings.tie_breakers
    : ["points", "wins", "head_to_head_wins", "score_diff", "points_for", "losses", "seed"];

  const sorted = [...standings].sort((left, right) => {
    for (const tiebreaker of tiebreakers) {
      if (tiebreaker === "points" && left.points !== right.points) return right.points - left.points;
      if (tiebreaker === "wins" && left.wins !== right.wins) return right.wins - left.wins;
      if (tiebreaker === "draws" && left.draws !== right.draws) return right.draws - left.draws;
      if (tiebreaker === "losses" && left.losses !== right.losses) return left.losses - right.losses;
      if (tiebreaker === "head_to_head_wins") {
        const diff = numericTiebreaker(right, "head_to_head_wins") - numericTiebreaker(left, "head_to_head_wins");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "score_diff") {
        const diff = numericTiebreaker(right, "score_diff") - numericTiebreaker(left, "score_diff");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "points_for") {
        const diff = numericTiebreaker(right, "points_for") - numericTiebreaker(left, "points_for");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "points_against") {
        const diff = numericTiebreaker(left, "points_against") - numericTiebreaker(right, "points_against");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "seed") {
        const leftSeed = typeof left.metadata.initial_seed === "number" ? left.metadata.initial_seed : Number.MAX_SAFE_INTEGER;
        const rightSeed = typeof right.metadata.initial_seed === "number" ? right.metadata.initial_seed : Number.MAX_SAFE_INTEGER;
        if (leftSeed !== rightSeed) return leftSeed - rightSeed;
      }
    }
    return left.entry_id.localeCompare(right.entry_id);
  });

  for (let index = 0; index < sorted.length; index += 1) {
    const standing = sorted[index]!;
    await tournamentQueries.updateStandingRankAndTiebreakers(
      {
        id: standing.id,
        rank: index + 1,
        tiebreakers: {
          tie_breaker_order: tiebreakers,
          rank_recalculated_at: new Date().toISOString()
        }
      },
      client
    );
  }
}

function sortedSwissStandings(standings: TournamentStanding[], settings: JsonRecord) {
  const tiebreakers = Array.isArray(settings.tie_breakers)
    ? settings.tie_breakers
    : ["points", "wins", "buchholz", "opponent_match_win_percentage", "score_diff", "points_for", "losses", "seed"];

  return [...standings].sort((left, right) => {
    for (const tiebreaker of tiebreakers) {
      if (tiebreaker === "points" && left.points !== right.points) return right.points - left.points;
      if (tiebreaker === "wins" && left.wins !== right.wins) return right.wins - left.wins;
      if (tiebreaker === "losses" && left.losses !== right.losses) return left.losses - right.losses;
      if (tiebreaker === "buchholz") {
        const diff = numericTiebreaker(right, "buchholz") - numericTiebreaker(left, "buchholz");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "opponent_match_win_percentage") {
        const diff = numericTiebreaker(right, "opponent_match_win_percentage") - numericTiebreaker(left, "opponent_match_win_percentage");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "score_diff") {
        const diff = numericTiebreaker(right, "score_diff") - numericTiebreaker(left, "score_diff");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "points_for") {
        const diff = numericTiebreaker(right, "points_for") - numericTiebreaker(left, "points_for");
        if (diff !== 0) return diff;
      }
      if (tiebreaker === "seed") {
        const leftSeed = typeof left.metadata.initial_seed === "number" ? left.metadata.initial_seed : Number.MAX_SAFE_INTEGER;
        const rightSeed = typeof right.metadata.initial_seed === "number" ? right.metadata.initial_seed : Number.MAX_SAFE_INTEGER;
        if (leftSeed !== rightSeed) return leftSeed - rightSeed;
      }
    }
    return left.entry_id.localeCompare(right.entry_id);
  });
}

function swissPairingHistory(sides: TournamentMatchSideForStage[]) {
  const byMatch = new Map<string, TournamentMatchSideForStage[]>();
  for (const side of sides) {
    const matchSides = byMatch.get(side.tournament_match_id) ?? [];
    matchSides.push(side);
    byMatch.set(side.tournament_match_id, matchSides);
  }

  const played = new Map<string, Set<string>>();
  const byeEntryIds = new Set<string>();
  for (const matchSides of byMatch.values()) {
    const entrants = matchSides.filter((side) => side.entry_id);
    if (entrants.length === 1 && matchSides.some((side) => side.result === "bye")) {
      byeEntryIds.add(entrants[0]!.entry_id!);
      continue;
    }
    if (entrants.length !== 2) continue;
    const [left, right] = entrants;
    if (!left?.entry_id || !right?.entry_id) continue;
    const leftOpponents = played.get(left.entry_id) ?? new Set<string>();
    const rightOpponents = played.get(right.entry_id) ?? new Set<string>();
    leftOpponents.add(right.entry_id);
    rightOpponents.add(left.entry_id);
    played.set(left.entry_id, leftOpponents);
    played.set(right.entry_id, rightOpponents);
  }

  return { played, byeEntryIds };
}

function swissMatchSlotFromStanding(standing: TournamentStanding): MatchSlot {
  return {
    id: standing.entry_id,
    seed: typeof standing.metadata.initial_seed === "number" ? standing.metadata.initial_seed : standing.rank
  };
}

function buildSwissPairings(
  standings: TournamentStanding[],
  sides: TournamentMatchSideForStage[],
  settings: JsonRecord
) {
  const ordered = sortedSwissStandings(standings, settings);
  const { played, byeEntryIds } = swissPairingHistory(sides);
  const available = [...ordered];
  let bye: TournamentStanding | null = null;

  if (available.length % 2 === 1) {
    const byeIndexFromBottom = [...available]
      .reverse()
      .findIndex((standing) => !byeEntryIds.has(standing.entry_id));
    const byeIndex = byeIndexFromBottom === -1 ? available.length - 1 : available.length - 1 - byeIndexFromBottom;
    bye = available.splice(byeIndex, 1)[0] ?? null;
  }

  const pairings: Array<{ left: TournamentStanding; right: TournamentStanding; repeatPairing: boolean }> = [];
  while (available.length > 1) {
    const left = available.shift()!;
    const opponentIndex = available.findIndex((candidate) => !played.get(left.entry_id)?.has(candidate.entry_id));
    const selectedIndex = opponentIndex === -1 ? 0 : opponentIndex;
    const right = available.splice(selectedIndex, 1)[0]!;
    pairings.push({
      left,
      right,
      repeatPairing: played.get(left.entry_id)?.has(right.entry_id) ?? false
    });
  }

  return { pairings, bye };
}

async function updateSwissByeStanding(
  input: {
    tournamentId: string;
    stageId: string;
    standing: TournamentStanding;
    points: number;
    roundNumber: number;
  },
  client: Queryable
) {
  const currentMatches = numericTiebreaker(input.standing, "matches_played");
  const currentByes = numericTiebreaker(input.standing, "swiss_byes");
  await tournamentQueries.updateStandingRecord(
    {
      tournamentId: input.tournamentId,
      stageId: input.stageId,
      entryId: input.standing.entry_id,
      winsDelta: 1,
      pointsDelta: input.points,
      tiebreakers: {
        matches_played: currentMatches + 1,
        swiss_byes: currentByes + 1,
        last_bye_round: input.roundNumber
      },
      metadata: { swiss_bye_round: input.roundNumber }
    },
    client
  );
}

async function rerankSwissStandings(
  input: {
    tournamentId: string;
    stageId: string;
    settings: JsonRecord;
  },
  client: Queryable
) {
  const standings = await tournamentQueries.listStageStandingsForUpdate(
    { tournamentId: input.tournamentId, stageId: input.stageId },
    client
  );
  const sides = await tournamentQueries.listStageMatchSidesWithEntries(
    { tournamentId: input.tournamentId, stageId: input.stageId },
    client
  );
  const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));
  const byMatch = new Map<string, TournamentMatchSideForStage[]>();
  for (const side of sides) {
    const matchSides = byMatch.get(side.tournament_match_id) ?? [];
    matchSides.push(side);
    byMatch.set(side.tournament_match_id, matchSides);
  }

  const opponentsByEntry = new Map<string, Set<string>>();
  for (const matchSides of byMatch.values()) {
    const entrants = matchSides.filter((side) => side.entry_id);
    if (entrants.length !== 2) continue;
    const [left, right] = entrants;
    if (!left?.entry_id || !right?.entry_id) continue;
    const leftOpponents = opponentsByEntry.get(left.entry_id) ?? new Set<string>();
    const rightOpponents = opponentsByEntry.get(right.entry_id) ?? new Set<string>();
    leftOpponents.add(right.entry_id);
    rightOpponents.add(left.entry_id);
    opponentsByEntry.set(left.entry_id, leftOpponents);
    opponentsByEntry.set(right.entry_id, rightOpponents);
  }

  const enriched: TournamentStanding[] = [];
  for (const standing of standings) {
    const opponents = [...(opponentsByEntry.get(standing.entry_id) ?? new Set<string>())]
      .map((entryId) => standingsByEntry.get(entryId))
      .filter((item): item is TournamentStanding => Boolean(item));
    const buchholz = opponents.reduce((total, opponent) => total + opponent.points, 0);
    const opponentMatchWinPercentage = opponents.length
      ? opponents.reduce((total, opponent) => {
          const matches = numericTiebreaker(opponent, "matches_played");
          return total + (matches > 0 ? opponent.wins / matches : 0);
        }, 0) / opponents.length
      : 0;

    const updated = await tournamentQueries.updateStandingRankAndTiebreakers(
      {
        id: standing.id,
        rank: standing.rank ?? standings.length,
        tiebreakers: {
          buchholz,
          opponent_match_win_percentage: Number(opponentMatchWinPercentage.toFixed(4)),
          opponents_played: opponents.map((opponent) => opponent.entry_id),
          tie_breaker_order: Array.isArray(input.settings.tie_breakers)
            ? input.settings.tie_breakers
            : ["points", "wins", "buchholz", "opponent_match_win_percentage", "score_diff", "points_for", "losses", "seed"]
        }
      },
      client
    );
    enriched.push(updated);
  }

  const sorted = sortedSwissStandings(enriched, input.settings);
  for (let index = 0; index < sorted.length; index += 1) {
    const standing = sorted[index]!;
    await tournamentQueries.updateStandingRankAndTiebreakers(
      {
        id: standing.id,
        rank: index + 1,
        tiebreakers: { rank_recalculated_at: new Date().toISOString() }
      },
      client
    );
  }
}

async function createSwissRoundMatches(
  input: {
    tournamentId: string;
    stage: TournamentStage;
    round: TournamentRound;
    standings: TournamentStanding[];
    priorSides: TournamentMatchSideForStage[];
    settings: JsonRecord;
  },
  client: Queryable
) {
  const existingMatches = await tournamentQueries.listMatchesForRoundForUpdate(input.round.id, client);
  if (existingMatches.length > 0) return { created: 0, byeCreated: false };

  const { pairings, bye } = buildSwissPairings(input.standings, input.priorSides, input.settings);
  let matchTotal = 0;
  for (let index = 0; index < pairings.length; index += 1) {
    const pairing = pairings[index]!;
    await createTwoSideMatch(
      {
        tournamentId: input.tournamentId,
        stage: input.stage,
        round: input.round,
        matchNumber: index + 1,
        left: swissMatchSlotFromStanding(pairing.left),
        right: swissMatchSlotFromStanding(pairing.right),
        bracketPath: `swiss:r${input.round.round_number}:m${index + 1}`,
        metadata: {
          pairing_policy: "record_score_no_repeat",
          dynamic_pairing: input.round.round_number > 1,
          swiss_round: input.round.round_number,
          left_points: pairing.left.points,
          right_points: pairing.right.points,
          left_record: `${pairing.left.wins}-${pairing.left.losses}-${pairing.left.draws}`,
          right_record: `${pairing.right.wins}-${pairing.right.losses}-${pairing.right.draws}`,
          repeat_pairing: pairing.repeatPairing
        }
      },
      client
    );
    matchTotal += 1;
  }

  if (bye) {
    const byeMatch = await createTwoSideMatch(
      {
        tournamentId: input.tournamentId,
        stage: input.stage,
        round: input.round,
        matchNumber: pairings.length + 1,
        left: swissMatchSlotFromStanding(bye),
        right: null,
        bracketPath: `swiss:r${input.round.round_number}:bye`,
        metadata: {
          pairing_policy: "swiss_bye",
          swiss_round: input.round.round_number,
          bye_entry_id: bye.entry_id,
          bye_points: pointsSetting(input.settings, "bye_points", pointsSetting(input.settings, "win_points", 3))
        }
      },
      client
    );
    const byeSides = await tournamentQueries.listMatchSidesWithEntries(byeMatch.id, client);
    const entrantSide = byeSides.find((side) => side.entry_id);
    const emptySide = byeSides.find((side) => !side.entry_id);
    if (entrantSide) {
      await tournamentQueries.updateMatchSideResult(
        {
          id: entrantSide.id,
          result: "won",
          isWinner: true,
          metadata: { swiss_bye: true, round_number: input.round.round_number }
        },
        client
      );
    }
    if (emptySide) {
      await tournamentQueries.updateMatchSideResult(
        {
          id: emptySide.id,
          result: "bye",
          isWinner: false,
          metadata: { bye_slot: true, round_number: input.round.round_number }
        },
        client
      );
    }
    await tournamentQueries.updateMatchStatus(
      {
        id: byeMatch.id,
        status: "completed",
        completedAt: new Date(),
        resultSummary: "Swiss bye.",
        metadata: { swiss_bye: true, bye_entry_id: bye.entry_id }
      },
      client
    );
    await updateSwissByeStanding(
      {
        tournamentId: input.tournamentId,
        stageId: input.stage.id,
        standing: bye,
        points: pointsSetting(input.settings, "bye_points", pointsSetting(input.settings, "win_points", 3)),
        roundNumber: input.round.round_number
      },
      client
    );
    matchTotal += 1;
  }

  await rerankSwissStandings(
    {
      tournamentId: input.tournamentId,
      stageId: input.stage.id,
      settings: input.settings
    },
    client
  );

  return { created: matchTotal, byeCreated: Boolean(bye) };
}

async function maybeCompleteLeagueSeason(
  input: {
    tournamentId: string;
    tournamentStatus: TournamentStatus;
    format: TournamentFormat;
    stageId: string;
    roundId: string;
    actorUserId: string;
    resultClaimId: string;
  },
  client: Queryable
) {
  if (!["league", "season"].includes(input.format)) {
    return { completed: false, reason: "not_league_or_season" };
  }

  const currentRoundMatches = await tournamentQueries.listMatchesForRoundForUpdate(input.roundId, client);
  const currentRoundComplete = currentRoundMatches.length > 0 && currentRoundMatches.every((match) => match.status === "completed");
  if (currentRoundComplete) {
    await tournamentQueries.updateRoundStatus(
      {
        id: input.roundId,
        status: "completed",
        completedAt: new Date(),
        metadata: { completed_by_result_claim_id: input.resultClaimId }
      },
      client
    );
  }

  const rounds = await tournamentQueries.listRoundsForStageForUpdate(input.stageId, client);
  let totalMatches = 0;
  let completedMatches = 0;
  for (const round of rounds) {
    const matches = await tournamentQueries.listMatchesForRoundForUpdate(round.id, client);
    totalMatches += matches.length;
    completedMatches += matches.filter((match) => match.status === "completed").length;
  }

  if (totalMatches === 0 || completedMatches < totalMatches) {
    return {
      completed: false,
      reason: "season_in_progress",
      total_matches: totalMatches,
      completed_matches: completedMatches,
      current_round_completed: currentRoundComplete
    };
  }

  await tournamentQueries.updateStageStatus(
    {
      id: input.stageId,
      status: "completed",
      completedAt: new Date(),
      settings: {
        completed_matches: completedMatches,
        completed_at: new Date().toISOString(),
        completion_reason: `${input.format}_schedule_completed`
      }
    },
    client
  );

  let toStatus: TournamentStatus | null = null;
  if (input.tournamentStatus === "in_progress") {
    toStatus = "settlement_pending";
    await tournamentQueries.updateStatus(input.tournamentId, toStatus, client);
  }

  return {
    completed: true,
    reason: `${input.format}_schedule_completed`,
    total_matches: totalMatches,
    completed_matches: completedMatches,
    fromStatus: toStatus ? input.tournamentStatus : null,
    toStatus
  };
}

async function applyRoundRobinApprovedResult(
  input: {
    matchRoomId: string;
    winnerParticipantId: string;
    participants: MatchParticipant[];
    actorUserId: string;
    resultClaimId: string;
    scoreSummary?: string;
  },
  client: Queryable
) {
  const tournamentMatch = await tournamentQueries.findMatchByRoomForUpdate(input.matchRoomId, client);
  if (!tournamentMatch) return { applied: false, reason: "not_tournament_match" };

  const tournament = await tournamentQueries.findByIdForUpdate(tournamentMatch.tournament_id, client);
  if (!tournament || !["round_robin", "league", "season"].includes(tournament.format)) {
    return { applied: false, reason: "not_table_format" };
  }
  if (tournamentMatch.status === "completed") {
    return { applied: false, reason: "already_completed" };
  }

  const winnerParticipant = input.participants.find((participant) => participant.id === input.winnerParticipantId);
  if (!winnerParticipant) throw new AppError("Approved winner participant was not found.", 409, "TOURNAMENT_WINNER_NOT_FOUND");

  const sides = await tournamentQueries.listMatchSidesWithEntries(tournamentMatch.id, client);
  const winnerSide = sides.find((side) => side.captain_user_id === winnerParticipant.user_id);
  if (!winnerSide?.entry_id) {
    throw new AppError("Approved winner is not attached to this tournament match.", 409, "TOURNAMENT_WINNER_NOT_IN_MATCH");
  }
  const loserSide = sides.find((side) => side.id !== winnerSide.id && side.entry_id);
  if (!loserSide?.entry_id) {
    throw new AppError("Round-robin results require two tournament entrants.", 409, "TOURNAMENT_ROUND_ROBIN_SIDE_MISSING");
  }

  const score = parseScoreSummary(input.scoreSummary);
  const winPoints = pointsSetting(tournament.settings ?? {}, "win_points", 3);
  const standings = await tournamentQueries.listStageStandingsForUpdate(
    { tournamentId: tournament.id, stageId: tournamentMatch.stage_id },
    client
  );
  const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));

  await tournamentQueries.updateMatchSideResult(
    {
      id: winnerSide.id,
      result: "won",
      isWinner: true,
      score: score?.winnerScore,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId
      }
    },
    client
  );
  await tournamentQueries.updateMatchSideResult(
    {
      id: loserSide.id,
      result: "lost",
      isWinner: false,
      score: score?.loserScore,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId
      }
    },
    client
  );

  await updateRoundRobinStandingForResult(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      entrySide: winnerSide,
      opponentSide: loserSide,
      result: "win",
      scoreFor: score?.winnerScore ?? null,
      scoreAgainst: score?.loserScore ?? null,
      points: winPoints,
      resultClaimId: input.resultClaimId
    },
    standingsByEntry,
    client
  );
  await updateRoundRobinStandingForResult(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      entrySide: loserSide,
      opponentSide: winnerSide,
      result: "loss",
      scoreFor: score?.loserScore ?? null,
      scoreAgainst: score?.winnerScore ?? null,
      points: pointsSetting(tournament.settings ?? {}, "loss_points", 0),
      resultClaimId: input.resultClaimId
    },
    standingsByEntry,
    client
  );

  await tournamentQueries.updateMatchStatus(
    {
      id: tournamentMatch.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: input.scoreSummary,
      metadata: {
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        winner_seed: winnerSide.seed ?? null,
        bracket_format: "round_robin",
        score_summary: score?.raw ?? input.scoreSummary ?? null
      }
    },
    client
  );

  await rerankRoundRobinStandings(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      settings: tournament.settings ?? {}
    },
    client
  );

  const seasonCompletion = await maybeCompleteLeagueSeason(
    {
      tournamentId: tournament.id,
      tournamentStatus: tournament.status,
      format: tournament.format,
      stageId: tournamentMatch.stage_id,
      roundId: tournamentMatch.round_id,
      actorUserId: input.actorUserId,
      resultClaimId: input.resultClaimId
    },
    client
  );

  await tournamentQueries.createStateEvent(
    {
      tournamentId: tournament.id,
      fromStatus: seasonCompletion.fromStatus ?? tournament.status,
      toStatus: seasonCompletion.toStatus ?? tournament.status,
      actorUserId: input.actorUserId,
      reason: seasonCompletion.completed ? `${tournament.format}_completed` : `${tournament.format}_table_updated`,
      metadata: {
        tournament_match_id: tournamentMatch.id,
        match_room_id: input.matchRoomId,
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        loser_entry_id: loserSide.entry_id,
        win_points: winPoints,
        tie_breakers: tournament.settings?.tie_breakers ?? null,
        season_completion: seasonCompletion
      }
    },
    client
  );

  return { applied: true, advanced: false, standingsUpdated: true, completed: seasonCompletion.completed };
}

async function maybeGenerateNextSwissRound(
  input: {
    tournamentId: string;
    stageId: string;
    currentRoundId: string;
    settings: JsonRecord;
    actorUserId: string;
  },
  client: Queryable
) {
  const rounds = await tournamentQueries.listRoundsForStageForUpdate(input.stageId, client);
  const currentRound = rounds.find((round) => round.id === input.currentRoundId);
  if (!currentRound) return { generated: false, reason: "round_not_found" };

  const currentRoundMatches = await tournamentQueries.listMatchesForRoundForUpdate(currentRound.id, client);
  if (!currentRoundMatches.length || currentRoundMatches.some((match) => match.status !== "completed")) {
    return { generated: false, reason: "current_round_incomplete" };
  }

  const nextRound = rounds.find((round) => round.round_number === currentRound.round_number + 1);
  if (!nextRound) return { generated: false, reason: "swiss_complete" };
  const stage = await tournamentQueries.findStageForUpdate(input.stageId, client);
  if (!stage) return { generated: false, reason: "stage_not_found" };

  const standings = await tournamentQueries.listStageStandingsForUpdate(
    { tournamentId: input.tournamentId, stageId: input.stageId },
    client
  );
  const priorSides = await tournamentQueries.listStageMatchSidesWithEntries(
    { tournamentId: input.tournamentId, stageId: input.stageId },
    client
  );
  const result = await createSwissRoundMatches(
    {
      tournamentId: input.tournamentId,
      stage,
      round: nextRound,
      standings,
      priorSides,
      settings: input.settings
    },
    client
  );

  return {
    generated: result.created > 0,
    reason: result.created > 0 ? "next_round_generated" : "next_round_already_generated",
    nextRoundNumber: nextRound.round_number,
    matchesCreated: result.created,
    byeCreated: result.byeCreated
  };
}

async function applySwissApprovedResult(
  input: {
    matchRoomId: string;
    winnerParticipantId: string;
    participants: MatchParticipant[];
    actorUserId: string;
    resultClaimId: string;
    scoreSummary?: string;
  },
  client: Queryable
) {
  const tournamentMatch = await tournamentQueries.findMatchByRoomForUpdate(input.matchRoomId, client);
  if (!tournamentMatch) return { applied: false, reason: "not_tournament_match" };

  const tournament = await tournamentQueries.findByIdForUpdate(tournamentMatch.tournament_id, client);
  if (!tournament || tournament.format !== "swiss") {
    return { applied: false, reason: "not_swiss" };
  }
  if (tournamentMatch.status === "completed") {
    return { applied: false, reason: "already_completed" };
  }

  const winnerParticipant = input.participants.find((participant) => participant.id === input.winnerParticipantId);
  if (!winnerParticipant) throw new AppError("Approved winner participant was not found.", 409, "TOURNAMENT_WINNER_NOT_FOUND");

  const sides = await tournamentQueries.listMatchSidesWithEntries(tournamentMatch.id, client);
  const winnerSide = sides.find((side) => side.captain_user_id === winnerParticipant.user_id);
  if (!winnerSide?.entry_id) {
    throw new AppError("Approved winner is not attached to this tournament match.", 409, "TOURNAMENT_WINNER_NOT_IN_MATCH");
  }
  const loserSide = sides.find((side) => side.id !== winnerSide.id && side.entry_id);
  if (!loserSide?.entry_id) {
    throw new AppError("Swiss results require two tournament entrants.", 409, "TOURNAMENT_SWISS_SIDE_MISSING");
  }

  const score = parseScoreSummary(input.scoreSummary);
  const settings = tournament.settings ?? {};
  const standings = await tournamentQueries.listStageStandingsForUpdate(
    { tournamentId: tournament.id, stageId: tournamentMatch.stage_id },
    client
  );
  const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));

  await tournamentQueries.updateMatchSideResult(
    {
      id: winnerSide.id,
      result: "won",
      isWinner: true,
      score: score?.winnerScore,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId,
        swiss_result: true
      }
    },
    client
  );
  await tournamentQueries.updateMatchSideResult(
    {
      id: loserSide.id,
      result: "lost",
      isWinner: false,
      score: score?.loserScore,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId,
        swiss_result: true
      }
    },
    client
  );

  await updateRoundRobinStandingForResult(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      entrySide: winnerSide,
      opponentSide: loserSide,
      result: "win",
      scoreFor: score?.winnerScore ?? null,
      scoreAgainst: score?.loserScore ?? null,
      points: pointsSetting(settings, "win_points", 3),
      resultClaimId: input.resultClaimId
    },
    standingsByEntry,
    client
  );
  await updateRoundRobinStandingForResult(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      entrySide: loserSide,
      opponentSide: winnerSide,
      result: "loss",
      scoreFor: score?.loserScore ?? null,
      scoreAgainst: score?.winnerScore ?? null,
      points: pointsSetting(settings, "loss_points", 0),
      resultClaimId: input.resultClaimId
    },
    standingsByEntry,
    client
  );

  await tournamentQueries.updateMatchStatus(
    {
      id: tournamentMatch.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: input.scoreSummary,
      metadata: {
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        bracket_format: "swiss",
        score_summary: score?.raw ?? input.scoreSummary ?? null
      }
    },
    client
  );

  await rerankSwissStandings(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      settings
    },
    client
  );

  const nextRound = await maybeGenerateNextSwissRound(
    {
      tournamentId: tournament.id,
      stageId: tournamentMatch.stage_id,
      currentRoundId: tournamentMatch.round_id,
      settings,
      actorUserId: input.actorUserId
    },
    client
  );

  await tournamentQueries.createStateEvent(
    {
      tournamentId: tournament.id,
      fromStatus: tournament.status,
      toStatus: tournament.status,
      actorUserId: input.actorUserId,
      reason: nextRound.generated ? "swiss_round_completed_next_pairings_generated" : "swiss_table_updated",
      metadata: {
        tournament_match_id: tournamentMatch.id,
        match_room_id: input.matchRoomId,
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        loser_entry_id: loserSide.entry_id,
        next_round: nextRound
      }
    },
    client
  );

  return { applied: true, advanced: nextRound.generated, standingsUpdated: true };
}

function nextPlayoffSlot(match: TournamentMatch) {
  const nextPath = jsonString(match.metadata?.next_playoff_path);
  const sideIndex = jsonNumber(match.metadata?.next_side_index);
  if (!nextPath || !sideIndex) return null;
  return { bracketPath: nextPath, sideIndex };
}

async function advancePlayoffWinner(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    winnerSide: TournamentMatchSideWithEntry;
    reason: string;
    actorUserId?: string;
  },
  client: Queryable
) {
  const nextSlot = nextPlayoffSlot(input.match);
  if (!nextSlot || !input.winnerSide.entry_id) return { advanced: false, completedPlayoff: true };
  const nextMatch = await tournamentQueries.findMatchByBracketPathForUpdate(
    { tournamentId: input.tournamentId, bracketPath: nextSlot.bracketPath },
    client
  );
  if (!nextMatch) return { advanced: false, completedPlayoff: true };

  await tournamentQueries.assignEntryToMatchSide(
    {
      matchId: nextMatch.id,
      sideIndex: nextSlot.sideIndex,
      entryId: input.winnerSide.entry_id,
      seed: input.winnerSide.seed ?? undefined,
      metadata: {
        source_match_id: input.match.id,
        source_bracket_path: input.match.bracket_path,
        advancement_reason: input.reason,
        advanced_by_user_id: input.actorUserId ?? null
      }
    },
    client
  );

  const sides = await tournamentQueries.listMatchSidesWithEntries(nextMatch.id, client);
  const entrantSides = sides.filter((side) => side.entry_id);
  const byeSides = sides.filter((side) => !side.entry_id && side.result === "bye");
  if (entrantSides.length === 1 && byeSides.length === 1) {
    await completePlayoffBye(
      {
        tournamentId: input.tournamentId,
        match: nextMatch,
        entrantSide: entrantSides[0]!,
        byeSide: byeSides[0]!
      },
      client
    );
  } else if (entrantSides.length === 2 && nextMatch.match_room_id === null && nextMatch.status === "scheduled") {
    await tournamentQueries.updateMatchStatus(
      {
        id: nextMatch.id,
        status: "scheduled",
        metadata: { ready_for_match_room_link: true }
      },
      client
    );
  }

  return { advanced: true, completedPlayoff: false };
}

async function completePlayoffBye(
  input: {
    tournamentId: string;
    match: TournamentMatch;
    entrantSide: TournamentMatchSideWithEntry;
    byeSide: TournamentMatchSideWithEntry;
  },
  client: Queryable
) {
  await tournamentQueries.updateMatchSideResult(
    {
      id: input.entrantSide.id,
      result: "won",
      isWinner: true,
      metadata: { auto_advanced_by_bye: true, bracket_format: "group_stage_playoffs" }
    },
    client
  );
  await tournamentQueries.updateMatchSideResult(
    {
      id: input.byeSide.id,
      result: "bye",
      isWinner: false,
      metadata: { bye_slot: true, bracket_format: "group_stage_playoffs" }
    },
    client
  );
  await tournamentQueries.updateMatchStatus(
    {
      id: input.match.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: `Playoff bye advanced seed ${input.entrantSide.seed ?? "unknown"}.`,
      metadata: { completed_by_bye: true, bracket_format: "group_stage_playoffs" }
    },
    client
  );
  await advancePlayoffWinner(
    {
      tournamentId: input.tournamentId,
      match: input.match,
      winnerSide: input.entrantSide,
      reason: "playoff_bye_auto_advance"
    },
    client
  );
}

async function groupStagesAreComplete(groupStages: TournamentStage[], client: Queryable) {
  for (const stage of groupStages) {
    const rounds = await tournamentQueries.listRoundsForStageForUpdate(stage.id, client);
    let matchCount = 0;
    for (const round of rounds) {
      const matches = await tournamentQueries.listMatchesForRoundForUpdate(round.id, client);
      matchCount += matches.length;
      if (matches.some((match) => match.status !== "completed")) return false;
    }
    if (matchCount === 0) return false;
  }
  return true;
}

async function populateGroupPlayoffsIfReady(
  input: {
    tournamentId: string;
    actorUserId: string;
    reason: string;
  },
  client: Queryable
) {
  const stages = await tournamentQueries.listStagesForTournamentForUpdate(input.tournamentId, client);
  const groupStages = stages.filter((stage) => stage.stage_type === "group");
  const playoffStage = stages.find((stage) => stage.stage_type === "finals");
  if (!groupStages.length || !playoffStage) return { populated: false, reason: "stage_missing" };
  if (!(await groupStagesAreComplete(groupStages, client))) return { populated: false, reason: "groups_incomplete" };

  const firstRound = (await tournamentQueries.listRoundsForStageForUpdate(playoffStage.id, client)).find(
    (round) => round.round_number === 1
  );
  if (!firstRound) return { populated: false, reason: "playoff_first_round_missing" };
  const firstRoundMatches = await tournamentQueries.listMatchesForRoundForUpdate(firstRound.id, client);
  let alreadyPopulated = false;
  for (const match of firstRoundMatches) {
    const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
    if (sides.some((side) => side.entry_id || side.result === "bye")) alreadyPopulated = true;
  }
  if (alreadyPopulated) return { populated: false, reason: "playoffs_already_populated" };

  const qualifiersPerGroup = positiveIntSetting(playoffStage.settings, "qualifiers_per_group", 2, 1, 256);
  const qualifiers: Array<{
    entryId: string;
    seed: number;
    groupRank: number;
    groupStageId: string;
    groupName: string;
    points: number;
  }> = [];

  for (const groupStage of groupStages) {
    const standings = await tournamentQueries.listStageStandingsForUpdate(
      { tournamentId: input.tournamentId, stageId: groupStage.id },
      client
    );
    const sorted = [...standings].sort((left, right) => {
      const rankDiff = (left.rank ?? 9999) - (right.rank ?? 9999);
      if (rankDiff !== 0) return rankDiff;
      if (left.points !== right.points) return right.points - left.points;
      if (left.wins !== right.wins) return right.wins - left.wins;
      return left.losses - right.losses;
    });
    sorted.slice(0, qualifiersPerGroup).forEach((standing, index) => {
      qualifiers.push({
        entryId: standing.entry_id,
        seed: qualifiers.length + 1,
        groupRank: index + 1,
        groupStageId: groupStage.id,
        groupName: groupStage.name,
        points: standing.points
      });
    });
  }

  const playoffSlots = positiveIntSetting(playoffStage.settings, "playoff_slots", nextPowerOfTwo(qualifiers.length), 2, 512);
  const bracketPositions = seedOrderForBracket(playoffSlots);
  const qualifiersBySeed = new Map(qualifiers.map((qualifier) => [qualifier.seed, qualifier]));

  for (let matchIndex = 0; matchIndex < firstRoundMatches.length; matchIndex += 1) {
    const match = firstRoundMatches[matchIndex]!;
    const positions = [bracketPositions[matchIndex * 2], bracketPositions[matchIndex * 2 + 1]];
    for (let sideIndex = 1; sideIndex <= 2; sideIndex += 1) {
      const qualifier = qualifiersBySeed.get(positions[sideIndex - 1] ?? 0);
      if (qualifier) {
        await tournamentQueries.assignEntryToMatchSide(
          {
            matchId: match.id,
            sideIndex,
            entryId: qualifier.entryId,
            seed: qualifier.seed,
            metadata: {
              source: "group_qualifier",
              group_stage_id: qualifier.groupStageId,
              group_name: qualifier.groupName,
              group_rank: qualifier.groupRank,
              group_points: qualifier.points,
              advancement_rule: playoffStage.settings.advancement_rule ?? "top_n_per_group_seeded_cross_group"
            }
          },
          client
        );
      } else {
        const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
        const side = sides.find((item) => item.side_index === sideIndex);
        if (side) {
          await tournamentQueries.updateMatchSideResult(
            {
              id: side.id,
              result: "bye",
              isWinner: false,
              metadata: { bye_slot: true, source: "empty_playoff_seed" }
            },
            client
          );
        }
      }
    }

    const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
    const entrantSides = sides.filter((side) => side.entry_id);
    const byeSides = sides.filter((side) => !side.entry_id && side.result === "bye");
    if (entrantSides.length === 1 && byeSides.length === 1) {
      await completePlayoffBye(
        {
          tournamentId: input.tournamentId,
          match,
          entrantSide: entrantSides[0]!,
          byeSide: byeSides[0]!
        },
        client
      );
    } else if (entrantSides.length === 2) {
      await tournamentQueries.updateMatchStatus(
        {
          id: match.id,
          status: "scheduled",
          metadata: { ready_for_match_room_link: true, populated_from_groups: true }
        },
        client
      );
    }
  }

  await tournamentQueries.createStateEvent(
    {
      tournamentId: input.tournamentId,
      fromStatus: "in_progress",
      toStatus: "in_progress",
      actorUserId: input.actorUserId,
      reason: "group_stage_playoff_qualifiers_populated",
      metadata: {
        qualifier_count: qualifiers.length,
        playoff_slots: playoffSlots,
        qualifiers_per_group: qualifiersPerGroup,
        trigger_reason: input.reason
      }
    },
    client
  );

  return { populated: true, reason: "playoffs_populated", qualifierCount: qualifiers.length, playoffSlots };
}

async function applyGroupStagePlayoffsApprovedResult(
  input: {
    matchRoomId: string;
    winnerParticipantId: string;
    participants: MatchParticipant[];
    actorUserId: string;
    resultClaimId: string;
    scoreSummary?: string;
  },
  client: Queryable
) {
  const tournamentMatch = await tournamentQueries.findMatchByRoomForUpdate(input.matchRoomId, client);
  if (!tournamentMatch) return { applied: false, reason: "not_tournament_match" };

  const tournament = await tournamentQueries.findByIdForUpdate(tournamentMatch.tournament_id, client);
  if (!tournament || tournament.format !== "group_stage_playoffs") {
    return { applied: false, reason: "not_group_stage_playoffs" };
  }
  if (tournamentMatch.status === "completed") {
    return { applied: false, reason: "already_completed" };
  }

  const stage = await tournamentQueries.findStageForUpdate(tournamentMatch.stage_id, client);
  if (!stage) throw new AppError("Tournament stage was not found.", 404, "TOURNAMENT_STAGE_NOT_FOUND");

  const winnerParticipant = input.participants.find((participant) => participant.id === input.winnerParticipantId);
  if (!winnerParticipant) throw new AppError("Approved winner participant was not found.", 409, "TOURNAMENT_WINNER_NOT_FOUND");

  const sides = await tournamentQueries.listMatchSidesWithEntries(tournamentMatch.id, client);
  const winnerSide = sides.find((side) => side.captain_user_id === winnerParticipant.user_id);
  if (!winnerSide?.entry_id) {
    throw new AppError("Approved winner is not attached to this tournament match.", 409, "TOURNAMENT_WINNER_NOT_IN_MATCH");
  }
  const loserSide = sides.find((side) => side.id !== winnerSide.id && side.entry_id);
  if (!loserSide?.entry_id) {
    throw new AppError("Group-stage playoff results require two tournament entrants.", 409, "TOURNAMENT_GROUP_STAGE_SIDE_MISSING");
  }

  const score = parseScoreSummary(input.scoreSummary);
  await tournamentQueries.updateMatchSideResult(
    {
      id: winnerSide.id,
      result: "won",
      isWinner: true,
      score: score?.winnerScore,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId,
        group_stage_playoffs_result: true
      }
    },
    client
  );
  await tournamentQueries.updateMatchSideResult(
    {
      id: loserSide.id,
      result: "lost",
      isWinner: false,
      score: score?.loserScore,
      metadata: {
        result_claim_id: input.resultClaimId,
        approved_by_user_id: input.actorUserId,
        group_stage_playoffs_result: true
      }
    },
    client
  );

  await tournamentQueries.updateMatchStatus(
    {
      id: tournamentMatch.id,
      status: "completed",
      completedAt: new Date(),
      resultSummary: input.scoreSummary,
      metadata: {
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        winner_seed: winnerSide.seed ?? null,
        bracket_format: "group_stage_playoffs",
        stage_type: stage.stage_type,
        score_summary: score?.raw ?? input.scoreSummary ?? null
      }
    },
    client
  );

  if (stage.stage_type === "group") {
    const standings = await tournamentQueries.listStageStandingsForUpdate(
      { tournamentId: tournament.id, stageId: stage.id },
      client
    );
    const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));
    await updateRoundRobinStandingForResult(
      {
        tournamentId: tournament.id,
        stageId: stage.id,
        entrySide: winnerSide,
        opponentSide: loserSide,
        result: "win",
        scoreFor: score?.winnerScore ?? null,
        scoreAgainst: score?.loserScore ?? null,
        points: pointsSetting(stage.settings, "win_points", pointsSetting(tournament.settings ?? {}, "win_points", 3)),
        resultClaimId: input.resultClaimId
      },
      standingsByEntry,
      client
    );
    await updateRoundRobinStandingForResult(
      {
        tournamentId: tournament.id,
        stageId: stage.id,
        entrySide: loserSide,
        opponentSide: winnerSide,
        result: "loss",
        scoreFor: score?.loserScore ?? null,
        scoreAgainst: score?.winnerScore ?? null,
        points: pointsSetting(stage.settings, "loss_points", pointsSetting(tournament.settings ?? {}, "loss_points", 0)),
        resultClaimId: input.resultClaimId
      },
      standingsByEntry,
      client
    );
    await rerankRoundRobinStandings(
      {
        tournamentId: tournament.id,
        stageId: stage.id,
        settings: stage.settings
      },
      client
    );
    const playoffPopulation = await populateGroupPlayoffsIfReady(
      {
        tournamentId: tournament.id,
        actorUserId: input.actorUserId,
        reason: "group_match_result_approved"
      },
      client
    );

    await tournamentQueries.createStateEvent(
      {
        tournamentId: tournament.id,
        fromStatus: tournament.status,
        toStatus: tournament.status,
        actorUserId: input.actorUserId,
        reason: playoffPopulation.populated ? "group_stage_completed_playoffs_populated" : "group_stage_table_updated",
        metadata: {
          tournament_match_id: tournamentMatch.id,
          match_room_id: input.matchRoomId,
          result_claim_id: input.resultClaimId,
          winner_entry_id: winnerSide.entry_id,
          loser_entry_id: loserSide.entry_id,
          playoff_population: playoffPopulation
        }
      },
      client
    );

    return { applied: true, advanced: playoffPopulation.populated, standingsUpdated: true };
  }

  const winnerAdvancement = await advancePlayoffWinner(
    {
      tournamentId: tournament.id,
      match: tournamentMatch,
      winnerSide,
      reason: "group_playoff_result_approved",
      actorUserId: input.actorUserId
    },
    client
  );

  await tournamentQueries.updateStandingRecord(
    {
      tournamentId: tournament.id,
      stageId: stage.id,
      entryId: winnerSide.entry_id,
      winsDelta: 1,
      pointsDelta: 3,
      metadata: { last_result_claim_id: input.resultClaimId, playoff_result: true }
    },
    client
  );
  await tournamentQueries.updateStandingRecord(
    {
      tournamentId: tournament.id,
      stageId: stage.id,
      entryId: loserSide.entry_id,
      lossesDelta: 1,
      metadata: { last_result_claim_id: input.resultClaimId, playoff_result: true }
    },
    client
  );

  await tournamentQueries.createStateEvent(
    {
      tournamentId: tournament.id,
      fromStatus: tournament.status,
      toStatus: tournament.status,
      actorUserId: input.actorUserId,
      reason: "group_stage_playoff_match_advanced",
      metadata: {
        tournament_match_id: tournamentMatch.id,
        match_room_id: input.matchRoomId,
        result_claim_id: input.resultClaimId,
        winner_entry_id: winnerSide.entry_id,
        loser_entry_id: loserSide.entry_id,
        advanced: winnerAdvancement.advanced,
        completed_playoff_path: winnerAdvancement.completedPlayoff
      }
    },
    client
  );

  return { applied: true, advanced: winnerAdvancement.advanced };
}

async function applyApprovedTournamentMatchResult(
  input: {
    matchRoomId: string;
    winnerParticipantId: string;
    participants: MatchParticipant[];
    actorUserId: string;
    resultClaimId: string;
    scoreSummary?: string;
  },
  client: Queryable
) {
  const tournamentMatch = await tournamentQueries.findMatchByRoomForUpdate(input.matchRoomId, client);
  if (!tournamentMatch) return { applied: false, reason: "not_tournament_match" };
  const tournament = await tournamentQueries.findByIdForUpdate(tournamentMatch.tournament_id, client);
  if (!tournament) return { applied: false, reason: "tournament_not_found" };
  if (tournament.format === "single_elimination") return applySingleEliminationApprovedResult(input, client);
  if (tournament.format === "double_elimination") return applyDoubleEliminationApprovedResult(input, client);
  if (tournament.format === "round_robin") return applyRoundRobinApprovedResult(input, client);
  if (tournament.format === "swiss") return applySwissApprovedResult(input, client);
  if (tournament.format === "group_stage_playoffs") return applyGroupStagePlayoffsApprovedResult(input, client);
  return { applied: false, reason: "format_not_result_synced" };
}

async function generateSingleElimination(
  tournamentId: string,
  entries: SeededEntry[],
  settings: JsonRecord,
  client: Queryable
) {
  const bracketSize = nextPowerOfTwo(entries.length);
  const roundTotal = roundCountForBracket(bracketSize);
  const bronzeEnabled = settings.third_place_match === true || settings.bronze_match === true;
  const stage = await tournamentQueries.createStage(
    {
      tournamentId,
      stageOrder: 1,
      stageType: "bracket",
      name: "Single elimination bracket",
      settings: {
        format: "single_elimination",
        bracket_size: bracketSize,
        entry_count: entries.length,
        bye_count: bracketSize - entries.length,
        bronze_match: bronzeEnabled,
        finals_policy: settings.finals_policy ?? "single_final",
        ...settings
      }
    },
    client
  );
  await createStandingRows(tournamentId, stage.id, entries, client);

  const bySeed = seededEntryMap(entries);
  const positions = seedOrderForBracket(bracketSize);
  const firstRoundMatches: TournamentMatch[] = [];
  for (let roundNumber = 1; roundNumber <= roundTotal; roundNumber += 1) {
    const round = await tournamentQueries.createRound(
      {
        tournamentId,
        stageId: stage.id,
        roundNumber,
        name: roundNumber === roundTotal ? "Final" : `Round ${roundNumber}`,
        bracketSide: "winners",
        metadata: {
          bracket_size: bracketSize,
          final_round: roundNumber === roundTotal,
          bronze_match_enabled: bronzeEnabled
        }
      },
      client
    );
    const matchCount = bracketSize / 2 ** roundNumber;
    for (let matchIndex = 0; matchIndex < matchCount; matchIndex += 1) {
      const left = roundNumber === 1 ? bySeed.get(positions[matchIndex * 2]!) ?? null : null;
      const right = roundNumber === 1 ? bySeed.get(positions[matchIndex * 2 + 1]!) ?? null : null;
      const bracketPath = `winners:r${roundNumber}:m${matchIndex + 1}`;
      const nextPath = roundNumber < roundTotal ? `winners:r${roundNumber + 1}:m${Math.ceil((matchIndex + 1) / 2)}` : null;
      const match = await createTwoSideMatch(
        {
          tournamentId,
          stage,
          round,
          matchNumber: matchIndex + 1,
          left,
          right,
          bracketPath,
          metadata: {
            round_number: roundNumber,
            bracket_side: "winners",
            next_bracket_path: nextPath,
            next_side_index: roundNumber < roundTotal ? ((matchIndex + 1) % 2 === 1 ? 1 : 2) : null,
            final_match: roundNumber === roundTotal
          }
        },
        client
      );
      if (roundNumber === 1) firstRoundMatches.push(match);
    }
  }

  if (bronzeEnabled && roundTotal >= 2) {
    const finalRound = await tournamentQueries.createRound(
      {
        tournamentId,
        stageId: stage.id,
        roundNumber: roundTotal,
        name: "Third-place match",
        bracketSide: "bronze",
        metadata: { source: "semifinal_losers", optional: true }
      },
      client
    );
    await createTwoSideMatch(
      {
        tournamentId,
        stage,
        round: finalRound,
        matchNumber: 1,
        bracketPath: "bronze:m1",
        metadata: { bracket_side: "bronze", source: "semifinal_losers", optional: true }
      },
      client
    );
  }

  for (const match of firstRoundMatches) {
    const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
    const entrantSides = sides.filter((side) => side.entry_id);
    const byeSides = sides.filter((side) => !side.entry_id);
    if (entrantSides.length === 1 && byeSides.length === 1) {
      await completeSingleEliminationBye(
        {
          tournamentId,
          match,
          entrantSide: entrantSides[0]!,
          byeSide: byeSides[0]!
        },
        client
      );
    }
  }

  return { stages: 1, rounds: roundTotal, matches: bracketSize - 1 + (bronzeEnabled && roundTotal >= 2 ? 1 : 0) };
}

async function generateDoubleElimination(
  tournamentId: string,
  entries: SeededEntry[],
  settings: JsonRecord,
  client: Queryable
) {
  const bracketSize = nextPowerOfTwo(entries.length);
  const winnerRounds = roundCountForBracket(bracketSize);
  const loserRounds = winnerRounds <= 1 ? 0 : (winnerRounds - 1) * 2;
  const resetEnabled = settings.grand_final_reset_available !== false && settings.grand_final_reset !== false;
  const stage = await tournamentQueries.createStage(
    {
      tournamentId,
      stageOrder: 1,
      stageType: "bracket",
      name: "Double elimination bracket",
      settings: {
        format: "double_elimination",
        bracket_size: bracketSize,
        entry_count: entries.length,
        winner_rounds: winnerRounds,
        loser_rounds: loserRounds,
        bye_count: bracketSize - entries.length,
        grand_final_reset_available: resetEnabled,
        finals_policy: resetEnabled ? "grand_final_with_reset" : "single_grand_final",
        ...settings
      }
    },
    client
  );
  await createStandingRows(tournamentId, stage.id, entries, client);

  const bySeed = seededEntryMap(entries);
  const positions = seedOrderForBracket(bracketSize);
  let roundNumber = 1;
  let matchTotal = 0;
  const winnersFirstRoundMatches: TournamentMatch[] = [];
  for (; roundNumber <= winnerRounds; roundNumber += 1) {
    const round = await tournamentQueries.createRound(
      {
        tournamentId,
        stageId: stage.id,
        roundNumber,
        name: roundNumber === winnerRounds ? "Winners final" : `Winners round ${roundNumber}`,
        bracketSide: "winners",
        metadata: { bracket_size: bracketSize, final_round: roundNumber === winnerRounds }
      },
      client
    );
    const matchCount = bracketSize / 2 ** roundNumber;
    for (let matchIndex = 0; matchIndex < matchCount; matchIndex += 1) {
      const left = roundNumber === 1 ? bySeed.get(positions[matchIndex * 2]!) ?? null : null;
      const right = roundNumber === 1 ? bySeed.get(positions[matchIndex * 2 + 1]!) ?? null : null;
      const matchNumber = matchIndex + 1;
      const nextWinnerPath =
        roundNumber < winnerRounds ? `winners:r${roundNumber + 1}:m${Math.ceil(matchNumber / 2)}` : "grand_final:m1";
      const nextWinnerSide = roundNumber < winnerRounds ? (matchNumber % 2 === 1 ? 1 : 2) : 1;
      const loserPath =
        winnerRounds === 1
          ? "grand_final:m1"
          : roundNumber === 1
            ? `losers:r1:m${Math.ceil(matchNumber / 2)}`
            : `losers:r${2 * (roundNumber - 1)}:m${matchNumber}`;
      const loserSide = winnerRounds === 1 ? 2 : roundNumber === 1 ? (matchNumber % 2 === 1 ? 1 : 2) : 2;
      await createTwoSideMatch(
        {
          tournamentId,
          stage,
          round,
          matchNumber,
          left,
          right,
          bracketPath: `winners:r${roundNumber}:m${matchNumber}`,
          metadata: {
            bracket_side: "winners",
            round_number: roundNumber,
            next_winner_bracket_path: nextWinnerPath,
            next_winner_side_index: nextWinnerSide,
            loser_bracket_path: loserPath,
            loser_side_index: loserSide,
            winners_final: roundNumber === winnerRounds
          }
        },
        client
      );
      if (roundNumber === 1) {
        const match = await tournamentQueries.findMatchByBracketPathForUpdate(
          { tournamentId, bracketPath: `winners:r${roundNumber}:m${matchNumber}` },
          client
        );
        if (match) winnersFirstRoundMatches.push(match);
      }
      matchTotal += 1;
    }
  }

  for (let loserRound = 1; loserRound <= loserRounds; loserRound += 1, roundNumber += 1) {
    const contractionStep = Math.floor((loserRound + 1) / 2);
    const matchCount = Math.max(1, bracketSize / 2 ** (contractionStep + 1));
    const isFinalLosersRound = loserRound === loserRounds;
    const round = await tournamentQueries.createRound(
      {
        tournamentId,
        stageId: stage.id,
        roundNumber,
        name: isFinalLosersRound ? "Losers final" : `Losers round ${loserRound}`,
        bracketSide: "losers",
        metadata: {
          loser_round: loserRound,
          match_count: matchCount,
          dynamic_sources: true,
          final_losers_round: isFinalLosersRound
        }
      },
      client
    );
    for (let matchIndex = 0; matchIndex < matchCount; matchIndex += 1) {
      const matchNumber = matchIndex + 1;
      const nextWinnerPath = isFinalLosersRound
        ? "grand_final:m1"
        : `losers:r${loserRound + 1}:m${loserRound % 2 === 1 ? matchNumber : Math.ceil(matchNumber / 2)}`;
      const nextWinnerSide = isFinalLosersRound ? 2 : loserRound % 2 === 1 ? 1 : matchNumber % 2 === 1 ? 1 : 2;
      await createTwoSideMatch(
        {
          tournamentId,
          stage,
          round,
          matchNumber,
          bracketPath: `losers:r${loserRound}:m${matchNumber}`,
          metadata: {
            bracket_side: "losers",
            loser_round: loserRound,
            next_winner_bracket_path: nextWinnerPath,
            next_winner_side_index: nextWinnerSide,
            elimination_match: true,
            final_losers_round: isFinalLosersRound,
            dynamic_sources: true
          }
        },
        client
      );
      matchTotal += 1;
    }
  }

  const finalRound = await tournamentQueries.createRound(
    {
      tournamentId,
      stageId: stage.id,
      roundNumber,
      name: "Grand final",
      bracketSide: "grand_final",
      metadata: { reset_match_available: resetEnabled }
    },
    client
  );
  await createTwoSideMatch(
    {
      tournamentId,
      stage,
      round: finalRound,
      matchNumber: 1,
      bracketPath: "grand_final:m1",
      metadata: {
        bracket_side: "grand_final",
        reset_match_available: resetEnabled,
        reset_match_path: resetEnabled ? "grand_final_reset:m1" : null,
        championship_match: !resetEnabled
      }
    },
    client
  );
  matchTotal += 1;

  if (resetEnabled) {
    const resetRound = await tournamentQueries.createRound(
      {
        tournamentId,
        stageId: stage.id,
        roundNumber: roundNumber + 1,
        name: "Grand final reset",
        bracketSide: "grand_final",
        metadata: { reset_match: true, conditional: true }
      },
      client
    );
    await createTwoSideMatch(
      {
        tournamentId,
        stage,
        round: resetRound,
        matchNumber: 1,
        bracketPath: "grand_final_reset:m1",
        metadata: { bracket_side: "grand_final", reset_match: true, conditional: true, championship_match: true }
      },
      client
    );
    matchTotal += 1;
  }

  for (const match of winnersFirstRoundMatches) {
    const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
    const entrantSides = sides.filter((side) => side.entry_id);
    const byeSides = sides.filter((side) => !side.entry_id);
    if (entrantSides.length === 1 && byeSides.length === 1) {
      await completeDoubleEliminationBye(
        {
          tournamentId,
          match,
          entrantSide: entrantSides[0]!,
          byeSide: byeSides[0]!
        },
        client
      );
    }
  }

  return {
    stages: 1,
    rounds: winnerRounds + loserRounds + 1 + (resetEnabled ? 1 : 0),
    matches: matchTotal
  };
}

async function generateRoundRobinStage(
  input: {
    tournamentId: string;
    entries: SeededEntry[];
    settings: JsonRecord;
    stageOrder: number;
    stageName: string;
    stageType: "league" | "group";
    groupKey?: string;
  },
  client: Queryable
) {
  const competitionFormat = jsonString(input.settings.competition_format) ?? (input.stageType === "league" ? "league" : "round_robin");
  const repeatRounds = positiveIntSetting(input.settings, "repeat_rounds", 1, 1, 20);
  const baseRoundCount = input.entries.length % 2 === 0 ? input.entries.length - 1 : input.entries.length;
  const tieBreakers = Array.isArray(input.settings.tie_breakers)
    ? input.settings.tie_breakers
    : ["points", "wins", "head_to_head_wins", "score_diff", "points_for", "losses", "seed"];
  const scheduleStart = dateSetting(input.settings, "schedule_start_at");
  const roundIntervalDays = positiveIntSetting(
    input.settings,
    "round_interval_days",
    competitionFormat === "season" ? 7 : competitionFormat === "league" ? 3 : 0,
    0,
    365
  );
  const matchSpacingMinutes = positiveIntSetting(input.settings, "match_spacing_minutes", 0, 0, 1440);
  const stage = await tournamentQueries.createStage(
    {
      tournamentId: input.tournamentId,
      stageOrder: input.stageOrder,
      stageType: input.stageType,
      name: input.stageName,
      settings: {
        format: input.stageType,
        competition_format: competitionFormat,
        entry_count: input.entries.length,
        pairing_model: "circle",
        repeat_rounds: repeatRounds,
        base_round_count: baseRoundCount,
        total_rounds: baseRoundCount * repeatRounds,
        schedule_start_at: scheduleStart?.toISOString() ?? null,
        round_interval_days: roundIntervalDays,
        match_spacing_minutes: matchSpacingMinutes,
        win_points: pointsSetting(input.settings, "win_points", 3),
        draw_points: pointsSetting(input.settings, "draw_points", 1),
        loss_points: pointsSetting(input.settings, "loss_points", 0),
        tie_breakers: tieBreakers,
        ...input.settings
      }
    },
    client
  );
  await createStandingRows(input.tournamentId, stage.id, input.entries, client);
  const rounds = buildRepeatedRoundRobinPairings(input.entries, repeatRounds);
  let matchTotal = 0;
  for (let roundIndex = 0; roundIndex < rounds.length; roundIndex += 1) {
    const roundPairings = rounds[roundIndex]!;
    const roundStartsAt = scheduleStart ? addDays(scheduleStart, roundIndex * roundIntervalDays) : undefined;
    const round = await tournamentQueries.createRound(
      {
        tournamentId: input.tournamentId,
        stageId: stage.id,
        roundNumber: roundIndex + 1,
        name: repeatRounds > 1 ? `Cycle ${roundPairings.cycle}, round ${roundPairings.cycleRound}` : `Round ${roundIndex + 1}`,
        groupKey: input.groupKey,
        startsAt: roundStartsAt,
        metadata: {
          pairing_model: "circle",
          group_key: input.groupKey ?? null,
          cycle: roundPairings.cycle,
          cycle_round: roundPairings.cycleRound,
          repeat_rounds: repeatRounds,
          scheduled_start_at: roundStartsAt?.toISOString() ?? null,
          round_interval_days: roundIntervalDays,
          tie_breakers: tieBreakers
        }
      },
      client
    );
    let matchNumber = 1;
    for (const [left, right] of roundPairings.pairings) {
      if (!left || !right) continue;
      await createTwoSideMatch(
        {
          tournamentId: input.tournamentId,
          stage,
          round,
          matchNumber,
          left,
          right,
          bracketPath: `${input.groupKey ?? "league"}:r${roundIndex + 1}:m${matchNumber}`,
          scheduledAt: roundStartsAt ? addMinutes(roundStartsAt, (matchNumber - 1) * matchSpacingMinutes) : undefined,
          metadata: {
            pairing_model: "circle",
            group_key: input.groupKey ?? null,
            cycle: roundPairings.cycle,
            cycle_round: roundPairings.cycleRound,
            scheduled_start_at: roundStartsAt?.toISOString() ?? null,
            match_spacing_minutes: matchSpacingMinutes,
            home_entry_id: left.id,
            away_entry_id: right.id,
            tie_breakers: tieBreakers
          }
        },
        client
      );
      matchNumber += 1;
      matchTotal += 1;
    }
  }

  return { stages: 1, rounds: rounds.length, matches: matchTotal };
}

async function generateSwiss(
  tournamentId: string,
  entries: SeededEntry[],
  settings: JsonRecord,
  client: Queryable
) {
  const roundTotal = positiveIntSetting(settings, "swiss_rounds", Math.ceil(Math.log2(entries.length)) + 1, 1, 50);
  const tieBreakers = Array.isArray(settings.tie_breakers)
    ? settings.tie_breakers
    : ["points", "wins", "buchholz", "opponent_match_win_percentage", "score_diff", "points_for", "losses", "seed"];
  const stage = await tournamentQueries.createStage(
    {
      tournamentId,
      stageOrder: 1,
      stageType: "swiss",
      name: "Swiss stage",
      settings: {
        format: "swiss",
        entry_count: entries.length,
        swiss_rounds: roundTotal,
        pairing_policy: "record_score_no_repeat",
        bye_policy: "lowest_rank_without_prior_bye",
        win_points: pointsSetting(settings, "win_points", 3),
        draw_points: pointsSetting(settings, "draw_points", 1),
        loss_points: pointsSetting(settings, "loss_points", 0),
        bye_points: pointsSetting(settings, "bye_points", pointsSetting(settings, "win_points", 3)),
        tie_breakers: tieBreakers,
        ...settings
      }
    },
    client
  );
  await createStandingRows(tournamentId, stage.id, entries, client);
  let matchTotal = 0;
  let firstRound: TournamentRound | null = null;
  for (let roundNumber = 1; roundNumber <= roundTotal; roundNumber += 1) {
    const round = await tournamentQueries.createRound(
      {
        tournamentId,
        stageId: stage.id,
        roundNumber,
        name: `Swiss round ${roundNumber}`,
        metadata: {
          dynamic_pairing: roundNumber > 1,
          pairing_policy: "record_score_no_repeat",
          tie_breakers: tieBreakers
        }
      },
      client
    );
    if (roundNumber === 1) firstRound = round;
  }
  if (firstRound) {
    const standings = await tournamentQueries.listStageStandingsForUpdate({ tournamentId, stageId: stage.id }, client);
    const result = await createSwissRoundMatches(
      {
        tournamentId,
        stage,
        round: firstRound,
        standings,
        priorSides: [],
        settings: stage.settings
      },
      client
    );
    matchTotal += result.created;
  }
  return { stages: 1, rounds: roundTotal, matches: matchTotal };
}

async function generateGroupStagePlayoffs(
  tournamentId: string,
  entries: SeededEntry[],
  settings: JsonRecord,
  client: Queryable
) {
  const groupCount = positiveIntSetting(settings, "group_count", Math.max(2, Math.ceil(Math.sqrt(entries.length / 2))), 2, entries.length);
  const groups = Array.from({ length: groupCount }, () => [] as SeededEntry[]);
  entries.forEach((entry, index) => groups[index % groupCount]!.push(entry));
  let stageTotal = 0;
  let roundTotal = 0;
  let matchTotal = 0;
  for (let index = 0; index < groups.length; index += 1) {
    const groupKey = `group_${String.fromCharCode(65 + index)}`;
    const result = await generateRoundRobinStage(
      {
        tournamentId,
        entries: groups[index]!,
        settings: { ...settings, group_key: groupKey, group_count: groupCount },
        stageOrder: index + 1,
        stageName: `Group ${String.fromCharCode(65 + index)}`,
        stageType: "group",
        groupKey
      },
      client
    );
    stageTotal += result.stages;
    roundTotal += result.rounds;
    matchTotal += result.matches;
  }

  const qualifiersPerGroup = positiveIntSetting(settings, "qualifiers_per_group", 2, 1, entries.length);
  const playoffSlots = nextPowerOfTwo(groupCount * qualifiersPerGroup);
  const playoffRounds = roundCountForBracket(playoffSlots);
  const stage = await tournamentQueries.createStage(
    {
      tournamentId,
      stageOrder: groups.length + 1,
      stageType: "finals",
      name: "Playoffs",
      settings: {
        format: "group_stage_playoffs",
        playoff_slots: playoffSlots,
        qualifiers_per_group: qualifiersPerGroup,
        group_count: groupCount,
        advancement_rule: settings.advancement_rule ?? "top_n_per_group_seeded_cross_group",
        finals_policy: settings.finals_policy ?? "single_elimination_playoff",
        ...settings
      }
    },
    client
  );
  for (let roundNumber = 1; roundNumber <= playoffRounds; roundNumber += 1) {
    const round = await tournamentQueries.createRound(
      {
        tournamentId,
        stageId: stage.id,
        roundNumber,
        name: roundNumber === playoffRounds ? "Final" : `Playoff round ${roundNumber}`,
        bracketSide: "playoffs",
        metadata: { dynamic_sources: true }
      },
      client
    );
    const matchCount = playoffSlots / 2 ** roundNumber;
    for (let matchIndex = 0; matchIndex < matchCount; matchIndex += 1) {
      const matchNumber = matchIndex + 1;
      const nextPath = roundNumber < playoffRounds ? `playoffs:r${roundNumber + 1}:m${Math.ceil(matchNumber / 2)}` : null;
      await createTwoSideMatch(
        {
          tournamentId,
          stage,
          round,
          matchNumber,
          bracketPath: `playoffs:r${roundNumber}:m${matchNumber}`,
          metadata: {
            source: "group_qualifiers",
            dynamic_sources: true,
            bracket_side: "playoffs",
            round_number: roundNumber,
            next_playoff_path: nextPath,
            next_side_index: roundNumber < playoffRounds ? (matchNumber % 2 === 1 ? 1 : 2) : null,
            final_match: roundNumber === playoffRounds
          }
        },
        client
      );
      matchTotal += 1;
    }
  }

  return { stages: stageTotal + 1, rounds: roundTotal + playoffRounds, matches: matchTotal };
}

async function generateMultiEntrantHeats(
  input: {
    tournamentId: string;
    entries: SeededEntry[];
    settings: JsonRecord;
    stageType: "race" | "leaderboard";
    stageName: string;
    roundName: string;
    heatSizeFallback: number;
  },
  client: Queryable
) {
  const heatSize = positiveIntSetting(input.settings, "heat_size", input.heatSizeFallback, 2, 200);
  const heats = chunkEntries(input.entries, heatSize);
  const stage = await tournamentQueries.createStage(
    {
      tournamentId: input.tournamentId,
      stageOrder: 1,
      stageType: input.stageType,
      name: input.stageName,
      settings: { heat_size: heatSize, heat_count: heats.length, entry_count: input.entries.length, ...input.settings }
    },
    client
  );
  await createStandingRows(input.tournamentId, stage.id, input.entries, client);
  const round = await tournamentQueries.createRound(
    {
      tournamentId: input.tournamentId,
      stageId: stage.id,
      roundNumber: 1,
      name: input.roundName,
      metadata: { heat_size: heatSize, heat_count: heats.length }
    },
    client
  );

  for (let heatIndex = 0; heatIndex < heats.length; heatIndex += 1) {
    const heat = heats[heatIndex]!;
    const match = await tournamentQueries.createMatch(
      {
        tournamentId: input.tournamentId,
        stageId: stage.id,
        roundId: round.id,
        matchNumber: heatIndex + 1,
        bracketPath: `heat:${heatIndex + 1}`,
        metadata: { heat_index: heatIndex + 1, heat_size: heat.length }
      },
      client
    );
    for (let sideIndex = 0; sideIndex < heat.length; sideIndex += 1) {
      const entry = heat[sideIndex]!;
      await tournamentQueries.createMatchSide(
        {
          tournamentId: input.tournamentId,
          matchId: match.id,
          sideIndex: sideIndex + 1,
          entryId: entry.id,
          seed: entry.seed,
          metadata: { source: "seed", seed: entry.seed, heat_index: heatIndex + 1 }
        },
        client
      );
    }
  }

  return { stages: 1, rounds: 1, matches: heats.length };
}

function placementPoints(settings: JsonRecord, placement: number, entrantCount: number) {
  const configured = settings.placement_points;
  if (Array.isArray(configured)) {
    const value = configured[placement - 1];
    const numberValue = typeof value === "number" ? value : typeof value === "string" ? Number(value) : null;
    if (numberValue !== null && Number.isFinite(numberValue)) return numberValue;
  }
  return Math.max(entrantCount - placement + 1, 0);
}

function sortCumulativeResults(results: Array<CumulativeScoreResultInput & { side: TournamentMatchSideWithEntry }>) {
  const hasTime = results.some((result) => typeof result.timeMs === "number");
  const hasScore = results.some((result) => typeof result.score === "number" || typeof result.kills === "number");
  return [...results].sort((left, right) => {
    if (typeof left.placement === "number" && typeof right.placement === "number" && left.placement !== right.placement) {
      return left.placement - right.placement;
    }
    if (hasTime) {
      const leftTime = left.timeMs ?? Number.MAX_SAFE_INTEGER;
      const rightTime = right.timeMs ?? Number.MAX_SAFE_INTEGER;
      if (leftTime !== rightTime) return leftTime - rightTime;
    }
    if (hasScore) {
      const leftScore = (left.score ?? 0) + (left.kills ?? 0);
      const rightScore = (right.score ?? 0) + (right.kills ?? 0);
      if (leftScore !== rightScore) return rightScore - leftScore;
    }
    return (left.side.seed ?? 999999) - (right.side.seed ?? 999999);
  });
}

async function rerankCumulativeStandings(
  input: {
    tournamentId: string;
    stageId: string;
    settings: JsonRecord;
  },
  client: Queryable
) {
  const standings = await tournamentQueries.listStageStandingsForUpdate(
    { tournamentId: input.tournamentId, stageId: input.stageId },
    client
  );
  const sorted = [...standings].sort((left, right) => {
    if (left.points !== right.points) return right.points - left.points;
    const cumulativeDiff = numericTiebreaker(right, "cumulative_score") - numericTiebreaker(left, "cumulative_score");
    if (cumulativeDiff !== 0) return cumulativeDiff;
    const leftBestPlacement = numericTiebreaker(left, "best_placement") || Number.MAX_SAFE_INTEGER;
    const rightBestPlacement = numericTiebreaker(right, "best_placement") || Number.MAX_SAFE_INTEGER;
    if (leftBestPlacement !== rightBestPlacement) return leftBestPlacement - rightBestPlacement;
    const leftBestTime = numericTiebreaker(left, "best_time_ms") || Number.MAX_SAFE_INTEGER;
    const rightBestTime = numericTiebreaker(right, "best_time_ms") || Number.MAX_SAFE_INTEGER;
    if (leftBestTime !== rightBestTime) return leftBestTime - rightBestTime;
    const killDiff = numericTiebreaker(right, "kills") - numericTiebreaker(left, "kills");
    if (killDiff !== 0) return killDiff;
    const leftSeed = typeof left.metadata.initial_seed === "number" ? left.metadata.initial_seed : Number.MAX_SAFE_INTEGER;
    const rightSeed = typeof right.metadata.initial_seed === "number" ? right.metadata.initial_seed : Number.MAX_SAFE_INTEGER;
    return leftSeed - rightSeed;
  });

  for (let index = 0; index < sorted.length; index += 1) {
    await tournamentQueries.updateStandingRankAndTiebreakers(
      {
        id: sorted[index]!.id,
        rank: index + 1,
        tiebreakers: {
          tie_breaker_order: input.settings.tie_breakers ?? [
            "points",
            "cumulative_score",
            "best_placement",
            "best_time_ms",
            "kills",
            "seed"
          ],
          rank_recalculated_at: new Date().toISOString()
        }
      },
      client
    );
  }
}

async function maybeCompleteCumulativeStage(
  input: {
    tournamentId: string;
    tournamentStatus: TournamentStatus;
    stageId: string;
    roundId: string;
    format: TournamentFormat;
    resultReason: string;
  },
  client: Queryable
) {
  const roundMatches = await tournamentQueries.listMatchesForRoundForUpdate(input.roundId, client);
  if (roundMatches.length > 0 && roundMatches.every((match) => match.status === "completed")) {
    await tournamentQueries.updateRoundStatus(
      {
        id: input.roundId,
        status: "completed",
        completedAt: new Date(),
        metadata: { completion_reason: input.resultReason }
      },
      client
    );
  }

  const rounds = await tournamentQueries.listRoundsForStageForUpdate(input.stageId, client);
  let totalMatches = 0;
  let completedMatches = 0;
  for (const round of rounds) {
    const matches = await tournamentQueries.listMatchesForRoundForUpdate(round.id, client);
    totalMatches += matches.length;
    completedMatches += matches.filter((match) => match.status === "completed").length;
  }
  if (totalMatches === 0 || completedMatches < totalMatches) {
    return { completed: false, totalMatches, completedMatches };
  }

  await tournamentQueries.updateStageStatus(
    {
      id: input.stageId,
      status: "completed",
      completedAt: new Date(),
      settings: {
        completed_matches: completedMatches,
        completed_at: new Date().toISOString(),
        completion_reason: `${input.format}_cumulative_scoring_completed`
      }
    },
    client
  );

  let toStatus: TournamentStatus | null = null;
  if (input.tournamentStatus === "in_progress") {
    toStatus = "settlement_pending";
    await tournamentQueries.updateStatus(input.tournamentId, toStatus, client);
  }

  return {
    completed: true,
    totalMatches,
    completedMatches,
    fromStatus: toStatus ? input.tournamentStatus : null,
    toStatus
  };
}

function matchRoomTitle(tournamentTitle: string, match: TournamentMatchLinkCandidate) {
  return `${tournamentTitle}: ${match.round_name} #${match.match_number}`.slice(0, 140);
}

function tournamentPenaltyResult(decision: TournamentResultReviewDecision): TournamentSideResult {
  if (decision === "forfeit_entry") return "forfeit";
  if (decision === "no_show_entry") return "no_show";
  if (decision === "disqualify_entry") return "disqualified";
  return "lost";
}

function entryLabel(side: TournamentMatchSideWithEntry) {
  return side.entry_team_name ?? side.entry_display_name ?? side.entry_id ?? "Entry";
}

async function createTournamentNotification(
  input: {
    userId: string;
    actorUserId?: string;
    title: string;
    body: string;
    tournamentId: string;
    tournamentTitle?: string;
    notificationType: string;
    matchRoomId?: string | null;
    metadata?: JsonRecord;
  },
  client: Queryable
) {
  const tournamentUrl = `/tournaments/${input.tournamentId}`;
  const actionUrl = input.notificationType === "tournament_match_ready" && input.matchRoomId
    ? `/matches/${encodeURIComponent(input.matchRoomId)}#overview`
    : input.notificationType === "tournament_registration" || input.notificationType === "tournament_check_in"
      ? `${tournamentUrl}#registration`
      : input.notificationType === "tournament_host_access_granted"
        ? `${tournamentUrl}#host-controls`
        : input.notificationType.includes("result")
          ? `${tournamentUrl}#result-reviews`
          : input.notificationType.includes("payout") || input.notificationType.includes("refund") || input.notificationType.includes("wallet")
            ? `${tournamentUrl}#prizes`
            : input.notificationType.includes("announcement")
              ? `${tournamentUrl}#announcements`
              : tournamentUrl;
  const notification = await communityQueries.createNotification(
    {
      userId: input.userId,
      actorUserId: input.actorUserId,
      title: input.title,
      body: input.body,
      actionUrl,
      notificationType: input.notificationType,
      matchRoomId: input.matchRoomId ?? undefined,
      metadata: {
        tournament_id: input.tournamentId,
        tournament_title: input.tournamentTitle ?? null,
        ...input.metadata
      }
    },
    client
  );
  await realtimeEventService.emitNotificationCreated(notification, input.actorUserId ?? null, input.tournamentId, client);
  return notification;
}

async function assertTournamentHostPermission(
  input: {
    tournamentId: string;
    actor: AuthenticatedUser;
    permission: "manage_event" | "manage_sponsors" | "view_finances";
  },
  client: Queryable
) {
  const tournament = await tournamentQueries.findById(input.tournamentId, client);
  if (!tournament) {
    throw new AppError("Tournament not found.", 404, "TOURNAMENT_NOT_FOUND");
  }

  if (isOperator(input.actor) || tournament.created_by_user_id === input.actor.id) {
    return tournament;
  }

  const host = await tournamentQueries.findActiveHostForUser(input.tournamentId, input.actor.id, client);
  if (!host) {
    throw new AppError("You do not have host access for this tournament.", 403, "TOURNAMENT_HOST_ACCESS_REQUIRED");
  }

  const defaultPermissions = defaultHostPermissions(host.role);
  const permissions = { ...defaultPermissions, ...host.permissions };
  if (!isHostPermissionEnabled(permissions, input.permission)) {
    throw new AppError("This tournament host permission is not enabled for your account.", 403, "TOURNAMENT_HOST_PERMISSION_DENIED");
  }

  return tournament;
}

async function resolveTournamentHostUser(
  input: { userId?: string; username?: string },
  client: Queryable
) {
  if (input.userId) {
    const user = await appUserQueries.findById(input.userId, client);
    if (!user) throw new AppError("Host user not found.", 404, "TOURNAMENT_HOST_USER_NOT_FOUND");
    return user;
  }

  if (!input.username) {
    throw new AppError("Host user ID or username is required.", 400, "TOURNAMENT_HOST_TARGET_REQUIRED");
  }

  const profile = await profileQueries.findProfileByUsernameNormalized(normalizeUsername(input.username), client);
  if (!profile) throw new AppError("Host username was not found.", 404, "TOURNAMENT_HOST_USER_NOT_FOUND");
  const user = await appUserQueries.findById(profile.user_id, client);
  if (!user) throw new AppError("Host user not found.", 404, "TOURNAMENT_HOST_USER_NOT_FOUND");
  return user;
}

function calculateTournamentCommission(grossPoolMinor: number, commissionBps: number) {
  return Math.floor((grossPoolMinor * commissionBps) / 10_000);
}

type TournamentInstructionSnapshot = {
  recipientName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  accountNumberMasked: string | null;
  bankCode: string | null;
  payoutNote: string | null;
  instructionStatus: "ready" | "missing";
};

type DatabaseLikeError = Error & {
  code?: string;
  constraint?: string;
  detail?: string;
};

function tournamentSettlementStageError(code: string, stage: string, error: unknown) {
  const dbError = error as DatabaseLikeError | null;
  const suffix = dbError?.code ? ` (${dbError.code})` : "";
  return new AppError(`${code} failed while ${stage}${suffix}.`, 500, code);
}

function maskTournamentAccountNumber(accountNumber: string) {
  const digits = accountNumber.replace(/\s+/g, "");
  if (digits.length <= 4) return digits;
  return `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

function snapshotTournamentPayoutProfile(profile: PlayerPayoutProfile | null | undefined): TournamentInstructionSnapshot {
  if (!profile) {
    return {
      recipientName: null,
      bankName: null,
      accountNumber: null,
      accountNumberMasked: null,
      bankCode: null,
      payoutNote: null,
      instructionStatus: "missing"
    };
  }

  return {
    recipientName: profile.recipient_name,
    bankName: profile.bank_name,
    accountNumber: profile.account_number,
    accountNumberMasked: profile.account_number_masked,
    bankCode: profile.bank_code,
    payoutNote: profile.payout_note,
    instructionStatus: "ready"
  };
}

function snapshotTournamentContributionInstructions(
  contribution: TournamentPrizeContribution | null | undefined
): TournamentInstructionSnapshot {
  if (!contribution?.payout_recipient_name || !contribution.payout_bank_name || !contribution.payout_account_number) {
    return {
      recipientName: null,
      bankName: null,
      accountNumber: null,
      accountNumberMasked: null,
      bankCode: null,
      payoutNote: null,
      instructionStatus: "missing"
    };
  }

  return {
    recipientName: contribution.payout_recipient_name,
    bankName: contribution.payout_bank_name,
    accountNumber: contribution.payout_account_number,
    accountNumberMasked: contribution.payout_account_number_masked ?? null,
    bankCode: contribution.payout_bank_code ?? null,
    payoutNote: contribution.payout_note ?? null,
    instructionStatus: "ready"
  };
}

function snapshotTournamentManualInstructions(
  input: Required<Pick<UpdateTournamentInstructionInput, "recipientName" | "bankName" | "accountNumber">> &
    Pick<UpdateTournamentInstructionInput, "bankCode" | "payoutNote">
): TournamentInstructionSnapshot {
  const accountNumber = input.accountNumber.replace(/\s+/g, "");
  return {
    recipientName: input.recipientName.trim(),
    bankName: input.bankName.trim(),
    accountNumber,
    accountNumberMasked: maskTournamentAccountNumber(accountNumber),
    bankCode: input.bankCode?.trim() || null,
    payoutNote: input.payoutNote?.trim() || null,
    instructionStatus: "ready"
  };
}

async function resolveTournamentPayoutInstructions(
  input: {
    tournamentId: string;
    entryId?: string | null;
    userId: string;
  },
  client: Queryable
): Promise<TournamentInstructionSnapshot> {
  if (input.entryId) {
    const latestApprovedContribution = await tournamentQueries.findLatestApprovedEntryContributionForUpdate(
      { tournamentId: input.tournamentId, entryId: input.entryId, userId: input.userId },
      client
    );
    const contributionSnapshot = snapshotTournamentContributionInstructions(latestApprovedContribution);
    if (contributionSnapshot.instructionStatus === "ready") {
      return contributionSnapshot;
    }
  }

  const payoutProfile = await profileQueries.findPayoutProfileByUserId(input.userId, client);
  return snapshotTournamentPayoutProfile(payoutProfile);
}

async function resolveUpdatedTournamentInstructions(
  input: {
    tournamentId: string;
    entryId?: string | null;
    userId: string;
    update: UpdateTournamentInstructionInput;
  },
  client: Queryable
): Promise<TournamentInstructionSnapshot> {
  if (input.update.useFallback) {
    const snapshot = await resolveTournamentPayoutInstructions(
      {
        tournamentId: input.tournamentId,
        entryId: input.entryId,
        userId: input.userId
      },
      client
    );
    if (snapshot.instructionStatus !== "ready") {
      throw new AppError(
        "No saved tournament payout instructions were found on the latest approved entry contribution or player payout profile.",
        409,
        "TOURNAMENT_PAYOUT_INSTRUCTIONS_NOT_FOUND"
      );
    }
    return snapshot;
  }

  if (!input.update.recipientName || !input.update.bankName || !input.update.accountNumber) {
    throw new AppError(
      "Recipient name, bank name, and account number are required when saving tournament payout instructions.",
      400,
      "TOURNAMENT_PAYOUT_INSTRUCTIONS_INCOMPLETE"
    );
  }

  return snapshotTournamentManualInstructions({
    recipientName: input.update.recipientName,
    bankName: input.update.bankName,
    accountNumber: input.update.accountNumber,
    bankCode: input.update.bankCode,
    payoutNote: input.update.payoutNote
  });
}

function prizeSplits(mode: TournamentPrizeDistributionMode) {
  if (mode === "top_2_split") return [0.7, 0.3];
  if (mode === "top_3_split") return [0.6, 0.3, 0.1];
  return [1];
}

function terminalRoomStatus(status: MatchRoomStatus) {
  return ["settlement_pending", "completed", "refunded", "voided", "cancelled"].includes(status);
}

async function transitionLinkedRoomForTournamentReview(
  room: MatchRoom,
  targetStatus: MatchRoomStatus,
  actorUserId: string,
  reason: string,
  metadata: JsonRecord,
  client: Queryable
) {
  if (room.status === targetStatus || terminalRoomStatus(room.status)) return room;
  const pathByTarget: Record<MatchRoomStatus, MatchRoomStatus[]> = {
    draft: [],
    open: [],
    awaiting_funding: [],
    funding_review: [],
    funded: [],
    active: [],
    awaiting_results: ["awaiting_results"],
    under_review: ["awaiting_results", "under_review"],
    disputed: ["awaiting_results", "under_review", "disputed"],
    settlement_pending: ["awaiting_results", "under_review", "settlement_pending"],
    completed: [],
    cancelled: [],
    refunded: [],
    voided: ["awaiting_results", "under_review", "voided"]
  };
  let current = room;
  for (const next of pathByTarget[targetStatus]) {
    if (current.status === next) continue;
    if (terminalRoomStatus(current.status)) break;
    assertMatchTransition(current.status, next);
    const previousStatus = current.status;
    current = await matchRoomQueries.updateStatus(current.id, next, client);
    await matchRoomQueries.createStateEvent(
      {
        matchRoomId: room.id,
        fromStatus: previousStatus,
        toStatus: next,
        actorUserId,
        reason,
        metadata
      },
      client
    );
  }
  return current;
}

async function applyGenericTournamentMatchDecision(
  input: {
    tournament: Tournament;
    match: TournamentMatch;
    winnerSide: TournamentMatchSideWithEntry;
    penalizedSide?: TournamentMatchSideWithEntry;
    decision: TournamentResultReviewDecision;
    reviewId: string;
    actorUserId: string;
    resultClaimId: string;
    scoreSummary?: string;
  },
  client: Queryable
) {
  const loserSide = input.penalizedSide ?? (
    await tournamentQueries.listMatchSidesWithEntries(input.match.id, client)
  ).find((side) => side.id !== input.winnerSide.id && side.entry_id);
  const score = parseScoreSummary(input.scoreSummary);

  if (cumulativeTournamentFormats.has(input.tournament.format)) {
    throw new AppError(
      "This tournament format uses cumulative scoring. Use the cumulative scoring workflow for placements, score totals, kills, or times instead of winner review.",
      409,
      "TOURNAMENT_RESULT_REVIEW_USE_CUMULATIVE_SCORING"
    );
  }

  if (input.tournament.format === "single_elimination") {
    await tournamentQueries.updateMatchSideResult(
      {
        id: input.winnerSide.id,
        result: "won",
        isWinner: true,
        score: score?.winnerScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision
        }
      },
      client
    );
    if (loserSide) {
      await tournamentQueries.updateMatchSideResult(
        {
          id: loserSide.id,
          result: tournamentPenaltyResult(input.decision),
          isWinner: false,
          score: score?.loserScore,
          metadata: {
            result_claim_id: input.resultClaimId,
            approved_by_user_id: input.actorUserId,
            result_review_id: input.reviewId,
            decision: input.decision
          }
        },
        client
      );
    }
    await tournamentQueries.updateStandingRecord(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        entryId: input.winnerSide.entry_id!,
        winsDelta: 1,
        pointsDelta: 3,
        metadata: { last_result_claim_id: input.resultClaimId, last_result_review_id: input.reviewId }
      },
      client
    );
    if (loserSide?.entry_id) {
      await tournamentQueries.updateStandingRecord(
        {
          tournamentId: input.tournament.id,
          stageId: input.match.stage_id,
          entryId: loserSide.entry_id,
          lossesDelta: 1,
          metadata: { last_result_claim_id: input.resultClaimId, last_result_review_id: input.reviewId }
        },
        client
      );
      await advanceSingleEliminationLoserToBronze(
        { tournamentId: input.tournament.id, match: input.match, loserSide },
        client
      );
    }
    await tournamentQueries.updateMatchStatus(
      {
        id: input.match.id,
        status: "completed",
        completedAt: new Date(),
        resultSummary: input.scoreSummary ?? `${entryLabel(input.winnerSide)} wins by admin review.`,
        metadata: {
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          decision: input.decision,
          winner_entry_id: input.winnerSide.entry_id,
          winner_seed: input.winnerSide.seed ?? null,
          bracket_format: "single_elimination",
          score_summary: score?.raw ?? input.scoreSummary ?? null
        }
      },
      client
    );
    const advancement = await advanceSingleEliminationWinner(
      {
        tournamentId: input.tournament.id,
        match: input.match,
        winnerSide: input.winnerSide,
        reason: `admin_${input.decision}`,
        actorUserId: input.actorUserId
      },
      client
    );
    await tournamentQueries.createStateEvent(
      {
        tournamentId: input.tournament.id,
        fromStatus: input.tournament.status,
        toStatus: input.tournament.status,
        actorUserId: input.actorUserId,
        reason: "single_elimination_match_advanced",
        metadata: {
          tournament_match_id: input.match.id,
          match_room_id: input.match.match_room_id,
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          winner_entry_id: input.winnerSide.entry_id,
          loser_entry_id: loserSide?.entry_id ?? null,
          advanced: advancement.advanced,
          completed_tournament_path: advancement.completedTournament,
          sync_reason: "admin_review_without_linked_room"
        }
      },
      client
    );
    return;
  }

  if (input.tournament.format === "double_elimination") {
    await tournamentQueries.updateMatchSideResult(
      {
        id: input.winnerSide.id,
        result: "won",
        isWinner: true,
        score: score?.winnerScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision
        }
      },
      client
    );
    if (loserSide) {
      await tournamentQueries.updateMatchSideResult(
        {
          id: loserSide.id,
          result: tournamentPenaltyResult(input.decision),
          isWinner: false,
          score: score?.loserScore,
          metadata: {
            result_claim_id: input.resultClaimId,
            approved_by_user_id: input.actorUserId,
            result_review_id: input.reviewId,
            decision: input.decision
          }
        },
        client
      );
    }
    await tournamentQueries.updateStandingRecord(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        entryId: input.winnerSide.entry_id!,
        winsDelta: 1,
        pointsDelta: 3,
        metadata: { last_result_claim_id: input.resultClaimId, last_result_review_id: input.reviewId }
      },
      client
    );
    if (loserSide?.entry_id) {
      await tournamentQueries.updateStandingRecord(
        {
          tournamentId: input.tournament.id,
          stageId: input.match.stage_id,
          entryId: loserSide.entry_id,
          lossesDelta: 1,
          metadata: { last_result_claim_id: input.resultClaimId, last_result_review_id: input.reviewId }
        },
        client
      );
    }
    await tournamentQueries.updateMatchStatus(
      {
        id: input.match.id,
        status: "completed",
        completedAt: new Date(),
        resultSummary: input.scoreSummary ?? `${entryLabel(input.winnerSide)} wins by admin review.`,
        metadata: {
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          decision: input.decision,
          winner_entry_id: input.winnerSide.entry_id,
          winner_seed: input.winnerSide.seed ?? null,
          bracket_format: "double_elimination",
          score_summary: score?.raw ?? input.scoreSummary ?? null
        }
      },
      client
    );
    const winnerAdvancement = await advanceDoubleEliminationWinner(
      {
        tournamentId: input.tournament.id,
        match: input.match,
        winnerSide: input.winnerSide,
        loserSide,
        reason: `admin_${input.decision}`,
        actorUserId: input.actorUserId
      },
      client
    );
    const loserAdvancement =
      input.match.bracket_path === "grand_final:m1" && winnerAdvancement.resetRequired
        ? { advanced: false, eliminated: false }
        : await advanceDoubleEliminationLoser(
            {
              tournamentId: input.tournament.id,
              match: input.match,
              loserSide,
              reason: `admin_${input.decision}_loss`,
              actorUserId: input.actorUserId
            },
            client
          );
    await tournamentQueries.createStateEvent(
      {
        tournamentId: input.tournament.id,
        fromStatus: input.tournament.status,
        toStatus: input.tournament.status,
        actorUserId: input.actorUserId,
        reason: winnerAdvancement.resetRequired
          ? "double_elimination_grand_final_reset_required"
          : "double_elimination_match_advanced",
        metadata: {
          tournament_match_id: input.match.id,
          match_room_id: input.match.match_room_id,
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          winner_entry_id: input.winnerSide.entry_id,
          loser_entry_id: loserSide?.entry_id ?? null,
          winner_advanced: winnerAdvancement.advanced,
          loser_advanced: loserAdvancement.advanced,
          loser_eliminated: loserAdvancement.eliminated,
          reset_required: winnerAdvancement.resetRequired,
          completed_tournament_path: winnerAdvancement.completedTournament,
          sync_reason: "admin_review_without_linked_room"
        }
      },
      client
    );
    return;
  }

  if (["round_robin", "league", "season"].includes(input.tournament.format)) {
    if (!loserSide?.entry_id) {
      throw new AppError("Round-robin results require two tournament entrants.", 409, "TOURNAMENT_ROUND_ROBIN_SIDE_MISSING");
    }
    const standings = await tournamentQueries.listStageStandingsForUpdate(
      { tournamentId: input.tournament.id, stageId: input.match.stage_id },
      client
    );
    const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));
    const winPoints = pointsSetting(input.tournament.settings ?? {}, "win_points", 3);
    await tournamentQueries.updateMatchSideResult(
      {
        id: input.winnerSide.id,
        result: "won",
        isWinner: true,
        score: score?.winnerScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision
        }
      },
      client
    );
    await tournamentQueries.updateMatchSideResult(
      {
        id: loserSide.id,
        result: tournamentPenaltyResult(input.decision),
        isWinner: false,
        score: score?.loserScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision
        }
      },
      client
    );
    await updateRoundRobinStandingForResult(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        entrySide: input.winnerSide,
        opponentSide: loserSide,
        result: "win",
        scoreFor: score?.winnerScore ?? null,
        scoreAgainst: score?.loserScore ?? null,
        points: winPoints,
        resultClaimId: input.resultClaimId
      },
      standingsByEntry,
      client
    );
    await updateRoundRobinStandingForResult(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        entrySide: loserSide,
        opponentSide: input.winnerSide,
        result: "loss",
        scoreFor: score?.loserScore ?? null,
        scoreAgainst: score?.winnerScore ?? null,
        points: pointsSetting(input.tournament.settings ?? {}, "loss_points", 0),
        resultClaimId: input.resultClaimId
      },
      standingsByEntry,
      client
    );
    await tournamentQueries.updateMatchStatus(
      {
        id: input.match.id,
        status: "completed",
        completedAt: new Date(),
        resultSummary: input.scoreSummary ?? `${entryLabel(input.winnerSide)} wins by admin review.`,
        metadata: {
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          decision: input.decision,
          winner_entry_id: input.winnerSide.entry_id,
          bracket_format: "round_robin",
          score_summary: score?.raw ?? input.scoreSummary ?? null
        }
      },
      client
    );
    await rerankRoundRobinStandings(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        settings: input.tournament.settings ?? {}
      },
      client
    );
    const seasonCompletion = await maybeCompleteLeagueSeason(
      {
        tournamentId: input.tournament.id,
        tournamentStatus: input.tournament.status,
        format: input.tournament.format,
        stageId: input.match.stage_id,
        roundId: input.match.round_id,
        actorUserId: input.actorUserId,
        resultClaimId: input.resultClaimId
      },
      client
    );
    await tournamentQueries.createStateEvent(
      {
        tournamentId: input.tournament.id,
        fromStatus: seasonCompletion.fromStatus ?? input.tournament.status,
        toStatus: seasonCompletion.toStatus ?? input.tournament.status,
        actorUserId: input.actorUserId,
        reason: seasonCompletion.completed ? `${input.tournament.format}_completed` : `${input.tournament.format}_table_updated`,
        metadata: {
          tournament_match_id: input.match.id,
          match_room_id: input.match.match_room_id,
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          winner_entry_id: input.winnerSide.entry_id,
          loser_entry_id: loserSide.entry_id,
          win_points: winPoints,
          tie_breakers: input.tournament.settings?.tie_breakers ?? null,
          season_completion: seasonCompletion,
          sync_reason: "admin_review_without_linked_room"
        }
      },
      client
    );
    return;
  }

  if (input.tournament.format === "swiss") {
    if (!loserSide?.entry_id) {
      throw new AppError("Swiss results require two tournament entrants.", 409, "TOURNAMENT_SWISS_SIDE_MISSING");
    }
    const settings = input.tournament.settings ?? {};
    const standings = await tournamentQueries.listStageStandingsForUpdate(
      { tournamentId: input.tournament.id, stageId: input.match.stage_id },
      client
    );
    const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));
    await tournamentQueries.updateMatchSideResult(
      {
        id: input.winnerSide.id,
        result: "won",
        isWinner: true,
        score: score?.winnerScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision,
          swiss_result: true
        }
      },
      client
    );
    await tournamentQueries.updateMatchSideResult(
      {
        id: loserSide.id,
        result: tournamentPenaltyResult(input.decision),
        isWinner: false,
        score: score?.loserScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision,
          swiss_result: true
        }
      },
      client
    );
    await updateRoundRobinStandingForResult(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        entrySide: input.winnerSide,
        opponentSide: loserSide,
        result: "win",
        scoreFor: score?.winnerScore ?? null,
        scoreAgainst: score?.loserScore ?? null,
        points: pointsSetting(settings, "win_points", 3),
        resultClaimId: input.resultClaimId
      },
      standingsByEntry,
      client
    );
    await updateRoundRobinStandingForResult(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        entrySide: loserSide,
        opponentSide: input.winnerSide,
        result: "loss",
        scoreFor: score?.loserScore ?? null,
        scoreAgainst: score?.winnerScore ?? null,
        points: pointsSetting(settings, "loss_points", 0),
        resultClaimId: input.resultClaimId
      },
      standingsByEntry,
      client
    );
    await tournamentQueries.updateMatchStatus(
      {
        id: input.match.id,
        status: "completed",
        completedAt: new Date(),
        resultSummary: input.scoreSummary ?? `${entryLabel(input.winnerSide)} wins by admin review.`,
        metadata: {
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          decision: input.decision,
          winner_entry_id: input.winnerSide.entry_id,
          bracket_format: "swiss",
          score_summary: score?.raw ?? input.scoreSummary ?? null
        }
      },
      client
    );
    await rerankSwissStandings(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        settings
      },
      client
    );
    const nextRound = await maybeGenerateNextSwissRound(
      {
        tournamentId: input.tournament.id,
        stageId: input.match.stage_id,
        currentRoundId: input.match.round_id,
        settings,
        actorUserId: input.actorUserId
      },
      client
    );
    await tournamentQueries.createStateEvent(
      {
        tournamentId: input.tournament.id,
        fromStatus: input.tournament.status,
        toStatus: input.tournament.status,
        actorUserId: input.actorUserId,
        reason: nextRound.generated ? "swiss_round_completed_next_pairings_generated" : "swiss_table_updated",
        metadata: {
          tournament_match_id: input.match.id,
          match_room_id: input.match.match_room_id,
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          winner_entry_id: input.winnerSide.entry_id,
          loser_entry_id: loserSide.entry_id,
          next_round: nextRound,
          sync_reason: "admin_review_without_linked_room"
        }
      },
      client
    );
    return;
  }

  if (input.tournament.format === "group_stage_playoffs") {
    if (!loserSide?.entry_id) {
      throw new AppError("Group-stage playoff results require two tournament entrants.", 409, "TOURNAMENT_GROUP_STAGE_SIDE_MISSING");
    }
    const stage = await tournamentQueries.findStageForUpdate(input.match.stage_id, client);
    if (!stage) throw new AppError("Tournament stage was not found.", 404, "TOURNAMENT_STAGE_NOT_FOUND");
    await tournamentQueries.updateMatchSideResult(
      {
        id: input.winnerSide.id,
        result: "won",
        isWinner: true,
        score: score?.winnerScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision,
          group_stage_playoffs_result: true
        }
      },
      client
    );
    await tournamentQueries.updateMatchSideResult(
      {
        id: loserSide.id,
        result: tournamentPenaltyResult(input.decision),
        isWinner: false,
        score: score?.loserScore,
        metadata: {
          result_claim_id: input.resultClaimId,
          approved_by_user_id: input.actorUserId,
          result_review_id: input.reviewId,
          decision: input.decision,
          group_stage_playoffs_result: true
        }
      },
      client
    );
    await tournamentQueries.updateMatchStatus(
      {
        id: input.match.id,
        status: "completed",
        completedAt: new Date(),
        resultSummary: input.scoreSummary ?? `${entryLabel(input.winnerSide)} wins by admin review.`,
        metadata: {
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          decision: input.decision,
          winner_entry_id: input.winnerSide.entry_id,
          winner_seed: input.winnerSide.seed ?? null,
          bracket_format: "group_stage_playoffs",
          stage_type: stage.stage_type,
          score_summary: score?.raw ?? input.scoreSummary ?? null
        }
      },
      client
    );
    if (stage.stage_type === "group") {
      const standings = await tournamentQueries.listStageStandingsForUpdate(
        { tournamentId: input.tournament.id, stageId: stage.id },
        client
      );
      const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));
      await updateRoundRobinStandingForResult(
        {
          tournamentId: input.tournament.id,
          stageId: stage.id,
          entrySide: input.winnerSide,
          opponentSide: loserSide,
          result: "win",
          scoreFor: score?.winnerScore ?? null,
          scoreAgainst: score?.loserScore ?? null,
          points: pointsSetting(stage.settings, "win_points", pointsSetting(input.tournament.settings ?? {}, "win_points", 3)),
          resultClaimId: input.resultClaimId
        },
        standingsByEntry,
        client
      );
      await updateRoundRobinStandingForResult(
        {
          tournamentId: input.tournament.id,
          stageId: stage.id,
          entrySide: loserSide,
          opponentSide: input.winnerSide,
          result: "loss",
          scoreFor: score?.loserScore ?? null,
          scoreAgainst: score?.winnerScore ?? null,
          points: pointsSetting(stage.settings, "loss_points", pointsSetting(input.tournament.settings ?? {}, "loss_points", 0)),
          resultClaimId: input.resultClaimId
        },
        standingsByEntry,
        client
      );
      await rerankRoundRobinStandings(
        {
          tournamentId: input.tournament.id,
          stageId: stage.id,
          settings: stage.settings
        },
        client
      );
      const playoffPopulation = await populateGroupPlayoffsIfReady(
        { tournamentId: input.tournament.id, actorUserId: input.actorUserId, reason: "group_match_result_approved" },
        client
      );
      await tournamentQueries.createStateEvent(
        {
          tournamentId: input.tournament.id,
          fromStatus: input.tournament.status,
          toStatus: input.tournament.status,
          actorUserId: input.actorUserId,
          reason: playoffPopulation.populated ? "group_stage_completed_playoffs_populated" : "group_stage_table_updated",
          metadata: {
            tournament_match_id: input.match.id,
            match_room_id: input.match.match_room_id,
            result_claim_id: input.resultClaimId,
            result_review_id: input.reviewId,
            winner_entry_id: input.winnerSide.entry_id,
            loser_entry_id: loserSide.entry_id,
            playoff_population: playoffPopulation,
            sync_reason: "admin_review_without_linked_room"
          }
        },
        client
      );
      return;
    }

    const winnerAdvancement = await advancePlayoffWinner(
      {
        tournamentId: input.tournament.id,
        match: input.match,
        winnerSide: input.winnerSide,
        reason: "group_playoff_result_approved",
        actorUserId: input.actorUserId
      },
      client
    );
    await tournamentQueries.updateStandingRecord(
      {
        tournamentId: input.tournament.id,
        stageId: stage.id,
        entryId: input.winnerSide.entry_id!,
        winsDelta: 1,
        pointsDelta: 3,
        metadata: { last_result_claim_id: input.resultClaimId, playoff_result: true, last_result_review_id: input.reviewId }
      },
      client
    );
    await tournamentQueries.updateStandingRecord(
      {
        tournamentId: input.tournament.id,
        stageId: stage.id,
        entryId: loserSide.entry_id,
        lossesDelta: 1,
        metadata: { last_result_claim_id: input.resultClaimId, playoff_result: true, last_result_review_id: input.reviewId }
      },
      client
    );
    await tournamentQueries.createStateEvent(
      {
        tournamentId: input.tournament.id,
        fromStatus: input.tournament.status,
        toStatus: input.tournament.status,
        actorUserId: input.actorUserId,
        reason: "group_stage_playoff_match_advanced",
        metadata: {
          tournament_match_id: input.match.id,
          match_room_id: input.match.match_room_id,
          result_claim_id: input.resultClaimId,
          result_review_id: input.reviewId,
          winner_entry_id: input.winnerSide.entry_id,
          loser_entry_id: loserSide.entry_id,
          advanced: winnerAdvancement.advanced,
          completed_playoff_path: winnerAdvancement.completedPlayoff,
          sync_reason: "admin_review_without_linked_room"
        }
      },
      client
    );
    return;
  }

  throw new AppError(
    "This tournament format does not support winner-based result review.",
    409,
    "TOURNAMENT_RESULT_REVIEW_FORMAT_UNSUPPORTED"
  );
}

export const tournamentService = {
  list: async (filters: TournamentListFilters = {}) => tournamentQueries.list(filters),

  listSummary: async (filters: TournamentListFilters = {}) => tournamentQueries.listSummary(filters),

  listSummaryPage: async (filters: TournamentListFilters = {}) => tournamentQueries.listSummaryPage(filters),

  create: async (input: CreateTournamentInput) => {
    assertTournamentMoneyPolicy(input);
    assertSchedule(input);

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const game = await gameQueries.findBySlug(input.gameSlug, client);
      if (!game || game.status !== "active") {
        throw new AppError("Game is not available.", 404, "GAME_NOT_AVAILABLE");
      }

      const ruleset = input.rulesetSlug
        ? await gameQueries.findRulesetBySlug(game.id, input.rulesetSlug, client)
        : null;
      if (input.rulesetSlug && (!ruleset || ruleset.status !== "active")) {
        throw new AppError("Ruleset is not available.", 404, "RULESET_NOT_AVAILABLE");
      }

      const tournament = await tournamentQueries.create(
        {
          slug: input.slug ? slugify(input.slug) : uniqueSlug(input.title),
          title: input.title,
          description: input.description,
          gameId: game.id,
          rulesetId: ruleset?.id,
          createdByUserId: input.actor.id,
          format: input.format,
          entryType: input.entryType,
          feeMode: input.feeMode,
          scoringMode: input.scoringMode,
          prizeDistributionMode: input.prizeDistributionMode,
          currency: input.currency,
          entryFeeAmountMinor: input.entryFeeAmountMinor,
          sponsoredPrizePoolMinor: input.sponsoredPrizePoolMinor,
          guaranteedPrizePoolMinor: input.guaranteedPrizePoolMinor,
          commissionBps: input.commissionBps,
          minEntries: input.minEntries,
          maxEntries: input.maxEntries,
          teamSizeMin: input.teamSizeMin,
          teamSizeMax: input.teamSizeMax,
          registrationOpensAt: input.registrationOpensAt,
          registrationClosesAt: input.registrationClosesAt,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          settings: input.settings,
          metadata: input.metadata
        },
        client
      );

      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: null,
          toStatus: "draft",
          actorUserId: input.actor.id,
          reason: "tournament_created",
          metadata: {
            game_slug: input.gameSlug,
            ruleset_slug: input.rulesetSlug ?? null,
            format: input.format,
            scoring_mode: input.scoringMode
          }
        },
        client
      );

      await tournamentQueries.upsertHost(
        {
          tournamentId: tournament.id,
          userId: input.actor.id,
          role: "creator",
          permissions: defaultHostPermissions("creator"),
          invitedByUserId: input.actor.id,
          approvedByUserId: input.actor.id,
          metadata: { source: "tournament_creation" }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "tournament.created",
        actor: input.actor,
        message: "Tournament created.",
        metadata: { tournament_id: tournament.id, format: tournament.format }
      });

      return tournament;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  detail: async (tournamentId: string) => {
    const detail = await tournamentQueries.findDetailById(tournamentId);
    if (!detail) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");

    const events = await tournamentQueries.listStateEvents(tournamentId);
    return { tournament: detail, events };
  },

  summary: async (tournamentId: string, userId?: string) => {
    const tournament = await tournamentQueries.findSummaryById(tournamentId);
    if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
    if (userId) {
      const entries = await tournamentQueries.listEntriesForUser(tournamentId, userId);
      const entry_members = await tournamentQueries.listEntryMembersForEntries(tournamentId, entries.map((entry) => entry.id));
      return { tournament, viewer_entries: entries, viewer_entry_members: entry_members };
    }

    return { tournament };
  },

  entrants: async (tournamentId: string, view: "summary" | "full" = "summary", userId?: string) => {
    const tournament = await tournamentQueries.findSummaryById(tournamentId);
    if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
    if (view === "summary" && userId) {
      const entries = await tournamentQueries.listEntriesForUser(tournamentId, userId);
      const entry_members = await tournamentQueries.listEntryMembersForEntries(tournamentId, entries.map((entry) => entry.id));
      return { tournament_id: tournamentId, view, entries, entry_members };
    }

    const [entries, entry_members] = await Promise.all([
      tournamentQueries.listEntries(tournamentId),
      tournamentQueries.listEntryMembers(tournamentId)
    ]);
    return { tournament_id: tournamentId, view: "full", entries, entry_members };
  },

  bracket: async (tournamentId: string, view: "summary" | "full" = "summary") => {
    const tournament = await tournamentQueries.findSummaryById(tournamentId);
    if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
    if (view === "summary") {
      const [stages, standings] = await Promise.all([
        tournamentQueries.listStageSummaries(tournamentId),
        tournamentQueries.listTournamentStandings(tournamentId, undefined, 25)
      ]);
      return { tournament_id: tournamentId, view, stages, rounds: [], matches: [], match_sides: [], match_check_ins: [], standings };
    }

    const [stages, rounds, matches, match_sides, standings] = await Promise.all([
      tournamentQueries.listStages(tournamentId),
      tournamentQueries.listRounds(tournamentId),
      tournamentQueries.listMatches(tournamentId),
      tournamentQueries.listMatchSides(tournamentId),
      tournamentQueries.listTournamentStandings(tournamentId)
    ]);
    return { tournament_id: tournamentId, view, stages, rounds, matches, match_sides, match_check_ins: [], standings };
  },

  funding: async (tournamentId: string, view: "summary" | "full" = "summary") => {
    const tournament = await tournamentQueries.findSummaryById(tournamentId);
    if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
    if (view === "summary") {
      const summary = await tournamentQueries.getFundingSummary(tournamentId);
      return { tournament_id: tournamentId, view, summary, prize_contributions: [], prize_allocations: [] };
    }

    const [prize_contributions, prize_allocations] = await Promise.all([
      tournamentQueries.listPrizeContributionsForTournament(tournamentId),
      tournamentQueries.listPrizeAllocations(tournamentId)
    ]);
    return { tournament_id: tournamentId, view, summary: null, prize_contributions, prize_allocations };
  },

  resultReviews: async (tournamentId: string) => {
    const tournament = await tournamentQueries.findSummaryById(tournamentId);
    if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
    const result_reviews = await tournamentQueries.listResultReviews(tournamentId);
    return { tournament_id: tournamentId, result_reviews };
  },

  activity: async (tournamentId: string) => {
    const tournament = await tournamentQueries.findSummaryById(tournamentId);
    if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
    const events = await tournamentQueries.listRecentStateEvents(tournamentId, 12);
    return { tournament_id: tournamentId, events };
  },

  listHosts: async (input: { tournamentId: string; actor: AuthenticatedUser }) => {
    const client = await dbPool.connect();
    try {
      await assertTournamentHostPermission(
        { tournamentId: input.tournamentId, actor: input.actor, permission: "view_finances" },
        client
      );
      const hosts = await tournamentQueries.listHosts(input.tournamentId, client);
      return { hosts };
    } finally {
      client.release();
    }
  },

  grantHost: async (input: GrantTournamentHostInput) => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const tournament = await assertTournamentHostPermission(
        { tournamentId: input.tournamentId, actor: input.actor, permission: "manage_sponsors" },
        client
      );
      const hostUser = await resolveTournamentHostUser(input, client);
      await assertTournamentHostTargetAllowed({ actor: input.actor, user: hostUser, tournamentId: tournament.id, role: input.role });
      const permissions = { ...defaultHostPermissions(input.role), ...(input.permissions ?? {}) };
      const host = await tournamentQueries.upsertHost(
        {
          tournamentId: tournament.id,
          userId: hostUser.id,
          role: input.role,
          permissions,
          invitedByUserId: input.actor.id,
          approvedByUserId: input.actor.id,
          notes: input.notes,
          metadata: { source: "tournament_host_grant" }
        },
        client
      );

      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: tournament.status,
          actorUserId: input.actor.id,
          reason: "tournament_host_granted",
          metadata: { host_user_id: hostUser.id, host_role: input.role, permissions }
        },
        client
      );

      const hostNotification = await createTournamentNotification(
        {
          userId: hostUser.id,
          actorUserId: input.actor.id,
          title: "Tournament access granted",
          body: `You were added as ${input.role.replace("_", " ")} for ${tournament.title}.`,
          tournamentId: tournament.id,
          tournamentTitle: tournament.title,
          notificationType: "tournament_host_access_granted",
          metadata: { host_role: input.role, permissions }
        },
        client
      );
      emailNotifications.push(hostNotification);
      await realtimeEventService.emitNotificationCreated(
        hostNotification,
        input.actor.id,
        tournament.id,
        client
      );
      await realtimeEventService.emitTournamentEvent(
        tournament.id,
        {
          eventType: "tournament.host.granted",
          entityType: "tournament_host",
          entityId: host.id,
          actorUserId: input.actor.id,
          payload: {
            host_user_id: hostUser.id,
            host_role: input.role,
            permissions
          }
        },
        client
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.tournaments.changed",
          entityType: "tournament_host",
          entityId: host.id,
          tournamentId: tournament.id,
          actorUserId: input.actor.id,
          payload: {
            reason: "host_access_granted",
            host_user_id: hostUser.id,
            host_role: input.role
          }
        },
        client
      );
      await communityReferralService.refreshRewardStatusForUser(input.actor.id, client);

      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "tournament.host_granted",
        actor: input.actor,
        message: "Tournament host access granted.",
        metadata: { tournament_id: tournament.id, host_user_id: hostUser.id, host_role: input.role }
      });

      return { host };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  updateHostManagedEvent: async (input: UpdateTournamentHostEventInput) => {
    assertSchedule(input);
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const tournament = await assertTournamentHostPermission(
        { tournamentId: input.tournamentId, actor: input.actor, permission: "manage_event" },
        client
      );
      const updated = await tournamentQueries.updateHostEventFields(
        {
          id: tournament.id,
          title: input.title,
          description: input.description,
          registrationOpensAt: input.registrationOpensAt,
          registrationClosesAt: input.registrationClosesAt,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          settings: input.settings,
          metadata: { host_updated_by_user_id: input.actor.id }
        },
        client
      );

      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: tournament.status,
          actorUserId: input.actor.id,
          reason: "tournament_host_event_updated",
          metadata: {
            title_changed: Boolean(input.title),
            schedule_changed: Boolean(
              input.registrationOpensAt || input.registrationClosesAt || input.startsAt || input.endsAt
            )
          }
        },
        client
      );
      await realtimeEventService.emitTournamentEvent(
        tournament.id,
        {
          eventType: "tournament.host.event_updated",
          entityType: "tournament",
          entityId: tournament.id,
          actorUserId: input.actor.id,
          payload: {
            title_changed: Boolean(input.title),
            description_changed: Boolean(input.description),
            schedule_changed: Boolean(
              input.registrationOpensAt || input.registrationClosesAt || input.startsAt || input.endsAt
            ),
            sponsor_changed: Boolean(input.settings?.sponsor_label || input.settings?.sponsor_url),
            featured_changed: Object.prototype.hasOwnProperty.call(input.settings ?? {}, "featured")
          }
        },
        client
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.tournaments.changed",
          entityType: "tournament",
          entityId: tournament.id,
          tournamentId: tournament.id,
          actorUserId: input.actor.id,
          payload: {
            reason: "event_details_updated"
          }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "tournament.host_event_updated",
        actor: input.actor,
        message: "Tournament host event controls updated.",
        metadata: { tournament_id: tournament.id }
      });

      return { tournament: updated };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  register: async (input: RegisterTournamentInput): Promise<{ entry: TournamentEntry }> => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      const actorUser = await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      await assertTournamentActorCanCompete({
        actor: input.actor,
        user: actorUser,
        action: "register",
        tournamentId: tournament.id
      });
      if (tournament.status !== "registration_open") {
        throw new AppError("Tournament registration is not open.", 409, "TOURNAMENT_REGISTRATION_CLOSED");
      }

      const existing =
        (await tournamentQueries.findEntryForCaptainForUpdate(tournament.id, input.actor.id, client)) ??
        (await tournamentQueries.findEntryForUser(tournament.id, input.actor.id, client));
      if (existing) {
        await client.query("COMMIT");
        return { entry: existing };
      }

      const activeEntries = await tournamentQueries.countActiveEntries(tournament.id, client);
      const status = activeEntries >= tournament.max_entries ? "waitlisted" : "registered";

      const profile = await profileQueries.findProfileByUserId(input.actor.id, client);
      const gameAccounts = await profileQueries.listGameAccounts(input.actor.id, client);
      const gameAccount = gameAccounts.find(
        (account) => account.game_id === tournament.game_id && account.is_primary && account.status !== "disabled"
      );

      const complete = isProfileComplete({
        username: profile?.username,
        ageConfirmedAt: profile?.age_confirmed_at,
        primaryGameAccountCount: gameAccount ? 1 : 0
      });

      if (!complete || !profile || !gameAccount) {
        throw new AppError(
          "Complete your player profile and primary game account for this tournament game before registering.",
          409,
          "TOURNAMENT_PROFILE_INCOMPLETE",
          {
            missing: [
              !profile?.username ? "username" : null,
              !profile?.age_confirmed_at ? "age_confirmation" : null,
              !gameAccount ? "primary_game_account_for_game" : null
            ].filter(Boolean)
          }
        );
      }

      const captainClan =
        tournament.entry_type === "team" ? await communityClanQueries.findCaptainClan(input.actor.id, client) : null;
      const resolvedTeamName =
        tournament.entry_type === "team"
          ? input.teamName ?? captainClan?.name ?? profile.display_name ?? profile.username
          : undefined;

      const entry = await tournamentQueries.createEntry(
        {
          tournamentId: tournament.id,
          captainUserId: input.actor.id,
          communityClanId: captainClan?.id,
          displayName: input.displayName ?? profile.display_name ?? profile.username,
          teamName: resolvedTeamName,
          status,
          fundingStatus: tournament.fee_mode === "free" || tournament.fee_mode === "sponsored" ? "not_required" : "pending",
          metadata: input.metadata
        },
        client
      );

      await tournamentQueries.createEntryMember(
        {
          entryId: entry.id,
          tournamentId: tournament.id,
          userId: input.actor.id,
          gameAccountId: gameAccount.id,
          memberRole: "captain",
          metadata: { registered_by: "self" }
        },
        client
      );

      emailNotifications.push(await createTournamentNotification(
        {
          userId: input.actor.id,
          actorUserId: input.actor.id,
          title: "Tournament registration received",
          body: `You are registered for ${tournament.title}. Watch this event for check-in, match, and result updates.`,
          tournamentId: tournament.id,
          tournamentTitle: tournament.title,
          notificationType: "tournament_registration",
          metadata: { entry_id: entry.id, entry_status: entry.status }
        },
        client
      ));
      await realtimeEventService.emitTournamentEvent(
        tournament.id,
        {
          eventType: "tournament.entry.registered",
          entityType: "tournament_entry",
          entityId: entry.id,
          actorUserId: input.actor.id,
          payload: {
            entry_status: entry.status,
            funding_status: entry.funding_status
          }
        },
        client
      );

      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "tournament.entry_registered",
        actor: input.actor,
        message: "Tournament entry registered.",
        metadata: {
          tournament_id: tournament.id,
          entry_id: entry.id,
          entry_status: entry.status,
          fee_mode: tournament.fee_mode
        }
      });

      return { entry };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  checkIn: async (input: CheckInTournamentInput): Promise<{ entry: TournamentEntry }> => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      const actorUser = await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      await assertTournamentActorCanCompete({
        actor: input.actor,
        user: actorUser,
        action: "check_in",
        tournamentId: tournament.id
      });
      if (!["registration_open", "registration_locked"].includes(tournament.status)) {
        throw new AppError("Tournament check-in is not open.", 409, "TOURNAMENT_CHECK_IN_CLOSED");
      }

      const currentEntry = await tournamentQueries.findEntryForUser(tournament.id, input.actor.id, client);
      if (!currentEntry) {
        throw new AppError("Register for this tournament before checking in.", 409, "TOURNAMENT_ENTRY_REQUIRED");
      }

      const entry = await tournamentQueries.findEntryByIdForUpdate(currentEntry.id, client);
      if (!entry) throw new AppError("Tournament entry was not found.", 404, "TOURNAMENT_ENTRY_NOT_FOUND");
      if (entry.status === "checked_in") {
        await client.query("COMMIT");
        return { entry };
      }
      if (entry.status !== "registered") {
        throw new AppError("Only registered entries can check in.", 409, "TOURNAMENT_ENTRY_NOT_CHECK_IN_READY");
      }

      if (entry.funding_status === "pending" || entry.funding_status === "submitted" || entry.funding_status === "rejected") {
        throw new AppError("Paid tournament entry funding must be approved before check-in.", 409, "TOURNAMENT_ENTRY_FUNDING_REQUIRED");
      }

      const updated = await tournamentQueries.checkInEntry(entry.id, client);
      emailNotifications.push(await createTournamentNotification(
        {
          userId: input.actor.id,
          actorUserId: input.actor.id,
          title: "Tournament check-in complete",
          body: `You are checked in for ${tournament.title}. Operators can now seed or assign your next match.`,
          tournamentId: tournament.id,
          tournamentTitle: tournament.title,
          notificationType: "tournament_check_in",
          metadata: { entry_id: updated.id, checked_in_at: updated.checked_in_at }
        },
        client
      ));
      await realtimeEventService.emitTournamentEvent(
        tournament.id,
        {
          eventType: "tournament.entry.checked_in",
          entityType: "tournament_entry",
          entityId: updated.id,
          actorUserId: input.actor.id,
          payload: {
            entry_status: updated.status,
            checked_in_at: updated.checked_in_at
          }
        },
        client
      );
      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "tournament.entry_checked_in",
        actor: input.actor,
        message: "Tournament entry checked in.",
        metadata: {
          tournament_id: tournament.id,
          entry_id: updated.id
        }
      });

      return { entry: updated };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  payEntryWithBalance: async (input: PayTournamentEntryWithBalanceInput): Promise<{ entry: TournamentEntry }> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const actorUser = await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      await assertTournamentActorCanCompete({
        actor: input.actor,
        user: actorUser,
        action: "fund_entry",
        tournamentId: tournament.id
      });

      if (tournament.fee_mode === "free" || tournament.fee_mode === "sponsored" || tournament.entry_fee_amount_minor <= 0) {
        throw new AppError("This tournament does not require participant entry funding.", 409, "TOURNAMENT_ENTRY_FUNDING_NOT_REQUIRED");
      }

      const entry = await tournamentQueries.findEntryForUserForUpdate(tournament.id, input.actor.id, client);
      if (!entry) throw new AppError("Register before paying this tournament entry from balance.", 409, "TOURNAMENT_ENTRY_REQUIRED");
      if (entry.funding_status === "approved") {
        throw new AppError("This tournament entry is already funded.", 409, "TOURNAMENT_ENTRY_FUNDING_ALREADY_APPROVED");
      }
      if (entry.funding_status === "submitted") {
        throw new AppError("This entry already has manual funding under review.", 409, "TOURNAMENT_ENTRY_FUNDING_ALREADY_SUBMITTED");
      }

      const existingContribution = await tournamentQueries.findActiveEntryContributionForUpdate(
        { tournamentId: tournament.id, entryId: entry.id },
        client
      );
      if (existingContribution) {
        throw new AppError(
          "This entry already has tournament funding submitted or approved.",
          409,
          "TOURNAMENT_ENTRY_FUNDING_DUPLICATE",
          { contribution_id: existingContribution.id, status: existingContribution.status }
        );
      }

      const account = await walletQueries.findOrCreateAccountForUpdate(input.actor.id, tournament.currency, client);
      if (account.status !== "active") {
        throw new AppError("Your wallet is not active right now.", 409, "WALLET_NOT_ACTIVE");
      }
      const reservation = entryFundingReservationDeltas(
        {
          availableBalanceMinor: account.available_balance_minor,
          winningsBalanceMinor: account.winnings_balance_minor
        },
        tournament.entry_fee_amount_minor
      );
      const fundingMetadata = {
        tournament_id: tournament.id,
        entry_id: entry.id,
        funding_source: "skillsroom_balance",
        funding_split_minor: {
          available: reservation.split.availableMinor,
          winnings: reservation.split.winningsMinor
        }
      };

      const existingHold = await walletQueries.findActiveHoldForUpdate(account.id, "tournament", entry.id, client);
      if (existingHold) {
        throw new AppError("This tournament entry already has balance locked.", 409, "TOURNAMENT_ENTRY_BALANCE_HOLD_EXISTS", {
          wallet_hold_id: existingHold.id
        });
      }

      const transactionId = randomUUID();
      await walletService.appendWalletTransaction(
        {
          account,
          deltas: reservation.deltas,
          entryType: "tournament_hold_created",
          sourceType: "tournament",
          sourceId: entry.id,
          transactionId,
          createdByUserId: input.actor.id,
          metadata: fundingMetadata
        },
        client
      );

      const hold = await walletQueries.createHold(
        {
          walletAccountId: account.id,
          userId: input.actor.id,
          currency: tournament.currency,
          amountMinor: tournament.entry_fee_amount_minor,
          sourceType: "tournament",
          sourceId: entry.id,
          reason: "tournament_entry_funding",
          createdLedgerTransactionId: transactionId,
          metadata: fundingMetadata
        },
        client
      );

      const contribution = await tournamentQueries.createPrizeContribution(
        {
          tournamentId: tournament.id,
          source: "participant_entries",
          contributorUserId: input.actor.id,
          tournamentEntryId: entry.id,
          currency: tournament.currency,
          amountMinor: tournament.entry_fee_amount_minor,
          externalReference: `WALLET-${hold.id}`,
          notes: "Paid from Skillsroom Balance.",
          metadata: { ...fundingMetadata, wallet_hold_id: hold.id }
        },
        client
      );
      await tournamentQueries.updatePrizeContributionStatus(
        {
          id: contribution.id,
          status: "approved",
          reviewedByUserId: input.actor.id,
          notes: "Approved automatically from locked Skillsroom Balance."
        },
        client
      );
      const updatedEntry = await tournamentQueries.updateEntryFundingStatus(entry.id, "approved", client);

      await realtimeEventService.emitTournamentEvent(
        tournament.id,
        {
          eventType: "tournament.contribution.approved",
          entityType: "tournament_prize_contribution",
          entityId: contribution.id,
          actorUserId: input.actor.id,
          payload: {
            status: "approved",
            tournament_entry_id: entry.id,
            amount_minor: tournament.entry_fee_amount_minor,
            funding_source: "skillsroom_balance"
          }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "wallet.tournament_entry.locked",
        actor: input.actor,
        message: "Tournament entry funded from Skillsroom Balance.",
        metadata: { tournament_id: tournament.id, entry_id: entry.id, wallet_hold_id: hold.id, contribution_id: contribution.id }
      });

      return { entry: updatedEntry };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  submitContribution: async (input: SubmitContributionInput): Promise<{ contribution: TournamentPrizeContribution }> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      const actorUser = await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      if (input.amountMinor <= 0) {
        throw new AppError("Contribution amount must be greater than zero.", 400, "TOURNAMENT_CONTRIBUTION_AMOUNT_REQUIRED");
      }

      let entryId: string | undefined;
      if (input.source === "participant_entries") {
        await assertTournamentActorCanCompete({
          actor: input.actor,
          user: actorUser,
          action: "fund_entry",
          tournamentId: tournament.id
        });
        const entry = await tournamentQueries.findEntryForUser(tournament.id, input.actor.id, client);
        if (!entry) throw new AppError("Register before submitting tournament entry funding.", 409, "TOURNAMENT_ENTRY_REQUIRED");
        const existingContribution = await tournamentQueries.findActiveEntryContributionForUpdate(
          { tournamentId: tournament.id, entryId: entry.id },
          client
        );
        if (existingContribution) {
          throw new AppError(
            "This entry already has tournament funding submitted or approved.",
            409,
            "TOURNAMENT_ENTRY_FUNDING_DUPLICATE",
            { contribution_id: existingContribution.id, status: existingContribution.status }
          );
        }
        if (tournament.entry_fee_amount_minor <= 0) {
          throw new AppError("This tournament does not require participant entry funding.", 409, "TOURNAMENT_ENTRY_FUNDING_NOT_REQUIRED");
        }
        if (input.amountMinor !== tournament.entry_fee_amount_minor) {
          throw new AppError("Entry funding amount must match the tournament entry fee exactly.", 409, "TOURNAMENT_ENTRY_FUNDING_AMOUNT_MISMATCH", {
            expected_amount_minor: tournament.entry_fee_amount_minor
          });
        }
        entryId = entry.id;
        await tournamentQueries.updateEntryFundingStatus(entry.id, "submitted", client);
      } else if ((input.source === "platform_bonus" || input.source === "manual_adjustment") && !isOperator(input.actor)) {
        throw new AppError("Only operators can submit platform or manual tournament contributions.", 403, "TOURNAMENT_CONTRIBUTION_FORBIDDEN");
      } else if (input.source === "sponsor_contribution") {
        await assertTournamentActorCanCompete({
          actor: input.actor,
          user: actorUser,
          action: "sponsor_contribution",
          tournamentId: tournament.id
        });
      }

      if (!input.proofUrl && input.source !== "platform_bonus") {
        throw new AppError("Contribution proof is required.", 400, "TOURNAMENT_CONTRIBUTION_PROOF_REQUIRED");
      }

      if (input.source !== "platform_bonus") {
        assertManualCollectionAccount({
          bankName: input.collectionBankName,
          accountNumber: input.collectionAccountNumber,
          accountName: input.collectionAccountName
        });
      }

      const contribution = await tournamentQueries.createPrizeContribution(
        {
          tournamentId: tournament.id,
          source: input.source,
          contributorUserId: input.actor.id,
          tournamentEntryId: entryId,
          currency: tournament.currency,
          amountMinor: input.amountMinor,
          externalReference: input.externalReference,
          proofUrl: input.proofUrl,
          payoutRecipientName: input.payoutRecipientName,
          payoutBankName: input.payoutBankName,
          payoutAccountNumber: input.payoutAccountNumber,
          payoutAccountNumberMasked: input.payoutAccountNumber ? maskTournamentAccountNumber(input.payoutAccountNumber) : undefined,
          payoutBankCode: input.payoutBankCode,
          payoutNote: input.payoutNote,
          notes: input.notes,
          metadata: input.metadata
        },
        client
      );
      await realtimeEventService.emitTournamentEvent(
        tournament.id,
        {
          eventType: "tournament.contribution.submitted",
          entityType: "tournament_prize_contribution",
          entityId: contribution.id,
          actorUserId: input.actor.id,
          payload: {
            source: contribution.source,
            status: contribution.status,
            amount_minor: contribution.amount_minor,
            tournament_entry_id: contribution.tournament_entry_id
          }
        },
        client
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.tournament_contributions.changed",
          entityType: "tournament_prize_contribution",
          entityId: contribution.id,
          tournamentId: tournament.id,
          actorUserId: input.actor.id,
          payload: {
            source: contribution.source,
            status: contribution.status,
            amount_minor: contribution.amount_minor
          }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: "tournament.prize_contribution_submitted",
        actor: input.actor,
        message: "Tournament prize contribution submitted.",
        metadata: { tournament_id: tournament.id, contribution_id: contribution.id, source: contribution.source }
      });
      return { contribution };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  listContributionQueue: async (status?: TournamentContributionStatus, limit?: number) =>
    tournamentQueries.listPrizeContributions(status, limit),

  reviewContribution: async (input: ReviewContributionInput): Promise<{ contribution: TournamentPrizeContribution }> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const contribution = await tournamentQueries.findPrizeContributionForUpdate(input.contributionId, client);
      if (!contribution) throw new AppError("Tournament contribution was not found.", 404, "TOURNAMENT_CONTRIBUTION_NOT_FOUND");
      if (contribution.status !== "submitted") {
        throw new AppError("Only submitted tournament contributions can be reviewed.", 409, "TOURNAMENT_CONTRIBUTION_NOT_REVIEWABLE");
      }

      const nextStatus: TournamentContributionStatus = input.decision === "approve" ? "approved" : "rejected";
      const updated = await tournamentQueries.updatePrizeContributionStatus(
        { id: contribution.id, status: nextStatus, reviewedByUserId: input.actor.id, notes: input.note },
        client
      );

      if (contribution.tournament_entry_id) {
        await tournamentQueries.updateEntryFundingStatus(
          contribution.tournament_entry_id,
          input.decision === "approve" ? "approved" : "rejected",
          client
        );
      }
      await realtimeEventService.emitTournamentEvent(
        contribution.tournament_id,
        {
          eventType: `tournament.contribution.${nextStatus}`,
          entityType: "tournament_prize_contribution",
          entityId: updated.id,
          actorUserId: input.actor.id,
          payload: {
            decision: input.decision,
            status: updated.status,
            tournament_entry_id: updated.tournament_entry_id
          }
        },
        client
      );
      await realtimeEventService.emitForOperators(
        {
          eventType: "admin.queue.tournament_contributions.changed",
          entityType: "tournament_prize_contribution",
          entityId: updated.id,
          tournamentId: contribution.tournament_id,
          actorUserId: input.actor.id,
          payload: {
            status: updated.status,
            decision: input.decision
          }
        },
        client
      );

      await client.query("COMMIT");
      await securityEventService.record({
        event: `tournament.prize_contribution_${nextStatus}`,
        actor: input.actor,
        message: "Tournament prize contribution reviewed.",
        metadata: { tournament_id: contribution.tournament_id, contribution_id: contribution.id, decision: input.decision }
      });
      return { contribution: updated };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  seed: async (input: SeedTournamentInput): Promise<{ entries: TournamentEntry[] }> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      if (!["registration_locked", "seeding"].includes(tournament.status)) {
        throw new AppError("Lock registration before seeding this tournament.", 409, "TOURNAMENT_NOT_READY_FOR_SEEDING");
      }

      const eligibleEntries = await tournamentQueries.listSeedEligibleEntriesForUpdate(tournament.id, client);
      if (eligibleEntries.length < tournament.min_entries) {
        throw new AppError("Not enough checked-in entries to seed this tournament.", 409, "TOURNAMENT_MIN_CHECK_INS_NOT_MET", {
          checked_in_entries: eligibleEntries.length,
          min_entries: tournament.min_entries
        });
      }

      let orderedEntries = [...eligibleEntries];
      if (input.mode === "manual") {
        const availableIds = eligibleEntries.map((entry) => entry.id);
        assertManualSeedOrder(availableIds, input.entryIds);
        orderedEntries = input.entryIds!.map((id) => eligibleEntries.find((entry) => entry.id === id)!);
      } else if (input.mode === "random") {
        orderedEntries = shuffleEntries(eligibleEntries);
      } else if (input.mode === "reputation") {
        orderedEntries = [...eligibleEntries].sort((left, right) => {
          const reputation = right.reputation_score - left.reputation_score;
          if (reputation !== 0) return reputation;
          return Date.parse(left.created_at) - Date.parse(right.created_at);
        });
      } else {
        orderedEntries = [...eligibleEntries].sort((left, right) => Date.parse(left.created_at) - Date.parse(right.created_at));
      }

      await tournamentQueries.clearEntrySeeds(tournament.id, client);
      const seeded = await tournamentQueries.assignEntrySeeds(
        orderedEntries.map((entry, index) => ({ entryId: entry.id, seed: index + 1 })),
        client
      );

      let currentStatus = tournament.status;
      if (tournament.status === "registration_locked") {
        await tournamentQueries.updateStatus(tournament.id, "seeding", client);
        await tournamentQueries.createStateEvent(
          {
            tournamentId: tournament.id,
            fromStatus: tournament.status,
            toStatus: "seeding",
            actorUserId: input.actor.id,
            reason: input.reason,
            metadata: { seed_mode: input.mode, seeded_entries: seeded.length }
          },
          client
        );
        currentStatus = "seeding";
      } else {
        await tournamentQueries.createStateEvent(
          {
            tournamentId: tournament.id,
            fromStatus: currentStatus,
            toStatus: currentStatus,
            actorUserId: input.actor.id,
            reason: input.reason,
            metadata: { seed_mode: input.mode, seeded_entries: seeded.length, reseed: true }
          },
          client
        );
      }

      await client.query("COMMIT");
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.seeded",
        entityType: "tournament",
        entityId: tournament.id,
        actorUserId: input.actor.id,
        payload: { seed_mode: input.mode, seeded_entries: seeded.length }
      });
      await securityEventService.record({
        event: "tournament.seeded",
        actor: input.actor,
        message: "Tournament entries seeded.",
        metadata: { tournament_id: tournament.id, seed_mode: input.mode, seeded_entries: seeded.length }
      });
      return { entries: seeded };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  generateStructure: async (
    input: GenerateTournamentStructureInput
  ): Promise<{ stages: number; rounds: number; matches: number; entries: number }> => {
    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      if (tournament.status !== "seeding") {
        throw new AppError("Generate tournament structure after seeding is complete.", 409, "TOURNAMENT_NOT_READY_FOR_STRUCTURE");
      }

      const existingStageCount = await tournamentQueries.countStages(tournament.id, client);
      if (existingStageCount > 0 && !input.force) {
        throw new AppError(
          "Tournament structure already exists. Use force regenerate only before matches begin.",
          409,
          "TOURNAMENT_STRUCTURE_EXISTS"
        );
      }
      if (input.force && existingStageCount > 0) {
        await tournamentQueries.deleteGeneratedStructure(tournament.id, client);
      }

      const seededEntries = await tournamentQueries.listSeededEntriesForUpdate(tournament.id, client);
      if (seededEntries.length < tournament.min_entries) {
        throw new AppError("Not enough seeded entries to generate this tournament.", 409, "TOURNAMENT_MIN_SEEDS_NOT_MET", {
          seeded_entries: seededEntries.length,
          min_entries: tournament.min_entries
        });
      }

      const settings = tournament.settings ?? {};
      let summary: { stages: number; rounds: number; matches: number };
      if (tournament.format === "single_elimination") {
        summary = await generateSingleElimination(tournament.id, seededEntries, settings, client);
      } else if (tournament.format === "double_elimination") {
        summary = await generateDoubleElimination(tournament.id, seededEntries, settings, client);
      } else if (tournament.format === "round_robin" || tournament.format === "league" || tournament.format === "season") {
        summary = await generateRoundRobinStage(
          {
            tournamentId: tournament.id,
            entries: seededEntries,
            settings: {
              ...settings,
              competition_format: tournament.format,
              schedule_start_at: tournament.starts_at
            },
            stageOrder: 1,
            stageName:
              tournament.format === "round_robin"
                ? "Round robin stage"
                : tournament.format === "league"
                  ? "League table"
                  : "Season table",
            stageType: "league"
          },
          client
        );
      } else if (tournament.format === "swiss") {
        summary = await generateSwiss(tournament.id, seededEntries, settings, client);
      } else if (tournament.format === "group_stage_playoffs") {
        summary = await generateGroupStagePlayoffs(tournament.id, seededEntries, settings, client);
      } else if (tournament.format === "free_for_all") {
        summary = await generateMultiEntrantHeats(
          {
            tournamentId: tournament.id,
            entries: seededEntries,
            settings,
            stageType: "leaderboard",
            stageName: "Free-for-all heats",
            roundName: "Opening heats",
            heatSizeFallback: 8
          },
          client
        );
      } else if (tournament.format === "leaderboard") {
        summary = await generateMultiEntrantHeats(
          {
            tournamentId: tournament.id,
            entries: seededEntries,
            settings,
            stageType: "leaderboard",
            stageName: "Leaderboard stage",
            roundName: "Leaderboard submissions",
            heatSizeFallback: seededEntries.length
          },
          client
        );
      } else if (tournament.format === "race" || tournament.format === "time_trial" || tournament.format === "grand_prix") {
        const roundCount = tournament.format === "grand_prix" ? positiveIntSetting(settings, "race_count", 3, 1, 100) : 1;
        const heatSize = positiveIntSetting(settings, "heat_size", tournament.format === "time_trial" ? seededEntries.length : 8, 2, 200);
        const stage = await tournamentQueries.createStage(
          {
            tournamentId: tournament.id,
            stageOrder: 1,
            stageType: "race",
            name:
              tournament.format === "grand_prix"
                ? "Grand prix stage"
                : tournament.format === "time_trial"
                  ? "Time trial stage"
                  : "Race stage",
            settings: { format: tournament.format, race_count: roundCount, heat_size: heatSize, ...settings }
          },
          client
        );
        await createStandingRows(tournament.id, stage.id, seededEntries, client);
        const heats = chunkEntries(seededEntries, heatSize);
        let matchTotal = 0;
        for (let roundNumber = 1; roundNumber <= roundCount; roundNumber += 1) {
          const round = await tournamentQueries.createRound(
            {
              tournamentId: tournament.id,
              stageId: stage.id,
              roundNumber,
              name: tournament.format === "grand_prix" ? `Race ${roundNumber}` : "Run 1",
              metadata: { heat_size: heatSize, heat_count: heats.length }
            },
            client
          );
          for (let heatIndex = 0; heatIndex < heats.length; heatIndex += 1) {
            const heat = heats[heatIndex]!;
            const match = await tournamentQueries.createMatch(
              {
                tournamentId: tournament.id,
                stageId: stage.id,
                roundId: round.id,
                matchNumber: heatIndex + 1,
                bracketPath: `race:${roundNumber}:heat:${heatIndex + 1}`,
                metadata: { race_number: roundNumber, heat_index: heatIndex + 1, heat_size: heat.length }
              },
              client
            );
            for (let sideIndex = 0; sideIndex < heat.length; sideIndex += 1) {
              const entry = heat[sideIndex]!;
              await tournamentQueries.createMatchSide(
                {
                  tournamentId: tournament.id,
                  matchId: match.id,
                  sideIndex: sideIndex + 1,
                  entryId: entry.id,
                  seed: entry.seed,
                  metadata: { source: "seed", seed: entry.seed, race_number: roundNumber, heat_index: heatIndex + 1 }
                },
                client
              );
            }
            matchTotal += 1;
          }
        }
        summary = { stages: 1, rounds: roundCount, matches: matchTotal };
      } else {
        throw new AppError("Tournament format is not supported for structure generation.", 400, "TOURNAMENT_FORMAT_UNSUPPORTED");
      }

      const updated = await tournamentQueries.updateStatus(tournament.id, "in_progress", client);
      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: updated.status,
          actorUserId: input.actor.id,
          reason: input.reason,
          metadata: {
            format: tournament.format,
            force: input.force ?? false,
            seeded_entries: seededEntries.length,
            ...summary
          }
        },
        client
      );

      await client.query("COMMIT");
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.structure.generated",
        entityType: "tournament",
        entityId: tournament.id,
        actorUserId: input.actor.id,
        payload: { ...summary, entries: seededEntries.length }
      });
      await securityEventService.record({
        event: "tournament.structure_generated",
        actor: input.actor,
        message: "Tournament structure generated.",
        metadata: { tournament_id: tournament.id, format: tournament.format, force: input.force ?? false, ...summary }
      });

      return { ...summary, entries: seededEntries.length };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  linkMatchRooms: async (
    input: LinkTournamentMatchRoomsInput
  ): Promise<{ linked: number; skipped: number; rooms: LinkedTournamentRoomResult[]; skipped_matches: SkippedTournamentRoomLink[] }> => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );
      if (!isOperator(input.actor)) {
        throw new AppError("Only operators can link tournament match rooms.", 403, "TOURNAMENT_MATCH_ROOM_LINK_FORBIDDEN");
      }

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      if (tournament.status !== "in_progress") {
        throw new AppError("Generate tournament structure before linking match rooms.", 409, "TOURNAMENT_NOT_READY_FOR_MATCH_ROOMS");
      }
      if (!tournament.ruleset_id) {
        throw new AppError("Tournament match rooms require a fixed ruleset.", 409, "TOURNAMENT_RULESET_REQUIRED");
      }

      const matches = await tournamentQueries.listMatchRoomLinkCandidatesForUpdate(
        {
          tournamentId: tournament.id,
          roundId: input.roundId,
          matchId: input.matchId
        },
        client
      );
      if (input.matchId && matches.length === 0) {
        throw new AppError("Tournament match was not found or is not linkable.", 404, "TOURNAMENT_MATCH_NOT_LINKABLE");
      }

      const rooms: LinkedTournamentRoomResult[] = [];
      const skippedMatches: SkippedTournamentRoomLink[] = [];
      for (const match of matches) {
        const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
        const resolvedSides = sides.filter((side) => side.entry_id && side.captain_user_id);
        if (match.match_room_id) {
          rooms.push({
            tournament_match_id: match.id,
            match_room_id: match.match_room_id,
            room_code: match.linked_room_code ?? "UNKNOWN",
            already_linked: true
          });
          continue;
        }

        const roomCompatible = sides.length === 2 && resolvedSides.length === 2;
        const duplicateCaptain = new Set(resolvedSides.map((side) => side.captain_user_id)).size !== resolvedSides.length;
        if (!roomCompatible || duplicateCaptain) {
          skippedMatches.push({
            tournament_match_id: match.id,
            reason: duplicateCaptain ? "duplicate_captain" : "not_two_resolved_entrants",
            side_count: sides.length,
            resolved_side_count: resolvedSides.length
          });
          continue;
        }

        const [left, right] = resolvedSides;
        const room = await matchRoomQueries.create(
          {
            roomCode: generateRoomCode(),
            gameId: tournament.game_id,
            rulesetId: tournament.ruleset_id,
            createdByUserId: input.actor.id,
            currency: tournament.currency,
            entryAmountMinor: 0,
            commissionBps: 0,
            title: matchRoomTitle(tournament.title, match),
            metadata: {
              tournament_id: tournament.id,
              tournament_match_id: match.id,
              tournament_stage_id: match.stage_id,
              tournament_round_id: match.round_id,
              bracket_path: match.bracket_path,
              funding_policy: "tournament_entry_or_prize_pool"
            }
          },
          client
        );

        await matchRoomQueries.createParticipant(
          {
            matchRoomId: room.id,
            userId: left!.captain_user_id!,
            slot: "player_a",
            fundingStatus: "approved",
            metadata: {
              tournament_id: tournament.id,
              tournament_entry_id: left!.entry_id,
              tournament_match_side_id: left!.id,
              tournament_seed: left!.seed,
              funding_source: "tournament"
            }
          },
          client
        );
        await matchRoomQueries.createParticipant(
          {
            matchRoomId: room.id,
            userId: right!.captain_user_id!,
            slot: "player_b",
            fundingStatus: "approved",
            metadata: {
              tournament_id: tournament.id,
              tournament_entry_id: right!.entry_id,
              tournament_match_side_id: right!.id,
              tournament_seed: right!.seed,
              funding_source: "tournament"
            }
          },
          client
        );

        await matchRoomQueries.createStateEvent(
          {
            matchRoomId: room.id,
            fromStatus: null,
            toStatus: "draft",
            actorUserId: input.actor.id,
            reason: "tournament_match_room_created",
            metadata: { tournament_id: tournament.id, tournament_match_id: match.id }
          },
          client
        );
        const awaitsReadiness = tournament.entry_type === "solo" && tournament.fee_mode === "free" &&
          tournament.entry_fee_amount_minor === 0 && tournament.settings?.allow_substitutes === true;
        const linkedStatus = awaitsReadiness ? "funded" : "active";
        const activeRoom = await matchRoomQueries.updateStatus(room.id, linkedStatus, client);
        await matchRoomQueries.createStateEvent(
          {
            matchRoomId: room.id,
            fromStatus: "draft",
            toStatus: linkedStatus,
            actorUserId: input.actor.id,
            reason: "tournament_match_ready",
            metadata: {
              tournament_id: tournament.id,
              tournament_match_id: match.id,
              funding_policy: "tournament_entry_or_prize_pool"
            }
          },
          client
        );

        await tournamentQueries.linkMatchRoom(
          {
            tournamentMatchId: match.id,
            matchRoomId: activeRoom.id,
            status: awaitsReadiness ? "room_open" : "active",
            metadata: {
              match_room_linked_at: new Date().toISOString(),
              match_room_linked_by_user_id: input.actor.id
            }
          },
          client
        );

        for (const side of resolvedSides) {
          if (!side.captain_user_id) continue;
          emailNotifications.push(await createTournamentNotification(
            {
              userId: side.captain_user_id,
              actorUserId: input.actor.id,
              title: "Tournament match ready",
              body: `${tournament.title}: your match room is ready. Open the room, check in, play, then submit score evidence.`,
              tournamentId: tournament.id,
              tournamentTitle: tournament.title,
              notificationType: "tournament_match_ready",
              matchRoomId: activeRoom.id,
              metadata: {
                tournament_match_id: match.id,
                tournament_stage_id: match.stage_id,
                tournament_round_id: match.round_id,
                tournament_entry_id: side.entry_id,
                room_code: activeRoom.room_code
              }
            },
            client
          ));
        }

        rooms.push({ tournament_match_id: match.id, match_room_id: activeRoom.id, room_code: activeRoom.room_code });
      }

      const newlyLinked = rooms.filter((room) => !room.already_linked).length;
      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: tournament.status,
          actorUserId: input.actor.id,
          reason: input.reason,
          metadata: {
            linked_match_rooms: newlyLinked,
            existing_match_rooms: rooms.length - newlyLinked,
            skipped_matches: skippedMatches.length,
            skipped_match_details: skippedMatches,
            round_id: input.roundId ?? null,
            match_id: input.matchId ?? null
          }
        },
        client
      );

      await client.query("COMMIT");
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.match_rooms.linked",
        entityType: "tournament",
        entityId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          linked_match_rooms: newlyLinked,
          existing_match_rooms: rooms.length - newlyLinked,
          skipped_matches: skippedMatches.length,
          round_id: input.roundId ?? null,
          match_id: input.matchId ?? null
        }
      });
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "tournament.match_rooms_linked",
        actor: input.actor,
        message: "Tournament match rooms linked.",
        metadata: {
          tournament_id: tournament.id,
          linked_match_rooms: newlyLinked,
          existing_match_rooms: rooms.length - newlyLinked,
          skipped_matches: skippedMatches.length,
          round_id: input.roundId ?? null,
          match_id: input.matchId ?? null
        }
      });

      return { linked: newlyLinked, skipped: skippedMatches.length, rooms, skipped_matches: skippedMatches };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  reviewMatchResult: async (input: ReviewTournamentMatchResultInput) => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can review tournament match results.", 403, "TOURNAMENT_RESULT_REVIEW_FORBIDDEN");
    }

    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      const match = await tournamentQueries.findMatchByIdForUpdate(input.matchId, client);
      if (!match || match.tournament_id !== tournament.id) {
        throw new AppError("Tournament match was not found.", 404, "TOURNAMENT_MATCH_NOT_FOUND");
      }
      if (["completed", "voided", "cancelled"].includes(match.status)) {
        throw new AppError("This tournament match is already closed.", 409, "TOURNAMENT_MATCH_CLOSED");
      }

      const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
      const entrantSides = sides.filter((side) => side.entry_id);
      const winnerSide = input.winningEntryId ? entrantSides.find((side) => side.entry_id === input.winningEntryId) : undefined;
      const penalizedSide = input.penalizedEntryId ? entrantSides.find((side) => side.entry_id === input.penalizedEntryId) : undefined;
      const derivedWinnerSide = winnerSide
        ?? (penalizedSide ? entrantSides.find((side) => side.entry_id && side.entry_id !== penalizedSide.entry_id) : undefined);
      const needsWinner = ["confirm_score", "forfeit_entry", "no_show_entry", "disqualify_entry"].includes(input.decision);
      const needsPenalty = ["forfeit_entry", "no_show_entry", "disqualify_entry"].includes(input.decision);
      if (needsWinner && cumulativeTournamentFormats.has(tournament.format)) {
        throw new AppError(
          "This tournament format uses cumulative scoring. Apply placements, score totals, kills, or times through cumulative scoring instead of winner review.",
          409,
          "TOURNAMENT_RESULT_REVIEW_USE_CUMULATIVE_SCORING"
        );
      }
      if (needsWinner && !derivedWinnerSide?.entry_id) {
        throw new AppError("A winning entry is required for this tournament result decision.", 400, "TOURNAMENT_WINNER_REQUIRED");
      }
      if (needsPenalty && !penalizedSide?.entry_id) {
        throw new AppError("A penalized entry is required for forfeits, no-shows, and disqualifications.", 400, "TOURNAMENT_PENALIZED_ENTRY_REQUIRED");
      }
      if (winnerSide?.entry_id && penalizedSide?.entry_id && winnerSide.entry_id === penalizedSide.entry_id) {
        throw new AppError("Winning and penalized entries must be different.", 400, "TOURNAMENT_REVIEW_ENTRY_CONFLICT");
      }
      if (input.resultClaimId) {
        if (!match.match_room_id) {
          throw new AppError(
            "A linked room result claim can only be attached when this tournament match is connected to a match room.",
            409,
            "TOURNAMENT_RESULT_CLAIM_ROOM_REQUIRED"
          );
        }
        const linkedClaim = await resultQueries.findClaimForUpdate(input.resultClaimId, client);
        if (!linkedClaim) {
          throw new AppError("Linked room result claim was not found.", 404, "TOURNAMENT_RESULT_CLAIM_NOT_FOUND");
        }
        if (linkedClaim.match_room_id !== match.match_room_id) {
          throw new AppError(
            "Linked room result claim does not belong to this tournament match room.",
            409,
            "TOURNAMENT_RESULT_CLAIM_MISMATCH"
          );
        }
        if (["admin_approved", "admin_rejected", "withdrawn"].includes(linkedClaim.status)) {
          throw new AppError(
            "Linked room result claim is already closed and cannot be reviewed again from tournament ops.",
            409,
            "TOURNAMENT_RESULT_CLAIM_CLOSED"
          );
        }
      }

      const review = await tournamentQueries.createMatchResultReview(
        {
          tournamentId: tournament.id,
          tournamentMatchId: match.id,
          matchRoomId: match.match_room_id,
          resultClaimId: input.resultClaimId,
          decision: input.decision,
          winningEntryId: derivedWinnerSide?.entry_id,
          penalizedEntryId: penalizedSide?.entry_id,
          actorUserId: input.actor.id,
          scoreSummary: input.scoreSummary,
          note: input.note,
          metadata: input.metadata
        },
        client
      );

      if (input.decision === "mark_disputed") {
        await tournamentQueries.updateMatchStatus(
          {
            id: match.id,
            status: "disputed",
            resultSummary: input.scoreSummary ?? "Tournament match marked disputed.",
            metadata: { result_review_id: review.id, decision: input.decision, note: input.note ?? null }
          },
          client
        );
      } else if (input.decision === "void_match") {
        await tournamentQueries.updateMatchStatus(
          {
            id: match.id,
            status: "voided",
            resultSummary: input.scoreSummary ?? "Tournament match voided by admin review.",
            metadata: { result_review_id: review.id, decision: input.decision, note: input.note ?? null }
          },
          client
        );
      } else if (derivedWinnerSide?.entry_id) {
        let synced: { applied: boolean; reason?: string } = { applied: false, reason: "no_linked_room" };
        if (match.match_room_id) {
          const participants = await matchRoomQueries.listParticipants(match.match_room_id, client);
          const winnerParticipant = participants.find((participant) => participant.user_id === derivedWinnerSide.captain_user_id);
          if (winnerParticipant) {
            synced = await applyApprovedTournamentMatchResult(
              {
                matchRoomId: match.match_room_id,
                winnerParticipantId: winnerParticipant.id,
                participants,
                actorUserId: input.actor.id,
                resultClaimId: input.resultClaimId ?? review.id,
                scoreSummary: input.scoreSummary ?? `${entryLabel(derivedWinnerSide)} wins by admin review.`
              },
              client
            );
          }
        }
        if (!synced.applied) {
          await applyGenericTournamentMatchDecision(
            {
              tournament,
              match,
              winnerSide: derivedWinnerSide,
              penalizedSide,
              decision: input.decision,
              reviewId: review.id,
              actorUserId: input.actor.id,
              resultClaimId: input.resultClaimId ?? review.id,
              scoreSummary: input.scoreSummary
            },
            client
          );
        }
        if (input.decision === "disqualify_entry" && penalizedSide?.entry_id) {
          await tournamentQueries.updateEntryStatus(
            {
              entryId: penalizedSide.entry_id,
              status: "disqualified",
              metadata: {
                disqualified_by_user_id: input.actor.id,
                disqualified_at: new Date().toISOString(),
                result_review_id: review.id,
                note: input.note ?? null
              }
            },
            client
          );
        }
      }

      if (match.match_room_id) {
        const room = await matchRoomQueries.findByIdForUpdate(match.match_room_id, client);
        if (room) {
          const targetStatus: MatchRoomStatus =
            input.decision === "mark_disputed" ? "disputed" : input.decision === "void_match" ? "voided" : "settlement_pending";
          await transitionLinkedRoomForTournamentReview(
            room,
            targetStatus,
            input.actor.id,
            `tournament_result_review_${input.decision}`,
            {
              tournament_id: tournament.id,
              tournament_match_id: match.id,
              result_review_id: review.id,
              winning_entry_id: derivedWinnerSide?.entry_id ?? null,
              penalized_entry_id: penalizedSide?.entry_id ?? null
            },
            client
          );
        }
      }

      const notifiedUsers = new Set<string>();
      for (const side of entrantSides) {
        if (!side.captain_user_id || notifiedUsers.has(side.captain_user_id)) continue;
        notifiedUsers.add(side.captain_user_id);
        const isWinner = derivedWinnerSide?.entry_id === side.entry_id;
        const isPenalized = penalizedSide?.entry_id === side.entry_id;
        const title = input.decision === "mark_disputed"
          ? "Tournament match disputed"
          : input.decision === "void_match"
            ? "Tournament match voided"
            : isWinner
              ? "Tournament score confirmed"
              : isPenalized
                ? "Tournament penalty applied"
                : "Tournament result updated";
        const body = input.decision === "mark_disputed"
          ? `${tournament.title}: this match is now in dispute review.`
          : input.decision === "void_match"
            ? `${tournament.title}: this match was voided by admin review.`
            : isWinner
              ? `${tournament.title}: your win was confirmed.`
              : isPenalized
                ? `${tournament.title}: an admin marked your entry as ${input.decision.replace("_entry", "").replaceAll("_", " ")}.`
                : `${tournament.title}: the match result was updated.`;
        emailNotifications.push(await createTournamentNotification(
          {
            userId: side.captain_user_id,
            actorUserId: input.actor.id,
            title,
            body,
            tournamentId: tournament.id,
            tournamentTitle: tournament.title,
            notificationType: `tournament_result_${input.decision}`,
            matchRoomId: match.match_room_id,
            metadata: {
              tournament_match_id: match.id,
              result_review_id: review.id,
              winning_entry_id: derivedWinnerSide?.entry_id ?? null,
              penalized_entry_id: penalizedSide?.entry_id ?? null
            }
          },
          client
        ));
      }

      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: tournament.status,
          actorUserId: input.actor.id,
          reason: `tournament_match_result_${input.decision}`,
          metadata: {
            tournament_match_id: match.id,
            match_room_id: match.match_room_id,
            result_review_id: review.id,
            winning_entry_id: derivedWinnerSide?.entry_id ?? null,
            penalized_entry_id: penalizedSide?.entry_id ?? null
          }
        },
        client
      );

      await client.query("COMMIT");
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: `tournament.match.reviewed.${input.decision}`,
        entityType: "tournament_match",
        entityId: match.id,
        actorUserId: input.actor.id,
        payload: {
          result_review_id: review.id,
          winning_entry_id: derivedWinnerSide?.entry_id ?? null,
          penalized_entry_id: penalizedSide?.entry_id ?? null
        }
      });
      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.tournament_results.changed",
        entityType: "tournament_match_result_review",
        entityId: review.id,
        tournamentId: tournament.id,
        matchRoomId: match.match_room_id,
        actorUserId: input.actor.id,
        payload: { decision: input.decision, tournament_match_id: match.id }
      });
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: `tournament.match_result_review.${input.decision}`,
        actor: input.actor,
        message: "Tournament match result reviewed.",
        metadata: {
          tournament_id: tournament.id,
          tournament_match_id: match.id,
          result_review_id: review.id,
          winning_entry_id: derivedWinnerSide?.entry_id ?? null,
          penalized_entry_id: penalizedSide?.entry_id ?? null
        }
      });

      return { review };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  reserveSettlement: async (
    input: ReserveTournamentSettlementInput
  ): Promise<{ settlement: TournamentSettlement; payouts: TournamentPayout[] }> => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can reserve tournament settlement.", 403, "TOURNAMENT_SETTLEMENT_FORBIDDEN");
    }

    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      if (!["settlement_pending", "completed"].includes(tournament.status)) {
        throw new AppError("Tournament must be settlement pending before prize payout queues are reserved.", 409, "TOURNAMENT_NOT_SETTLEMENT_PENDING");
      }
      const existing = await tournamentQueries.findTournamentSettlementForUpdate(tournament.id, client);
      if (existing) throw new AppError("Tournament settlement has already been reserved.", 409, "TOURNAMENT_SETTLEMENT_EXISTS");

      const contributions = await tournamentQueries.listApprovedPrizeContributionsForUpdate(tournament.id, client);
      const approvedMinor = contributions.reduce((total, contribution) => total + contribution.amount_minor, 0);
      const projectedMinor = tournament.sponsored_prize_pool_minor + tournament.guaranteed_prize_pool_minor;
      const grossPoolMinor = Math.max(approvedMinor, projectedMinor);
      if (grossPoolMinor <= 0) {
        throw new AppError("Tournament has no approved or guaranteed prize pool to settle.", 409, "TOURNAMENT_PRIZE_POOL_EMPTY");
      }
      const commissionMinor = calculateTournamentCommission(grossPoolMinor, tournament.commission_bps);
      const payoutPoolMinor = grossPoolMinor - commissionMinor;

      let allocations = await tournamentQueries.listPrizeAllocationsForUpdate(tournament.id, client);
      if (!allocations.length) {
        const standings = await tournamentQueries.listTournamentStandingsForUpdate(tournament.id, client);
        const ranked = [...standings]
          .filter((standing) => standing.rank && standing.entry_id)
          .sort((left, right) => (left.rank ?? 9999) - (right.rank ?? 9999));
        const seenEntries = new Set<string>();
        const uniqueRanked = ranked.filter((standing) => {
          if (seenEntries.has(standing.entry_id)) return false;
          seenEntries.add(standing.entry_id);
          return true;
        });
        const splits = prizeSplits(tournament.prize_distribution_mode);
        for (let index = 0; index < splits.length; index += 1) {
          const standing = uniqueRanked[index];
          if (!standing) break;
          const amountMinor = index === splits.length - 1
            ? payoutPoolMinor - Math.floor(payoutPoolMinor * splits.slice(0, index).reduce((sum, split) => sum + split, 0))
            : Math.floor(payoutPoolMinor * splits[index]!);
          if (amountMinor <= 0) continue;
          await tournamentQueries.createPrizeAllocation(
            {
              tournamentId: tournament.id,
              entryId: standing.entry_id,
              rank: standing.rank ?? index + 1,
              currency: tournament.currency,
              amountMinor,
              status: "queued",
              reservedByUserId: input.actor.id,
              notes: "Auto-created during tournament settlement reservation.",
              metadata: { generated_by: "tournament_settlement", standing_id: standing.id }
            },
            client
          );
        }
        allocations = await tournamentQueries.listPrizeAllocationsForUpdate(tournament.id, client);
      }

      const payableAllocations = allocations.filter((allocation) => allocation.entry_id && allocation.entry_captain_user_id && allocation.amount_minor > 0);
      if (!payableAllocations.length) {
        throw new AppError("No payable prize allocations were found for this tournament.", 409, "TOURNAMENT_NO_PAYABLE_ALLOCATIONS");
      }

      let settlement = await tournamentQueries.createTournamentSettlement(
        {
          tournamentId: tournament.id,
          currency: tournament.currency,
          grossPoolMinor,
          commissionBps: tournament.commission_bps,
          commissionMinor,
          payoutPoolMinor,
          reservedByUserId: input.actor.id,
          notes: input.notes,
          metadata: { approved_contribution_minor: approvedMinor, projected_prize_pool_minor: projectedMinor }
        },
        client
      );

      const payouts: TournamentPayout[] = [];
      for (const allocation of payableAllocations) {
        const instructionSnapshot = await resolveTournamentPayoutInstructions(
          {
            tournamentId: tournament.id,
            entryId: allocation.entry_id,
            userId: allocation.entry_captain_user_id!
          },
          client
        );
        const payout = await tournamentQueries.createTournamentPayout(
          {
            settlementId: settlement.id,
            tournamentId: tournament.id,
            prizeAllocationId: allocation.id,
            entryId: allocation.entry_id,
            userId: allocation.entry_captain_user_id!,
            currency: allocation.currency,
            amountMinor: allocation.amount_minor,
            queuedByUserId: input.actor.id,
            recipientName: instructionSnapshot.recipientName,
            bankName: instructionSnapshot.bankName,
            accountNumber: instructionSnapshot.accountNumber,
            accountNumberMasked: instructionSnapshot.accountNumberMasked,
            bankCode: instructionSnapshot.bankCode,
            payoutNote: instructionSnapshot.payoutNote,
            instructionStatus: instructionSnapshot.instructionStatus,
            metadata: { rank: allocation.rank }
          },
          client
        );
        await tournamentQueries.updatePrizeAllocationStatus(
          { id: allocation.id, status: "queued", actorUserId: input.actor.id, metadata: { tournament_payout_id: payout.id } },
          client
        );
        payouts.push(payout);
        emailNotifications.push(await createTournamentNotification(
          {
            userId: payout.user_id,
            actorUserId: input.actor.id,
            title: "Tournament prize added",
            body: `${tournament.title}: your prize has been added to your Skillsroom balance.`,
            tournamentId: tournament.id,
            tournamentTitle: tournament.title,
            notificationType: "tournament_payout_queued",
            metadata: {
              settlement_id: settlement.id,
              payout_id: payout.id,
              prize_allocation_id: allocation.id,
              amount_minor: payout.amount_minor,
              currency: payout.currency,
              instruction_status: payout.instruction_status,
              settled_to: "wallet_winnings"
            }
          },
          client
        ));
      }

      await ledgerService.appendBalancedTransaction(
        [
          {
            matchRoomId: null,
            participantId: null,
            userId: null,
            entryType: "settlement_reserved",
            direction: "debit",
            accountType: "platform_cash",
            currency: tournament.currency,
            amountMinor: grossPoolMinor,
            sourceType: "tournament_settlement",
            sourceId: settlement.id,
            createdByUserId: input.actor.id
          },
          ...payouts.map((payout) => ({
            matchRoomId: null,
            participantId: null,
            userId: payout.user_id,
            entryType: "settlement_reserved" as const,
            direction: "credit" as const,
            accountType: "player_receivable" as const,
            currency: payout.currency,
            amountMinor: payout.amount_minor,
            sourceType: "tournament_payout",
            sourceId: payout.id,
            createdByUserId: input.actor.id
          })),
          ...(commissionMinor > 0
            ? [{
                matchRoomId: null,
                participantId: null,
                userId: null,
                entryType: "commission_reserved" as const,
                direction: "credit" as const,
                accountType: "commission_revenue" as const,
                currency: tournament.currency,
                amountMinor: commissionMinor,
                sourceType: "tournament_settlement",
                sourceId: settlement.id,
                createdByUserId: input.actor.id
              }]
            : [])
        ],
        client
      );

      let walletCreditedMinor = 0;
      for (let index = 0; index < payouts.length; index += 1) {
        const payout = payouts[index]!;
        const winningsLedgerEntries = await walletService.creditWinnings(
          {
            userId: payout.user_id,
            amountMinor: payout.amount_minor,
            currency: payout.currency,
            sourceType: "tournament_settlement",
            sourceId: settlement.id,
            actorUserId: input.actor.id,
            metadata: {
              tournament_id: tournament.id,
              tournament_payout_id: payout.id,
              prize_allocation_id: payout.prize_allocation_id,
              entry_id: payout.entry_id,
              settled_to: "wallet_winnings"
            }
          },
          client
        );
        const winningsTransactionId = winningsLedgerEntries[0]?.transaction_id;

        await ledgerService.appendBalancedTransaction(
          [
            {
              matchRoomId: null,
              participantId: null,
              userId: payout.user_id,
              entryType: "manual_payout_completed",
              direction: "debit",
              accountType: "player_receivable",
              currency: payout.currency,
              amountMinor: payout.amount_minor,
              sourceType: "tournament_payout",
              sourceId: payout.id,
              createdByUserId: input.actor.id,
              metadata: {
                wallet_ledger_transaction_id: winningsTransactionId,
                settled_to: "wallet_winnings"
              }
            },
            {
              matchRoomId: null,
              participantId: null,
              userId: payout.user_id,
              entryType: "manual_payout_completed",
              direction: "credit",
              accountType: "platform_cash",
              currency: payout.currency,
              amountMinor: payout.amount_minor,
              sourceType: "tournament_payout",
              sourceId: payout.id,
              createdByUserId: input.actor.id,
              metadata: {
                wallet_ledger_transaction_id: winningsTransactionId,
                settled_to: "wallet_winnings"
              }
            }
          ],
          client
        );

        const completedPayout = await tournamentQueries.updateTournamentPayoutStatus(
          payout.id,
          "completed",
          input.actor.id,
          winningsTransactionId ? `WALLET-${winningsTransactionId}` : "WALLET-WINNINGS",
          winningsTransactionId ? `wallet://winnings/${winningsTransactionId}` : "wallet://winnings",
          client
        );
        payouts[index] = completedPayout;
        walletCreditedMinor += completedPayout.amount_minor;

        if (payout.prize_allocation_id) {
          await tournamentQueries.updatePrizeAllocationStatus(
            {
              id: payout.prize_allocation_id,
              status: "paid",
              actorUserId: input.actor.id,
              externalReference: winningsTransactionId ? `WALLET-${winningsTransactionId}` : "WALLET-WINNINGS",
              metadata: {
                tournament_payout_id: payout.id,
                wallet_ledger_transaction_id: winningsTransactionId,
                settled_to: "wallet_winnings"
              }
            },
            client
          );
        }
      }

      settlement = await tournamentQueries.updateTournamentSettlementStatus(
        settlement.id,
        "completed",
        input.actor.id,
        client
      );
      if (tournament.status !== "completed") {
        await tournamentQueries.updateStatus(tournament.id, "completed", client);
        await tournamentQueries.createStateEvent(
          {
            tournamentId: tournament.id,
            fromStatus: tournament.status,
            toStatus: "completed",
            actorUserId: input.actor.id,
            reason: "tournament_winnings_credited_to_wallet",
            metadata: {
              settlement_id: settlement.id,
              payout_count: payouts.length,
              wallet_credited_minor: walletCreditedMinor
            }
          },
          client
        );
      }

      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: settlement.status === "completed" ? "completed" : tournament.status,
          actorUserId: input.actor.id,
          reason: "tournament_settlement_reserved",
          metadata: {
            settlement_id: settlement.id,
            payout_count: payouts.length,
            commission_minor: commissionMinor,
            wallet_credited_minor: walletCreditedMinor,
            settled_to: "wallet_winnings"
          }
        },
        client
      );

      await client.query("COMMIT");
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.settlement.reserved",
        entityType: "tournament_settlement",
        entityId: settlement.id,
        actorUserId: input.actor.id,
        payload: {
          payout_count: payouts.length,
          commission_minor: commissionMinor,
          payout_pool_minor: payoutPoolMinor,
          wallet_credited_minor: walletCreditedMinor,
          settled_to: "wallet_winnings"
        }
      });
      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.tournament_settlements.changed",
        entityType: "tournament_settlement",
        entityId: settlement.id,
        tournamentId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          payout_count: payouts.length,
          payout_pool_minor: payoutPoolMinor,
          wallet_credited_minor: walletCreditedMinor,
          settled_to: "wallet_winnings"
        }
      });
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "tournament.settlement_reserved",
        actor: input.actor,
        message: "Tournament settlement reserved.",
        metadata: {
          tournament_id: tournament.id,
          settlement_id: settlement.id,
          payout_count: payouts.length,
          wallet_credited_minor: walletCreditedMinor
        }
      });
      return { settlement, payouts };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  reserveRefunds: async (input: ReserveTournamentRefundsInput): Promise<{ refunds: TournamentRefund[] }> => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can reserve tournament refunds.", 403, "TOURNAMENT_REFUND_FORBIDDEN");
    }
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      const contributions = (await tournamentQueries.listApprovedPrizeContributionsForUpdate(tournament.id, client))
        .filter((contribution) => contribution.source === "participant_entries" && contribution.contributor_user_id)
        .filter((contribution) => contribution.metadata?.funding_source !== "skillsroom_balance");
      const balanceEntries = await tournamentQueries.listApprovedBalanceFundedEntriesForUpdate(tournament.id, client);
      if (!contributions.length && !balanceEntries.length) {
        throw new AppError("No approved participant entry contributions are available to refund.", 409, "TOURNAMENT_NO_REFUNDABLE_ENTRIES");
      }
      const refunds: TournamentRefund[] = [];
      let balanceRefundMinor = 0;
      let balanceRefundCount = 0;
      for (const entry of balanceEntries) {
        const account = await walletQueries.findOrCreateAccountForUpdate(entry.captain_user_id, tournament.currency, client);
        const hold = await walletQueries.findActiveHoldForUpdate(account.id, "tournament", entry.id, client);
        if (!hold) continue;
        const releaseTransactionId = randomUUID();
        await walletService.appendWalletTransaction(
          {
            account,
            deltas: holdReleaseDeltas(hold.amount_minor, hold.metadata),
            entryType: "tournament_hold_released",
            sourceType: "tournament",
            sourceId: entry.id,
            transactionId: releaseTransactionId,
            createdByUserId: input.actor.id,
            metadata: { tournament_id: tournament.id, entry_id: entry.id, reason: input.reason }
          },
          client
        );
        await walletQueries.updateHoldStatus(
          { holdId: hold.id, status: "released", ledgerTransactionId: releaseTransactionId },
          client
        );
        await tournamentQueries.updateEntryFundingStatus(entry.id, "refunded", client);
        balanceRefundMinor += hold.amount_minor;
        balanceRefundCount += 1;
        emailNotifications.push(await createTournamentNotification(
          {
            userId: entry.captain_user_id,
            actorUserId: input.actor.id,
            title: "Tournament entry returned to balance",
            body: `${tournament.title}: your entry fee has been returned to your Skillsroom Balance.`,
            tournamentId: tournament.id,
            tournamentTitle: tournament.title,
            notificationType: "tournament_wallet_refund",
            metadata: {
              entry_id: entry.id,
              wallet_hold_id: hold.id,
              amount_minor: hold.amount_minor,
              currency: hold.currency,
              reason: input.reason
            }
          },
          client
        ));
      }
      for (const contribution of contributions) {
        const contributionSnapshot = snapshotTournamentContributionInstructions(contribution);
        const instructionSnapshot =
          contributionSnapshot.instructionStatus === "ready"
            ? contributionSnapshot
            : await resolveTournamentPayoutInstructions(
                {
                  tournamentId: tournament.id,
                  entryId: contribution.tournament_entry_id,
                  userId: contribution.contributor_user_id!
                },
                client
              );
        const refund = await tournamentQueries.createTournamentRefund(
          {
            tournamentId: tournament.id,
            contributionId: contribution.id,
            entryId: contribution.tournament_entry_id,
            userId: contribution.contributor_user_id!,
            currency: contribution.currency,
            amountMinor: contribution.amount_minor,
            reason: input.reason,
            queuedByUserId: input.actor.id,
            recipientName: instructionSnapshot.recipientName,
            bankName: instructionSnapshot.bankName,
            accountNumber: instructionSnapshot.accountNumber,
            accountNumberMasked: instructionSnapshot.accountNumberMasked,
            bankCode: instructionSnapshot.bankCode,
            payoutNote: instructionSnapshot.payoutNote,
            instructionStatus: instructionSnapshot.instructionStatus,
            metadata: { source: contribution.source }
          },
          client
        );
        refunds.push(refund);
        emailNotifications.push(await createTournamentNotification(
          {
            userId: refund.user_id,
            actorUserId: input.actor.id,
            title: "Tournament refund queued",
            body: `${tournament.title}: your entry refund has been queued for manual settlement.`,
            tournamentId: tournament.id,
            tournamentTitle: tournament.title,
            notificationType: "tournament_refund_queued",
            metadata: {
              refund_id: refund.id,
              contribution_id: contribution.id,
              amount_minor: refund.amount_minor,
              currency: refund.currency,
              reason: input.reason,
              instruction_status: refund.instruction_status
            }
          },
          client
        ));
      }
      const totalRefundMinor = refunds.reduce((total, refund) => total + refund.amount_minor, 0);
      if (refunds.length > 0) {
        await ledgerService.appendBalancedTransaction(
          [
            {
              matchRoomId: null,
              participantId: null,
              userId: null,
              entryType: "refund_reserved",
              direction: "debit",
              accountType: "platform_cash",
              currency: tournament.currency,
              amountMinor: totalRefundMinor,
              sourceType: "tournament",
              sourceId: tournament.id,
              createdByUserId: input.actor.id
            },
            ...refunds.map((refund) => ({
              matchRoomId: null,
              participantId: null,
              userId: refund.user_id,
              entryType: "refund_reserved" as const,
              direction: "credit" as const,
              accountType: "refund_liability" as const,
              currency: refund.currency,
              amountMinor: refund.amount_minor,
              sourceType: "tournament_refund",
              sourceId: refund.id,
              createdByUserId: input.actor.id
            }))
          ],
          client
        );
      }
      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: tournament.status,
          actorUserId: input.actor.id,
          reason: "tournament_refunds_reserved",
          metadata: {
            refund_count: refunds.length,
            refund_minor: totalRefundMinor,
            balance_refund_count: balanceRefundCount,
            balance_refund_minor: balanceRefundMinor
          }
        },
        client
      );
      await client.query("COMMIT");
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.refunds.reserved",
        entityType: "tournament",
        entityId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          refund_count: refunds.length,
          refund_minor_total: totalRefundMinor,
          balance_refund_count: balanceRefundCount,
          balance_refund_minor_total: balanceRefundMinor
        }
      });
      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.tournament_refunds.changed",
        entityType: "tournament",
        entityId: tournament.id,
        tournamentId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          refund_count: refunds.length,
          refund_minor_total: totalRefundMinor,
          balance_refund_count: balanceRefundCount,
          balance_refund_minor_total: balanceRefundMinor
        }
      });
      scheduleNotificationEmails(emailNotifications);
      await securityEventService.record({
        event: "tournament.refunds_reserved",
        actor: input.actor,
        message: "Tournament refunds reserved.",
        metadata: {
          tournament_id: tournament.id,
          refund_count: refunds.length,
          balance_refund_count: balanceRefundCount,
          balance_refund_minor: balanceRefundMinor
        }
      });
      return { refunds };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  completePayout: async (input: CompleteTournamentPayoutInput): Promise<{ settlement: TournamentSettlement; payout: TournamentPayout }> => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can complete tournament payouts.", 403, "TOURNAMENT_PAYOUT_FORBIDDEN");
    }

    const client = await dbPool.connect();
    let stage = "starting tournament payout completion";
    let committed = false;
    let updatedPayout: TournamentPayout | null = null;
    let updatedSettlement: TournamentSettlement | null = null;
    let tournament: Tournament | null = null;
    try {
      await client.query("BEGIN");
      stage = "syncing operator account";
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      stage = "locking payout";
      const payout = await tournamentQueries.findTournamentPayoutForUpdate(input.payoutId, client);
      if (!payout) throw new AppError("Tournament payout was not found.", 404, "TOURNAMENT_PAYOUT_NOT_FOUND");
      if (payout.status !== "queued") {
        throw new AppError("Only queued tournament payouts can be completed.", 409, "TOURNAMENT_PAYOUT_NOT_COMPLETABLE");
      }

      stage = "locking settlement";
      const settlement = await tournamentQueries.findTournamentSettlementByIdForUpdate(payout.settlement_id, client);
      if (!settlement) throw new AppError("Tournament settlement was not found.", 404, "TOURNAMENT_SETTLEMENT_NOT_FOUND");

      stage = "locking tournament";
      tournament = await tournamentQueries.findByIdForUpdate(payout.tournament_id, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");

      stage = "marking payout completed";
      updatedPayout = await tournamentQueries.updateTournamentPayoutStatus(
        payout.id,
        "completed",
        input.actor.id,
        input.payoutReference,
        input.completionProofUrl,
        client
      );

      if (payout.prize_allocation_id) {
        stage = "marking prize allocation paid";
        await tournamentQueries.updatePrizeAllocationStatus(
          {
            id: payout.prize_allocation_id,
            status: "paid",
            actorUserId: input.actor.id,
            externalReference: input.payoutReference,
            metadata: { tournament_payout_id: payout.id, completion_proof_url: input.completionProofUrl }
          },
          client
        );
      }

      stage = "writing payout ledger transaction";
      await ledgerService.appendBalancedTransaction(
        [
          {
            matchRoomId: null,
            participantId: null,
            userId: payout.user_id,
            entryType: "manual_payout_completed",
            direction: "debit",
            accountType: "player_receivable",
            currency: payout.currency,
            amountMinor: payout.amount_minor,
            sourceType: "tournament_payout",
            sourceId: payout.id,
            createdByUserId: input.actor.id
          },
          {
            matchRoomId: null,
            participantId: null,
            userId: payout.user_id,
            entryType: "manual_payout_completed",
            direction: "credit",
            accountType: "platform_cash",
            currency: payout.currency,
            amountMinor: payout.amount_minor,
            sourceType: "tournament_payout",
            sourceId: payout.id,
            createdByUserId: input.actor.id
          }
        ],
        client
      );

      stage = "checking remaining queued payouts";
      const remainingQueuedResult = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM tournament_payouts
         WHERE settlement_id = $1
           AND status = 'queued'`,
        [settlement.id]
      );
      const remainingQueued = Number.parseInt(remainingQueuedResult.rows[0]?.count ?? "0", 10);

      if (remainingQueued === 0) {
        stage = "marking settlement completed";
        updatedSettlement = await tournamentQueries.updateTournamentSettlementStatus(
          settlement.id,
          "completed",
          input.actor.id,
          client
        );

        if (tournament.status !== "completed") {
          stage = "closing tournament";
          await tournamentQueries.updateStatus(tournament.id, "completed", client);
          await tournamentQueries.createStateEvent(
            {
              tournamentId: tournament.id,
              fromStatus: tournament.status,
              toStatus: "completed",
              actorUserId: input.actor.id,
              reason: "tournament_payouts_completed",
              metadata: { settlement_id: settlement.id, payout_id: payout.id }
            },
            client
          );
          tournament.status = "completed";
        }
      } else {
        updatedSettlement = settlement;
      }

      stage = "committing tournament payout completion";
      await client.query("COMMIT");
      committed = true;
    } catch (error) {
      if (!committed) {
        await client.query("ROLLBACK");
      }
      if (error instanceof AppError) throw error;
      throw tournamentSettlementStageError("TOURNAMENT_PAYOUT_COMPLETION_FAILED", stage, error);
    } finally {
      client.release();
    }

    if (!updatedPayout || !updatedSettlement || !tournament) {
      throw new AppError("Tournament payout completion did not produce a final settlement state.", 500, "TOURNAMENT_PAYOUT_COMPLETION_INCOMPLETE");
    }

    try {
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.payout.completed",
        entityType: "tournament_payout",
        entityId: updatedPayout.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedPayout.status,
          amount_minor: updatedPayout.amount_minor,
          settlement_status: updatedSettlement.status
        }
      });
      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.tournament_settlements.changed",
        entityType: "tournament_payout",
        entityId: updatedPayout.id,
        tournamentId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedPayout.status,
          amount_minor: updatedPayout.amount_minor,
          settlement_status: updatedSettlement.status
        }
      });
    } catch (error) {
      logger.warn(
        { err: error, payoutId: updatedPayout.id, settlementId: updatedSettlement.id, tournamentId: tournament.id, actorUserId: input.actor.id },
        "Tournament payout completion realtime emit failed after commit"
      );
    }

    try {
      await securityEventService.record({
        event: "tournament.payout_completed",
        actor: input.actor,
        message: "Tournament payout completed.",
        metadata: { tournament_id: tournament.id, settlement_id: updatedSettlement.id, payout_id: updatedPayout.id }
      });
    } catch (error) {
      logger.warn(
        { err: error, payoutId: updatedPayout.id, settlementId: updatedSettlement.id, tournamentId: tournament.id, actorUserId: input.actor.id },
        "Tournament payout completion security event record failed after commit"
      );
    }

    return { settlement: updatedSettlement, payout: updatedPayout };
  },

  updatePayoutInstructions: async (
    input: UpdateTournamentInstructionInput & { payoutId: string; actor: AuthenticatedUser }
  ): Promise<TournamentPayout> => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can update tournament payout instructions.", 403, "TOURNAMENT_PAYOUT_FORBIDDEN");
    }

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const payout = await tournamentQueries.findTournamentPayoutForUpdate(input.payoutId, client);
      if (!payout) throw new AppError("Tournament payout was not found.", 404, "TOURNAMENT_PAYOUT_NOT_FOUND");

      const snapshot = await resolveUpdatedTournamentInstructions(
        {
          tournamentId: payout.tournament_id,
          entryId: payout.entry_id,
          userId: payout.user_id,
          update: input
        },
        client
      );

      const updatedPayout = await tournamentQueries.updateTournamentPayoutInstructions(
        {
          payoutId: payout.id,
          recipientName: snapshot.recipientName!,
          bankName: snapshot.bankName!,
          accountNumber: snapshot.accountNumber!,
          accountNumberMasked: snapshot.accountNumberMasked!,
          bankCode: snapshot.bankCode,
          payoutNote: snapshot.payoutNote
        },
        client
      );

      await client.query("COMMIT");

      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.tournament_settlements.changed",
        entityType: "tournament_payout",
        entityId: updatedPayout.id,
        tournamentId: updatedPayout.tournament_id,
        actorUserId: input.actor.id,
        payload: { status: updatedPayout.status, instruction_status: updatedPayout.instruction_status }
      });

      return updatedPayout;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  completeRefund: async (input: CompleteTournamentRefundInput): Promise<{ refund: TournamentRefund }> => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can complete tournament refunds.", 403, "TOURNAMENT_REFUND_FORBIDDEN");
    }

    const client = await dbPool.connect();
    let stage = "starting tournament refund completion";
    let committed = false;
    let updatedRefund: TournamentRefund | null = null;
    let tournament: Tournament | null = null;
    try {
      await client.query("BEGIN");
      stage = "syncing operator account";
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      stage = "locking refund";
      const refund = await tournamentQueries.findTournamentRefundForUpdate(input.refundId, client);
      if (!refund) throw new AppError("Tournament refund was not found.", 404, "TOURNAMENT_REFUND_NOT_FOUND");
      if (refund.status !== "queued") {
        throw new AppError("Only queued tournament refunds can be completed.", 409, "TOURNAMENT_REFUND_NOT_COMPLETABLE");
      }

      stage = "locking tournament";
      tournament = await tournamentQueries.findByIdForUpdate(refund.tournament_id, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");

      stage = "marking refund completed";
      updatedRefund = await tournamentQueries.updateTournamentRefundStatus(
        refund.id,
        "completed",
        input.actor.id,
        input.refundReference,
        input.completionProofUrl,
        client
      );

      if (refund.contribution_id) {
        stage = "marking contribution refunded";
        await tournamentQueries.updatePrizeContributionStatus(
          {
            id: refund.contribution_id,
            status: "refunded",
            reviewedByUserId: input.actor.id,
            notes: "Refund completed from tournament settlement ops."
          },
          client
        );
      }

      if (refund.entry_id) {
        stage = "marking entry funding refunded";
        await tournamentQueries.updateEntryFundingStatus(refund.entry_id, "refunded", client);
      }

      stage = "writing refund ledger transaction";
      await ledgerService.appendBalancedTransaction(
        [
          {
            matchRoomId: null,
            participantId: null,
            userId: refund.user_id,
            entryType: "manual_refund_completed",
            direction: "debit",
            accountType: "refund_liability",
            currency: refund.currency,
            amountMinor: refund.amount_minor,
            sourceType: "tournament_refund",
            sourceId: refund.id,
            createdByUserId: input.actor.id
          },
          {
            matchRoomId: null,
            participantId: null,
            userId: refund.user_id,
            entryType: "manual_refund_completed",
            direction: "credit",
            accountType: "platform_cash",
            currency: refund.currency,
            amountMinor: refund.amount_minor,
            sourceType: "tournament_refund",
            sourceId: refund.id,
            createdByUserId: input.actor.id
          }
        ],
        client
      );

      stage = "checking remaining queued refunds";
      const remainingQueuedResult = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM tournament_refunds
         WHERE tournament_id = $1
           AND status = 'queued'`,
        [refund.tournament_id]
      );
      const remainingQueued = Number.parseInt(remainingQueuedResult.rows[0]?.count ?? "0", 10);
      if (remainingQueued === 0 && tournament.status !== "refunded") {
        stage = "closing refunded tournament";
        await tournamentQueries.updateStatus(tournament.id, "refunded", client);
        await tournamentQueries.createStateEvent(
          {
            tournamentId: tournament.id,
            fromStatus: tournament.status,
            toStatus: "refunded",
            actorUserId: input.actor.id,
            reason: "tournament_refunds_completed",
            metadata: { refund_id: refund.id }
          },
          client
        );
        tournament.status = "refunded";
      }

      stage = "committing tournament refund completion";
      await client.query("COMMIT");
      committed = true;
    } catch (error) {
      if (!committed) {
        await client.query("ROLLBACK");
      }
      if (error instanceof AppError) throw error;
      throw tournamentSettlementStageError("TOURNAMENT_REFUND_COMPLETION_FAILED", stage, error);
    } finally {
      client.release();
    }

    if (!updatedRefund || !tournament) {
      throw new AppError("Tournament refund completion did not produce a final refund state.", 500, "TOURNAMENT_REFUND_COMPLETION_INCOMPLETE");
    }

    try {
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.refund.completed",
        entityType: "tournament_refund",
        entityId: updatedRefund.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedRefund.status,
          amount_minor: updatedRefund.amount_minor
        }
      });
      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.tournament_refunds.changed",
        entityType: "tournament_refund",
        entityId: updatedRefund.id,
        tournamentId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          status: updatedRefund.status,
          amount_minor: updatedRefund.amount_minor
        }
      });
    } catch (error) {
      logger.warn(
        { err: error, refundId: updatedRefund.id, tournamentId: tournament.id, actorUserId: input.actor.id },
        "Tournament refund completion realtime emit failed after commit"
      );
    }

    try {
      await securityEventService.record({
        event: "tournament.refund_completed",
        actor: input.actor,
        message: "Tournament refund completed.",
        metadata: { tournament_id: tournament.id, refund_id: updatedRefund.id }
      });
    } catch (error) {
      logger.warn(
        { err: error, refundId: updatedRefund.id, tournamentId: tournament.id, actorUserId: input.actor.id },
        "Tournament refund completion security event record failed after commit"
      );
    }

    return { refund: updatedRefund };
  },

  updateRefundInstructions: async (
    input: UpdateTournamentInstructionInput & { refundId: string; actor: AuthenticatedUser }
  ): Promise<TournamentRefund> => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can update tournament refund instructions.", 403, "TOURNAMENT_REFUND_FORBIDDEN");
    }

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const refund = await tournamentQueries.findTournamentRefundForUpdate(input.refundId, client);
      if (!refund) throw new AppError("Tournament refund was not found.", 404, "TOURNAMENT_REFUND_NOT_FOUND");

      const snapshot = await resolveUpdatedTournamentInstructions(
        {
          tournamentId: refund.tournament_id,
          entryId: refund.entry_id,
          userId: refund.user_id,
          update: input
        },
        client
      );

      const updatedRefund = await tournamentQueries.updateTournamentRefundInstructions(
        {
          refundId: refund.id,
          recipientName: snapshot.recipientName!,
          bankName: snapshot.bankName!,
          accountNumber: snapshot.accountNumber!,
          accountNumberMasked: snapshot.accountNumberMasked!,
          bankCode: snapshot.bankCode,
          payoutNote: snapshot.payoutNote
        },
        client
      );

      await client.query("COMMIT");

      await realtimeEventService.emitForOperators({
        eventType: "admin.queue.tournament_refunds.changed",
        entityType: "tournament_refund",
        entityId: updatedRefund.id,
        tournamentId: updatedRefund.tournament_id,
        actorUserId: input.actor.id,
        payload: { status: updatedRefund.status, instruction_status: updatedRefund.instruction_status }
      });

      return updatedRefund;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  listSettlements: async (status?: TournamentSettlementStatus, limit?: number) =>
    tournamentQueries.listTournamentSettlements(status, limit),
  listPayouts: async (status?: TournamentPayoutStatus, limit?: number) =>
    tournamentQueries.listTournamentPayouts(status, limit),
  listRefunds: async (status?: TournamentRefundStatus, limit?: number) =>
    tournamentQueries.listTournamentRefunds(status, limit),

  applyCumulativeScores: async (input: ApplyCumulativeScoresInput) => {
    if (!isOperator(input.actor)) {
      throw new AppError("Only operators can apply cumulative tournament scores.", 403, "TOURNAMENT_SCORE_FORBIDDEN");
    }

    const client = await dbPool.connect();
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        { id: input.actor.id, email: input.actor.email, role: input.actor.role, status: input.actor.status },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");
      if (!cumulativeTournamentFormats.has(tournament.format)) {
        throw new AppError("This tournament format does not use cumulative scoring.", 409, "TOURNAMENT_NOT_CUMULATIVE");
      }

      const match = await tournamentQueries.findMatchByIdForUpdate(input.matchId, client);
      if (!match || match.tournament_id !== tournament.id) {
        throw new AppError("Tournament match was not found.", 404, "TOURNAMENT_MATCH_NOT_FOUND");
      }
      if (match.status === "completed") {
        throw new AppError("Scores have already been applied for this tournament match.", 409, "TOURNAMENT_MATCH_SCORED");
      }

      const stage = await tournamentQueries.findStageForUpdate(match.stage_id, client);
      if (!stage) throw new AppError("Tournament stage was not found.", 404, "TOURNAMENT_STAGE_NOT_FOUND");

      const sides = await tournamentQueries.listMatchSidesWithEntries(match.id, client);
      const entrantSides = sides.filter((side) => side.entry_id);
      const sideByEntry = new Map(entrantSides.map((side) => [side.entry_id!, side]));
      if (input.results.length !== entrantSides.length) {
        throw new AppError("Cumulative scores must include every entrant in the heat/run.", 409, "TOURNAMENT_SCORE_SET_INCOMPLETE", {
          expected_results: entrantSides.length,
          received_results: input.results.length
        });
      }

      const seenEntries = new Set<string>();
      const enrichedResults = input.results.map((result) => {
        const side = sideByEntry.get(result.entryId);
        if (!side) {
          throw new AppError("Score result references an entrant outside this tournament match.", 409, "TOURNAMENT_SCORE_ENTRY_MISMATCH");
        }
        if (seenEntries.has(result.entryId)) {
          throw new AppError("Score results must include each entrant only once.", 400, "TOURNAMENT_SCORE_DUPLICATE_ENTRY");
        }
        seenEntries.add(result.entryId);
        return { ...result, side };
      });

      const ordered = sortCumulativeResults(enrichedResults);
      const placementByEntry = new Map<string, number>();
      ordered.forEach((result, index) => {
        placementByEntry.set(result.entryId, result.placement ?? index + 1);
      });

      const standings = await tournamentQueries.listStageStandingsForUpdate(
        { tournamentId: tournament.id, stageId: stage.id },
        client
      );
      const standingsByEntry = new Map(standings.map((standing) => [standing.entry_id, standing]));
      const settings = { ...stage.settings, ...(tournament.settings ?? {}) };

      for (const result of enrichedResults) {
        const standing = standingsByEntry.get(result.entryId);
        const placement = placementByEntry.get(result.entryId)!;
        const kills = result.kills ?? 0;
        const rawScore = result.score ?? 0;
        const bonus = result.bonusPoints ?? 0;
        const penalty = result.penaltyPoints ?? 0;
        const killPoints = kills * pointsSetting(settings, "kill_points", 1);
        const placementScore = placementPoints(settings, placement, entrantSides.length);
        const totalPoints = rawScore + killPoints + placementScore + bonus - penalty;
        const currentEvents = standing ? numericTiebreaker(standing, "events_played") : 0;
        const currentCumulative = standing ? numericTiebreaker(standing, "cumulative_score") : 0;
        const currentKills = standing ? numericTiebreaker(standing, "kills") : 0;
        const currentBestPlacement = standing ? numericTiebreaker(standing, "best_placement") || Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
        const currentBestTime = standing ? numericTiebreaker(standing, "best_time_ms") || Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
        const bestTime = typeof result.timeMs === "number" ? Math.min(currentBestTime, result.timeMs) : currentBestTime;

        await tournamentQueries.updateMatchSideResult(
          {
            id: result.side.id,
            result: placement === 1 ? "won" : "lost",
            isWinner: placement === 1,
            score: totalPoints,
            metadata: {
              placement,
              raw_score: rawScore,
              kills,
              kill_points: killPoints,
              placement_points: placementScore,
              bonus_points: bonus,
              penalty_points: penalty,
              total_points: totalPoints,
              time_ms: result.timeMs ?? null,
              cumulative_scoring: true,
              applied_by_user_id: input.actor.id,
              ...result.metadata
            }
          },
          client
        );

        await tournamentQueries.updateStandingRecord(
          {
            tournamentId: tournament.id,
            stageId: stage.id,
            entryId: result.entryId,
            winsDelta: placement === 1 ? 1 : 0,
            lossesDelta: placement === 1 ? 0 : 1,
            pointsDelta: totalPoints,
            tiebreakers: {
              events_played: currentEvents + 1,
              cumulative_score: currentCumulative + totalPoints,
              kills: currentKills + kills,
              best_placement: Math.min(currentBestPlacement, placement),
              best_time_ms: bestTime === Number.MAX_SAFE_INTEGER ? null : bestTime,
              last_placement: placement,
              last_total_points: totalPoints
            },
            metadata: {
              last_scored_match_id: match.id,
              last_scored_at: new Date().toISOString()
            }
          },
          client
        );
      }

      await tournamentQueries.updateMatchStatus(
        {
          id: match.id,
          status: "completed",
          completedAt: new Date(),
          resultSummary: input.reason,
          metadata: {
            cumulative_scoring_applied: true,
            scoring_mode: tournament.scoring_mode,
            scored_by_user_id: input.actor.id,
            scored_at: new Date().toISOString(),
            result_count: enrichedResults.length,
            ...input.metadata
          }
        },
        client
      );

      await rerankCumulativeStandings(
        { tournamentId: tournament.id, stageId: stage.id, settings },
        client
      );
      const completion = await maybeCompleteCumulativeStage(
        {
          tournamentId: tournament.id,
          tournamentStatus: tournament.status,
          stageId: stage.id,
          roundId: match.round_id,
          format: tournament.format,
          resultReason: input.reason
        },
        client
      );

      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: completion.fromStatus ?? tournament.status,
          toStatus: completion.toStatus ?? tournament.status,
          actorUserId: input.actor.id,
          reason: completion.completed ? `${tournament.format}_cumulative_scoring_completed` : "cumulative_scores_applied",
          metadata: {
            tournament_match_id: match.id,
            stage_id: stage.id,
            round_id: match.round_id,
            result_count: enrichedResults.length,
            completion,
            ...input.metadata
          }
        },
        client
      );

      await client.query("COMMIT");
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.scores.applied",
        entityType: "tournament",
        entityId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          tournament_match_id: match.id,
          stage_id: stage.id,
          completed: completion.completed,
          result_count: enrichedResults.length
        }
      });
      await securityEventService.record({
        event: "tournament.cumulative_scores_applied",
        actor: input.actor,
        message: "Tournament cumulative scores applied.",
        metadata: { tournament_id: tournament.id, tournament_match_id: match.id, format: tournament.format }
      });

      return { match_id: match.id, results: enrichedResults.length, completed: completion.completed };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },

  applyApprovedMatchResult: applyApprovedTournamentMatchResult,

  transition: async (input: TransitionTournamentInput) => {
    const client = await dbPool.connect();
    const emailNotifications: UserNotification[] = [];
    try {
      await client.query("BEGIN");
      await appUserQueries.upsert(
        {
          id: input.actor.id,
          email: input.actor.email,
          role: input.actor.role,
          status: input.actor.status
        },
        client
      );

      const tournament = await tournamentQueries.findByIdForUpdate(input.tournamentId, client);
      if (!tournament) throw new AppError("Tournament was not found.", 404, "TOURNAMENT_NOT_FOUND");

      assertTournamentTransition(tournament.status, input.toStatus);
      const updated = await tournamentQueries.updateStatus(tournament.id, input.toStatus, client);
      let balanceRefundMinor = 0;
      let balanceRefundCount = 0;
      if (["cancelled", "voided"].includes(input.toStatus)) {
        const balanceEntries = await tournamentQueries.listApprovedBalanceFundedEntriesForUpdate(tournament.id, client);
        for (const entry of balanceEntries) {
          const account = await walletQueries.findOrCreateAccountForUpdate(entry.captain_user_id, tournament.currency, client);
          const hold = await walletQueries.findActiveHoldForUpdate(account.id, "tournament", entry.id, client);
          if (!hold) continue;
          const releaseTransactionId = randomUUID();
          await walletService.appendWalletTransaction(
            {
              account,
              deltas: holdReleaseDeltas(hold.amount_minor, hold.metadata),
              entryType: "tournament_hold_released",
              sourceType: "tournament",
              sourceId: entry.id,
              transactionId: releaseTransactionId,
              createdByUserId: input.actor.id,
              metadata: { tournament_id: tournament.id, entry_id: entry.id, reason: input.reason, transition_to: input.toStatus }
            },
            client
          );
          await walletQueries.updateHoldStatus(
            { holdId: hold.id, status: "released", ledgerTransactionId: releaseTransactionId },
            client
          );
          await tournamentQueries.updateEntryFundingStatus(entry.id, "refunded", client);
          balanceRefundMinor += hold.amount_minor;
          balanceRefundCount += 1;
          emailNotifications.push(await createTournamentNotification(
            {
              userId: entry.captain_user_id,
              actorUserId: input.actor.id,
              title: "Tournament entry returned to balance",
              body: `${tournament.title}: your entry fee has been returned to your Skillsroom Balance.`,
              tournamentId: tournament.id,
              tournamentTitle: tournament.title,
              notificationType: "tournament_wallet_refund",
              metadata: {
                entry_id: entry.id,
                wallet_hold_id: hold.id,
                amount_minor: hold.amount_minor,
                currency: hold.currency,
                reason: input.reason,
                transition_to: input.toStatus
              }
            },
            client
          ));
        }
      }
      await tournamentQueries.createStateEvent(
        {
          tournamentId: tournament.id,
          fromStatus: tournament.status,
          toStatus: input.toStatus,
          actorUserId: input.actor.id,
          reason: input.reason,
          metadata: {
            ...input.metadata,
            balance_refund_count: balanceRefundCount,
            balance_refund_minor: balanceRefundMinor
          }
        },
        client
      );

      await client.query("COMMIT");
      scheduleNotificationEmails(emailNotifications);
      await realtimeEventService.emitTournamentEvent(tournament.id, {
        eventType: "tournament.transitioned",
        entityType: "tournament",
        entityId: tournament.id,
        actorUserId: input.actor.id,
        payload: {
          from_status: tournament.status,
          to_status: input.toStatus,
          reason: input.reason,
          balance_refund_count: balanceRefundCount,
          balance_refund_minor: balanceRefundMinor
        }
      });
      await securityEventService.record({
        event: "tournament.transitioned",
        actor: input.actor,
        message: "Tournament state changed.",
        metadata: {
          tournament_id: tournament.id,
          from_status: tournament.status,
          to_status: input.toStatus,
          reason: input.reason,
          balance_refund_count: balanceRefundCount,
          balance_refund_minor: balanceRefundMinor
        }
      });

      return updated;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
};
