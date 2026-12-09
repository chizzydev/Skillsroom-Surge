import { z } from "zod";
import { appEvidenceUriSchema } from "./evidenceUri.js";

export const tournamentFormatSchema = z.enum([
  "single_elimination",
  "double_elimination",
  "round_robin",
  "swiss",
  "group_stage_playoffs",
  "league",
  "season",
  "free_for_all",
  "leaderboard",
  "race",
  "time_trial",
  "grand_prix"
]);

export const tournamentStatusSchema = z.enum([
  "draft",
  "published",
  "registration_open",
  "registration_locked",
  "seeding",
  "in_progress",
  "awaiting_results",
  "under_review",
  "disputed",
  "settlement_pending",
  "completed",
  "cancelled",
  "voided"
]);

export const createTournamentSchema = z
  .object({
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().max(4000).optional(),
    slug: z.string().trim().min(3).max(90).optional(),
    game_slug: z.string().trim().min(2).max(80),
    ruleset_slug: z.string().trim().min(2).max(120).optional(),
    format: tournamentFormatSchema,
    entry_type: z.enum(["solo", "team"]).default("solo"),
    fee_mode: z.enum(["free", "paid", "sponsored", "hybrid"]).default("free"),
    scoring_mode: z.enum(["match_win_loss", "cumulative_score", "points", "placement"]).default("match_win_loss"),
    prize_distribution_mode: z
      .enum(["winner_take_all", "top_2_split", "top_3_split", "custom_fixed", "custom_percentage"])
      .default("winner_take_all"),
    currency: z.string().trim().length(3).default("NGN"),
    entry_fee_amount_minor: z.coerce.number().int().min(0).max(100_000_000).default(0),
    sponsored_prize_pool_minor: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
    guaranteed_prize_pool_minor: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
    commission_bps: z.coerce.number().int().min(0).max(3000).default(1000),
    min_entries: z.coerce.number().int().min(2).max(100_000).default(2),
    max_entries: z.coerce.number().int().min(2).max(100_000),
    team_size_min: z.coerce.number().int().min(1).max(100).default(1),
    team_size_max: z.coerce.number().int().min(1).max(100).default(1),
    registration_opens_at: z.string().datetime().optional(),
    registration_closes_at: z.string().datetime().optional(),
    starts_at: z.string().datetime().optional(),
    ends_at: z.string().datetime().optional(),
    settings: z.record(z.unknown()).optional(),
    metadata: z.record(z.unknown()).optional()
  })
  .superRefine((value, ctx) => {
    if (value.max_entries < value.min_entries) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["max_entries"],
        message: "max_entries must be greater than or equal to min_entries."
      });
    }

    if (value.team_size_max < value.team_size_min) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["team_size_max"],
        message: "team_size_max must be greater than or equal to team_size_min."
      });
    }

    if (value.entry_type === "solo" && (value.team_size_min !== 1 || value.team_size_max !== 1)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["entry_type"],
        message: "Solo tournaments must use a team size of exactly 1."
      });
    }

    if (value.entry_type === "team" && value.team_size_max < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["team_size_max"],
        message: "Team tournaments must allow at least 2 members."
      });
    }

    if (value.fee_mode === "free" && value.entry_fee_amount_minor !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["entry_fee_amount_minor"],
        message: "Free tournaments cannot require an entry fee."
      });
    }

    if ((value.fee_mode === "paid" || value.fee_mode === "hybrid") && value.entry_fee_amount_minor <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["entry_fee_amount_minor"],
        message: "Paid or hybrid tournaments require an entry fee."
      });
    }

    if (
      value.registration_opens_at &&
      value.registration_closes_at &&
      new Date(value.registration_closes_at) < new Date(value.registration_opens_at)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["registration_closes_at"],
        message: "registration_closes_at cannot be before registration_opens_at."
      });
    }

    if (value.starts_at && value.ends_at && new Date(value.ends_at) < new Date(value.starts_at)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ends_at"],
        message: "ends_at cannot be before starts_at."
      });
    }
  });

export const listTournamentsQuerySchema = z.object({
  view: z.enum(["list", "full"]).default("full"),
  status: tournamentStatusSchema.optional(),
  format: tournamentFormatSchema.optional(),
  game_id: z.string().uuid().optional(),
  cursor: z.string().trim().min(1).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50)
});

export const tournamentDetailQuerySchema = z.object({
  view: z.enum(["summary", "full"]).default("full")
});

export const tournamentSliceQuerySchema = z.object({
  view: z.enum(["summary", "full"]).default("summary")
});

export const tournamentParamsSchema = z.object({
  id: z.string().uuid()
});

export const tournamentMatchParamsSchema = z.object({
  id: z.string().uuid(),
  matchId: z.string().uuid()
});

export const transitionTournamentSchema = z.object({
  to_status: tournamentStatusSchema,
  reason: z.string().trim().min(3).max(180),
  metadata: z.record(z.unknown()).optional()
});

export const registerTournamentSchema = z.object({
  display_name: z.string().trim().min(2).max(80).optional(),
  team_name: z.string().trim().min(2).max(80).optional(),
  metadata: z.record(z.unknown()).optional()
});

const proofUriSchema = appEvidenceUriSchema("Proof must be a hardened Skillsroom evidence file or an HTTP(S) URL.");

export const submitTournamentContributionSchema = z.object({
  source: z.enum(["participant_entries", "sponsor_contribution", "platform_bonus", "manual_adjustment"]),
  amount_minor: z.coerce.number().int().min(0).max(1_000_000_000),
  collection_bank_name: z.string().trim().min(2).max(120).optional(),
  collection_account_number: z.string().trim().regex(/^\d{6,20}$/, "Collection account number must be 6 to 20 digits.").optional(),
  collection_account_name: z.string().trim().min(2).max(120).optional(),
  external_reference: z.string().trim().min(2).max(160).optional(),
  proof_url: proofUriSchema.optional(),
  payout_recipient_name: z.string().trim().min(2).max(120).optional(),
  payout_bank_name: z.string().trim().min(2).max(120).optional(),
  payout_account_number: z.string().trim().regex(/^\d{6,20}$/, "Account number must be 6 to 20 digits.").optional(),
  payout_bank_code: z.string().trim().min(2).max(40).optional(),
  payout_note: z.string().trim().max(240).optional(),
  notes: z.string().trim().min(2).max(500).optional(),
  metadata: z.record(z.unknown()).optional()
}).superRefine((value, ctx) => {
  if (value.source !== "platform_bonus") {
    if (!value.collection_bank_name) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["collection_bank_name"], message: "Collection bank is required for manual payment proof." });
    }
    if (!value.collection_account_number) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["collection_account_number"], message: "Collection account number is required for manual payment proof." });
    }
    if (!value.collection_account_name) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["collection_account_name"], message: "Collection account name is required for manual payment proof." });
    }
  }

  if (value.source !== "participant_entries") return;

  if (!value.payout_recipient_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payout_recipient_name"], message: "Payout recipient name is required for participant entry funding." });
  }
  if (!value.payout_bank_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payout_bank_name"], message: "Payout bank is required for participant entry funding." });
  }
  if (!value.payout_account_number) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["payout_account_number"], message: "Payout account number is required for participant entry funding." });
  }
});

export const payTournamentEntryWithBalanceSchema = z.object({}).strict();

export const listTournamentContributionsQuerySchema = z.object({
  status: z.enum(["planned", "submitted", "approved", "rejected", "cancelled", "refunded"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25)
});

export const tournamentContributionParamsSchema = z.object({
  id: z.string().uuid()
});

export const reviewTournamentContributionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().min(2).max(500).optional()
});

export const seedTournamentSchema = z
  .object({
    mode: z.enum(["registration_order", "random", "reputation", "manual"]),
    entry_ids: z.array(z.string().uuid()).optional(),
    reason: z.string().trim().min(3).max(180).default("tournament_seeded")
  })
  .superRefine((value, ctx) => {
    if (value.mode === "manual" && (!value.entry_ids || value.entry_ids.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["entry_ids"],
        message: "Manual seeding requires at least two entry IDs."
      });
    }
  });

export const generateTournamentStructureSchema = z.object({
  force: z.coerce.boolean().default(false),
  reason: z.string().trim().min(3).max(180).default("tournament_structure_generated")
});

export const linkTournamentMatchRoomsSchema = z.object({
  round_id: z.string().uuid().optional(),
  match_id: z.string().uuid().optional(),
  reason: z.string().trim().min(3).max(180).default("tournament_match_rooms_linked")
});

const cumulativeScoreResultSchema = z
  .object({
    entry_id: z.string().uuid(),
    placement: z.coerce.number().int().min(1).max(100000).optional(),
    score: z.coerce.number().min(-1_000_000).max(1_000_000).optional(),
    kills: z.coerce.number().int().min(0).max(100000).optional(),
    time_ms: z.coerce.number().int().min(0).max(7 * 24 * 60 * 60 * 1000).optional(),
    bonus_points: z.coerce.number().min(0).max(1_000_000).optional(),
    penalty_points: z.coerce.number().min(0).max(1_000_000).optional(),
    metadata: z.record(z.unknown()).optional()
  })
  .superRefine((value, ctx) => {
    if (
      value.placement === undefined &&
      value.score === undefined &&
      value.kills === undefined &&
      value.time_ms === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Each cumulative score result needs placement, score, kills, or time_ms."
      });
    }
  });

export const applyTournamentCumulativeScoresSchema = z.object({
  match_id: z.string().uuid(),
  results: z.array(cumulativeScoreResultSchema).min(1).max(1000),
  reason: z.string().trim().min(3).max(180).default("cumulative_scores_applied"),
  metadata: z.record(z.unknown()).optional()
});

export const reviewTournamentMatchResultSchema = z.object({
  decision: z.enum(["confirm_score", "mark_disputed", "void_match", "forfeit_entry", "no_show_entry", "disqualify_entry"]),
  winning_entry_id: z.string().uuid().optional(),
  penalized_entry_id: z.string().uuid().optional(),
  result_claim_id: z.string().uuid().optional(),
  score_summary: z.string().trim().min(2).max(160).optional(),
  note: z.string().trim().min(2).max(500).optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
}).superRefine((value, ctx) => {
  if (["confirm_score", "forfeit_entry", "no_show_entry", "disqualify_entry"].includes(value.decision) && !value.winning_entry_id && !value.penalized_entry_id) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A winning or penalized entry is required for this decision.",
      path: ["winning_entry_id"]
    });
  }
  if (["forfeit_entry", "no_show_entry", "disqualify_entry"].includes(value.decision) && !value.penalized_entry_id) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A penalized entry is required for forfeits, no-shows, and disqualifications.",
      path: ["penalized_entry_id"]
    });
  }
});

export const reserveTournamentSettlementSchema = z.object({
  notes: z.string().trim().min(2).max(500).optional()
});

export const reserveTournamentRefundsSchema = z.object({
  reason: z.string().trim().min(2).max(500)
});

export const grantTournamentHostSchema = z
  .object({
    user_id: z.string().trim().min(3).max(160).optional(),
    username: z.string().trim().min(3).max(40).optional(),
    role: z.enum(["creator", "co_host", "sponsor"]),
    permissions: z
      .object({
        manage_event: z.coerce.boolean().optional(),
        manage_sponsors: z.coerce.boolean().optional(),
        view_finances: z.coerce.boolean().optional()
      })
      .optional(),
    notes: z.string().trim().min(2).max(500).optional()
  })
  .superRefine((value, ctx) => {
    if (!value.user_id && !value.username) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["username"],
        message: "A user ID or username is required."
      });
    }
  });

export const updateTournamentHostEventSchema = z
  .object({
    title: z.string().trim().min(3).max(140).optional(),
    description: z.string().trim().max(4000).optional(),
    registration_opens_at: z.string().datetime().optional(),
    registration_closes_at: z.string().datetime().optional(),
    starts_at: z.string().datetime().optional(),
    ends_at: z.string().datetime().optional(),
    settings: z
      .object({
        sponsor_label: z.string().trim().max(120).optional(),
        sponsor_url: z.string().url().max(500).optional(),
        creator_notes: z.string().trim().max(1000).optional(),
        featured: z.coerce.boolean().optional()
      })
      .optional()
  })
  .superRefine((value, ctx) => {
    if (
      value.registration_opens_at &&
      value.registration_closes_at &&
      new Date(value.registration_closes_at) < new Date(value.registration_opens_at)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["registration_closes_at"],
        message: "registration_closes_at cannot be before registration_opens_at."
      });
    }

    if (value.starts_at && value.ends_at && new Date(value.ends_at) < new Date(value.starts_at)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ends_at"],
        message: "ends_at cannot be before starts_at."
      });
    }
  });
