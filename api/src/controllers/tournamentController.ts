import type { Request, Response } from "express";
import { tournamentService } from "../services/tournamentService.js";
import type { TournamentFormat, TournamentStatus } from "../types/domain.js";
import { AppError } from "../utils/AppError.js";
import { ok } from "../utils/apiResponse.js";
import { sendCachedOk, setCache } from "../utils/httpCache.js";

function requiredParam(value: unknown, name: string) {
  if (typeof value !== "string") {
    throw new AppError(`Route parameter ${name} is required.`, 400, "ROUTE_PARAM_REQUIRED");
  }

  return value;
}

function requireUser(req: Request) {
  if (!req.authUser) {
    throw new AppError("Authentication is required.", 401, "AUTH_REQUIRED");
  }

  return req.authUser;
}

function optionalDate(value: unknown) {
  return typeof value === "string" ? new Date(value) : undefined;
}

export const tournamentController = {
  list: async (req: Request, res: Response) => {
    const filters = {
      status: req.query.status as TournamentStatus | undefined,
      format: req.query.format as TournamentFormat | undefined,
      gameId: req.query.game_id as string | undefined,
      cursor: req.query.cursor as string | undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined
    };
    if (req.query.view === "list") {
      sendCachedOk(req, res, await tournamentService.listSummaryPage(filters), "private-summary");
      return;
    }

    setCache(res, "sensitive");
    const tournaments = await tournamentService.list(filters);
    res.json(ok({ tournaments }));
  },

  create: async (req: Request, res: Response) => {
    const tournament = await tournamentService.create({
      actor: requireUser(req),
      title: req.body.title,
      description: req.body.description,
      slug: req.body.slug,
      gameSlug: req.body.game_slug,
      rulesetSlug: req.body.ruleset_slug,
      format: req.body.format,
      entryType: req.body.entry_type,
      feeMode: req.body.fee_mode,
      scoringMode: req.body.scoring_mode,
      prizeDistributionMode: req.body.prize_distribution_mode,
      currency: req.body.currency,
      entryFeeAmountMinor: req.body.entry_fee_amount_minor,
      sponsoredPrizePoolMinor: req.body.sponsored_prize_pool_minor,
      guaranteedPrizePoolMinor: req.body.guaranteed_prize_pool_minor,
      commissionBps: req.body.commission_bps,
      minEntries: req.body.min_entries,
      maxEntries: req.body.max_entries,
      teamSizeMin: req.body.team_size_min,
      teamSizeMax: req.body.team_size_max,
      registrationOpensAt: optionalDate(req.body.registration_opens_at),
      registrationClosesAt: optionalDate(req.body.registration_closes_at),
      startsAt: optionalDate(req.body.starts_at),
      endsAt: optionalDate(req.body.ends_at),
      settings: req.body.settings,
      metadata: req.body.metadata
    });

    res.status(201).json(ok({ tournament }));
  },

  detail: async (req: Request, res: Response) => {
    const detail = req.query.view === "summary"
      ? await tournamentService.summary(requiredParam(req.params.id, "id"), requireUser(req).id)
      : await tournamentService.detail(requiredParam(req.params.id, "id"));
    if (req.query.view === "summary") {
      sendCachedOk(req, res, detail, "private-summary");
      return;
    }
    setCache(res, "sensitive");
    res.json(ok(detail));
  },

  entrants: async (req: Request, res: Response) => {
    res.json(ok(await tournamentService.entrants(
      requiredParam(req.params.id, "id"),
      req.query.view === "full" ? "full" : "summary",
      requireUser(req).id
    )));
  },

  bracket: async (req: Request, res: Response) => {
    res.json(ok(await tournamentService.bracket(requiredParam(req.params.id, "id"), req.query.view === "full" ? "full" : "summary")));
  },

  funding: async (req: Request, res: Response) => {
    res.json(ok(await tournamentService.funding(requiredParam(req.params.id, "id"), req.query.view === "full" ? "full" : "summary")));
  },

  resultReviews: async (req: Request, res: Response) => {
    res.json(ok(await tournamentService.resultReviews(requiredParam(req.params.id, "id"))));
  },

  activity: async (req: Request, res: Response) => {
    res.json(ok(await tournamentService.activity(requiredParam(req.params.id, "id"))));
  },

  listHosts: async (req: Request, res: Response) => {
    const result = await tournamentService.listHosts({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req)
    });

    res.json(ok(result));
  },

  grantHost: async (req: Request, res: Response) => {
    const result = await tournamentService.grantHost({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      userId: req.body.user_id,
      username: req.body.username,
      role: req.body.role,
      permissions: req.body.permissions,
      notes: req.body.notes
    });

    res.status(201).json(ok(result));
  },

  updateHostEvent: async (req: Request, res: Response) => {
    const result = await tournamentService.updateHostManagedEvent({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      title: req.body.title,
      description: req.body.description,
      registrationOpensAt: optionalDate(req.body.registration_opens_at),
      registrationClosesAt: optionalDate(req.body.registration_closes_at),
      startsAt: optionalDate(req.body.starts_at),
      endsAt: optionalDate(req.body.ends_at),
      settings: req.body.settings
    });

    res.json(ok(result));
  },

  register: async (req: Request, res: Response) => {
    const result = await tournamentService.register({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      displayName: req.body.display_name,
      teamName: req.body.team_name,
      metadata: req.body.metadata
    });

    res.status(201).json(ok(result));
  },

  checkIn: async (req: Request, res: Response) => {
    const result = await tournamentService.checkIn({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req)
    });

    res.json(ok(result));
  },

  submitContribution: async (req: Request, res: Response) => {
    const result = await tournamentService.submitContribution({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      source: req.body.source,
      amountMinor: req.body.amount_minor,
      collectionBankName: req.body.collection_bank_name,
      collectionAccountNumber: req.body.collection_account_number,
      collectionAccountName: req.body.collection_account_name,
      externalReference: req.body.external_reference,
      proofUrl: req.body.proof_url,
      payoutRecipientName: req.body.payout_recipient_name,
      payoutBankName: req.body.payout_bank_name,
      payoutAccountNumber: req.body.payout_account_number,
      payoutBankCode: req.body.payout_bank_code,
      payoutNote: req.body.payout_note,
      notes: req.body.notes,
      metadata: req.body.metadata
    });

    res.status(201).json(ok(result));
  },

  payEntryWithBalance: async (req: Request, res: Response) => {
    const result = await tournamentService.payEntryWithBalance({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req)
    });

    res.status(201).json(ok(result));
  },

  contributionQueue: async (req: Request, res: Response) => {
    const contributions = await tournamentService.listContributionQueue(
      req.query.status as never,
      Number(req.query.limit ?? 25)
    );
    res.json(ok({ contributions }));
  },

  reviewContribution: async (req: Request, res: Response) => {
    const result = await tournamentService.reviewContribution({
      contributionId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      decision: req.body.decision,
      note: req.body.note
    });

    res.json(ok(result));
  },

  seed: async (req: Request, res: Response) => {
    const result = await tournamentService.seed({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      mode: req.body.mode,
      entryIds: req.body.entry_ids,
      reason: req.body.reason
    });

    res.json(ok(result));
  },

  generateStructure: async (req: Request, res: Response) => {
    const result = await tournamentService.generateStructure({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      force: req.body.force,
      reason: req.body.reason
    });

    res.json(ok(result));
  },

  linkMatchRooms: async (req: Request, res: Response) => {
    const result = await tournamentService.linkMatchRooms({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      roundId: req.body.round_id,
      matchId: req.body.match_id,
      reason: req.body.reason
    });

    res.json(ok(result));
  },

  applyCumulativeScores: async (req: Request, res: Response) => {
    const result = await tournamentService.applyCumulativeScores({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      matchId: req.body.match_id,
      results: req.body.results.map((item: Record<string, unknown>) => ({
        entryId: item.entry_id as string,
        placement: item.placement as number | undefined,
        score: item.score as number | undefined,
        kills: item.kills as number | undefined,
        timeMs: item.time_ms as number | undefined,
        bonusPoints: item.bonus_points as number | undefined,
        penaltyPoints: item.penalty_points as number | undefined,
        metadata: item.metadata as Record<string, unknown> | undefined
      })),
      reason: req.body.reason,
      metadata: req.body.metadata
    });

    res.json(ok(result));
  },

  reviewMatchResult: async (req: Request, res: Response) => {
    const result = await tournamentService.reviewMatchResult({
      tournamentId: requiredParam(req.params.id, "id"),
      matchId: requiredParam(req.params.matchId, "matchId"),
      actor: requireUser(req),
      decision: req.body.decision,
      winningEntryId: req.body.winning_entry_id,
      penalizedEntryId: req.body.penalized_entry_id,
      resultClaimId: req.body.result_claim_id,
      scoreSummary: req.body.score_summary,
      note: req.body.note,
      metadata: req.body.metadata
    });

    res.json(ok(result));
  },

  reserveSettlement: async (req: Request, res: Response) => {
    const result = await tournamentService.reserveSettlement({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      notes: req.body.notes
    });

    res.json(ok(result));
  },

  reserveRefunds: async (req: Request, res: Response) => {
    const result = await tournamentService.reserveRefunds({
      tournamentId: requiredParam(req.params.id, "id"),
      actor: requireUser(req),
      reason: req.body.reason
    });

    res.json(ok(result));
  },

  transition: async (req: Request, res: Response) => {
    const tournament = await tournamentService.transition({
      tournamentId: requiredParam(req.params.id, "id"),
      toStatus: req.body.to_status,
      actor: requireUser(req),
      reason: req.body.reason,
      metadata: req.body.metadata
    });

    res.json(ok({ tournament }));
  }
};
