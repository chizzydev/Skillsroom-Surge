import { dbPool } from "../../config/db.js";
import type {
  JsonRecord,
  Tournament,
  TournamentEntry,
  TournamentHost,
  TournamentHostRole,
  TournamentHostStatus,
  TournamentPrizeAllocation,
  TournamentPrizeContribution,
  TournamentPrizeStatus,
  TournamentSettlement,
  TournamentPayout,
  TournamentRefund,
  TournamentContributionStatus,
  TournamentPrizeSource,
  TournamentFormat,
  TournamentScoringMode,
  TournamentEntryType,
  TournamentFeeMode,
  TournamentEntryMember,
  TournamentPrizeDistributionMode,
  TournamentMatch,
  TournamentMatchResultReview,
  TournamentMatchSide,
  TournamentRound,
  TournamentStage,
  TournamentStanding,
  TournamentResultReviewDecision,
  TournamentStageType,
  TournamentStateEvent,
  TournamentStatus
} from "../../types/domain.js";
import type { Queryable } from "../dbTypes.js";

export type TournamentListFilters = {
  status?: TournamentStatus;
  format?: TournamentFormat;
  gameId?: string;
  cursor?: string;
  limit?: number;
};

export type TournamentListRow = Tournament & {
  game_slug: string;
  game_name: string;
  ruleset_slug: string | null;
  registered_entry_count: number;
  checked_in_entry_count: number;
  approved_prize_contribution_minor: number;
};

export type TournamentSummaryRow = Pick<
  Tournament,
  | "id"
  | "slug"
  | "title"
  | "description"
  | "game_id"
  | "ruleset_id"
  | "created_by_user_id"
  | "format"
  | "entry_type"
  | "fee_mode"
  | "scoring_mode"
  | "prize_distribution_mode"
  | "currency"
  | "entry_fee_amount_minor"
  | "sponsored_prize_pool_minor"
  | "guaranteed_prize_pool_minor"
  | "commission_bps"
  | "min_entries"
  | "max_entries"
  | "team_size_min"
  | "team_size_max"
  | "status"
  | "registration_opens_at"
  | "registration_closes_at"
  | "starts_at"
  | "ends_at"
  | "created_at"
  | "updated_at"
> & {
  game_slug: string;
  game_name: string;
  ruleset_slug: string | null;
  created_by_username: string | null;
  created_by_display_name: string | null;
  registered_entry_count: number;
  checked_in_entry_count: number;
  approved_prize_contribution_minor: number;
};

export type TournamentDetail = TournamentListRow & {
  created_by_username: string | null;
  created_by_display_name: string | null;
  entries: TournamentEntry[];
  entry_members: TournamentEntryMember[];
  stages: TournamentStage[];
  rounds: TournamentRound[];
  matches: TournamentMatch[];
  match_sides: TournamentMatchSide[];
  match_check_ins: unknown[];
  result_reviews: TournamentMatchResultReview[];
  standings: TournamentStanding[];
  prize_allocations: TournamentPrizeAllocation[];
  prize_contributions: TournamentPrizeContribution[];
  hosts: Array<TournamentHost & { username?: string | null; display_name?: string | null }>;
};

export type TournamentStageSummaryRow = Pick<
  TournamentStage,
  "id" | "tournament_id" | "stage_order" | "stage_type" | "status" | "name" | "starts_at" | "completed_at" | "created_at"
> & {
  round_count: number;
  match_count: number;
  completed_match_count: number;
};

export type TournamentFundingSummary = {
  contribution_count: number;
  allocation_count: number;
  approved_contribution_minor: number;
  planned_allocation_minor: number;
  paid_allocation_minor: number;
};

export type TournamentListPage = {
  tournaments: TournamentSummaryRow[];
  next_cursor: string | null;
};

export type TournamentMatchLinkCandidate = TournamentMatch & {
  stage_name: string;
  round_name: string;
  round_number: number;
  linked_room_code: string | null;
};

export type TournamentMatchSideWithEntry = TournamentMatchSide & {
  entry_display_name: string | null;
  entry_team_name: string | null;
  captain_user_id: string | null;
};

export type TournamentMatchSideForStage = TournamentMatchSideWithEntry & {
  tournament_match_status: TournamentMatch["status"];
  round_id: string;
  round_number: number;
  bracket_path: string | null;
};

type TournamentCursor = {
  created_at: string;
  id: string;
};

function encodeTournamentCursor(row: Pick<TournamentSummaryRow, "created_at" | "id">) {
  return Buffer.from(JSON.stringify({ created_at: row.created_at, id: row.id } satisfies TournamentCursor), "utf8").toString("base64url");
}

function decodeTournamentCursor(cursor?: string): TournamentCursor | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<TournamentCursor>;
    if (typeof parsed.id !== "string" || typeof parsed.created_at !== "string") return null;
    return { created_at: parsed.created_at, id: parsed.id };
  } catch {
    return null;
  }
}

export type CreateTournamentInput = {
  slug: string;
  title: string;
  description?: string;
  gameId: string;
  rulesetId?: string;
  createdByUserId: string;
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

export const tournamentQueries = {
  countActivePublicPreviews: async (db: Queryable = dbPool): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM tournaments
       WHERE status IN (
         'published',
         'registration_open',
         'registration_locked',
         'seeding',
         'in_progress',
         'awaiting_results',
         'under_review',
         'disputed',
         'settlement_pending'
       )`
    );
    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  },

  list: async (filters: TournamentListFilters = {}, db: Queryable = dbPool): Promise<TournamentListRow[]> => {
    const result = await db.query<TournamentListRow>(
      `WITH page AS (
         SELECT *
         FROM tournaments t
         WHERE ($1::tournament_status IS NULL OR t.status = $1)
           AND ($2::tournament_format IS NULL OR t.format = $2)
           AND ($3::uuid IS NULL OR t.game_id = $3)
         ORDER BY t.starts_at NULLS LAST, t.created_at DESC
         LIMIT $4
       ),
       entry_counts AS (
         SELECT
           te.tournament_id,
           COUNT(*) FILTER (WHERE te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated'))::int AS registered_entry_count,
           COUNT(*) FILTER (WHERE te.status IN ('checked_in', 'seeded', 'active', 'eliminated'))::int AS checked_in_entry_count
         FROM tournament_entries te
         WHERE te.tournament_id IN (SELECT id FROM page)
         GROUP BY te.tournament_id
       ),
       contribution_sums AS (
         SELECT
           tpc.tournament_id,
           COALESCE(SUM(tpc.amount_minor) FILTER (WHERE tpc.status = 'approved'), 0)::int AS approved_prize_contribution_minor
         FROM tournament_prize_contributions tpc
         WHERE tpc.tournament_id IN (SELECT id FROM page)
         GROUP BY tpc.tournament_id
       )
       SELECT
         page.*,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         creator_profile.username AS created_by_username,
         creator_profile.display_name AS created_by_display_name,
         COALESCE(entry_counts.registered_entry_count, 0)::int AS registered_entry_count,
         COALESCE(entry_counts.checked_in_entry_count, 0)::int AS checked_in_entry_count,
         COALESCE(contribution_sums.approved_prize_contribution_minor, 0)::int AS approved_prize_contribution_minor
       FROM page
       INNER JOIN games g ON g.id = page.game_id
       LEFT JOIN match_rulesets r ON r.id = page.ruleset_id
       LEFT JOIN player_profiles creator_profile
         ON creator_profile.user_id = page.created_by_user_id
        AND creator_profile.visibility = 'public'
       LEFT JOIN entry_counts ON entry_counts.tournament_id = page.id
       LEFT JOIN contribution_sums ON contribution_sums.tournament_id = page.id
       ORDER BY page.starts_at NULLS LAST, page.created_at DESC`,
      [filters.status ?? null, filters.format ?? null, filters.gameId ?? null, filters.limit ?? 50]
    );

    return result.rows;
  },

  listSummary: async (filters: TournamentListFilters = {}, db: Queryable = dbPool): Promise<TournamentSummaryRow[]> => {
    const result = await db.query<TournamentSummaryRow>(
      `WITH page AS (
         SELECT *
         FROM tournaments t
         WHERE ($1::tournament_status IS NULL OR t.status = $1)
           AND ($2::tournament_format IS NULL OR t.format = $2)
           AND ($3::uuid IS NULL OR t.game_id = $3)
         ORDER BY t.starts_at NULLS LAST, t.created_at DESC
         LIMIT $4
       ),
       entry_counts AS (
         SELECT
           te.tournament_id,
           COUNT(*) FILTER (WHERE te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated'))::int AS registered_entry_count,
           COUNT(*) FILTER (WHERE te.status IN ('checked_in', 'seeded', 'active', 'eliminated'))::int AS checked_in_entry_count
         FROM tournament_entries te
         WHERE te.tournament_id IN (SELECT id FROM page)
         GROUP BY te.tournament_id
       ),
       contribution_sums AS (
         SELECT
           tpc.tournament_id,
           COALESCE(SUM(tpc.amount_minor) FILTER (WHERE tpc.status = 'approved'), 0)::int AS approved_prize_contribution_minor
         FROM tournament_prize_contributions tpc
         WHERE tpc.tournament_id IN (SELECT id FROM page)
         GROUP BY tpc.tournament_id
       )
       SELECT
         page.id,
         page.slug,
         page.title,
         page.description,
         page.game_id,
         page.ruleset_id,
         page.created_by_user_id,
         page.format,
         page.entry_type,
         page.fee_mode,
         page.scoring_mode,
         page.prize_distribution_mode,
         page.currency,
         page.entry_fee_amount_minor,
         page.sponsored_prize_pool_minor,
         page.guaranteed_prize_pool_minor,
         page.commission_bps,
         page.min_entries,
         page.max_entries,
         page.team_size_min,
         page.team_size_max,
         page.status,
         page.registration_opens_at,
         page.registration_closes_at,
         page.starts_at,
         page.ends_at,
         page.created_at,
         page.updated_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         creator_profile.username AS created_by_username,
         creator_profile.display_name AS created_by_display_name,
         COALESCE(entry_counts.registered_entry_count, 0)::int AS registered_entry_count,
         COALESCE(entry_counts.checked_in_entry_count, 0)::int AS checked_in_entry_count,
         COALESCE(contribution_sums.approved_prize_contribution_minor, 0)::int AS approved_prize_contribution_minor
       FROM page
       INNER JOIN games g ON g.id = page.game_id
       LEFT JOIN match_rulesets r ON r.id = page.ruleset_id
       LEFT JOIN player_profiles creator_profile
         ON creator_profile.user_id = page.created_by_user_id
        AND creator_profile.visibility = 'public'
       LEFT JOIN entry_counts ON entry_counts.tournament_id = page.id
       LEFT JOIN contribution_sums ON contribution_sums.tournament_id = page.id
       ORDER BY page.starts_at NULLS LAST, page.created_at DESC`,
      [filters.status ?? null, filters.format ?? null, filters.gameId ?? null, filters.limit ?? 50]
    );

    return result.rows;
  },

  listSummaryPage: async (filters: TournamentListFilters = {}, db: Queryable = dbPool): Promise<TournamentListPage> => {
    const cursor = decodeTournamentCursor(filters.cursor);
    const limit = Math.min(Math.max(filters.limit ?? 24, 1), 100);
    const result = await db.query<TournamentSummaryRow>(
      `WITH page AS (
         SELECT *
         FROM tournaments t
         WHERE ($1::tournament_status IS NULL OR t.status = $1)
           AND ($2::tournament_format IS NULL OR t.format = $2)
           AND ($3::uuid IS NULL OR t.game_id = $3)
           AND ($4::timestamptz IS NULL OR (t.created_at, t.id) < ($4::timestamptz, $5::uuid))
         ORDER BY t.created_at DESC, t.id DESC
         LIMIT $6
       ),
       entry_counts AS (
         SELECT
           te.tournament_id,
           COUNT(*) FILTER (WHERE te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated'))::int AS registered_entry_count,
           COUNT(*) FILTER (WHERE te.status IN ('checked_in', 'seeded', 'active', 'eliminated'))::int AS checked_in_entry_count
         FROM tournament_entries te
         WHERE te.tournament_id IN (SELECT id FROM page)
         GROUP BY te.tournament_id
       ),
       contribution_sums AS (
         SELECT
           tpc.tournament_id,
           COALESCE(SUM(tpc.amount_minor) FILTER (WHERE tpc.status = 'approved'), 0)::int AS approved_prize_contribution_minor
         FROM tournament_prize_contributions tpc
         WHERE tpc.tournament_id IN (SELECT id FROM page)
         GROUP BY tpc.tournament_id
       )
       SELECT
         page.id,
         page.slug,
         page.title,
         page.description,
         page.game_id,
         page.ruleset_id,
         page.created_by_user_id,
         page.format,
         page.entry_type,
         page.fee_mode,
         page.scoring_mode,
         page.prize_distribution_mode,
         page.currency,
         page.entry_fee_amount_minor,
         page.sponsored_prize_pool_minor,
         page.guaranteed_prize_pool_minor,
         page.commission_bps,
         page.min_entries,
         page.max_entries,
         page.team_size_min,
         page.team_size_max,
         page.status,
         page.registration_opens_at,
         page.registration_closes_at,
         page.starts_at,
         page.ends_at,
         page.created_at,
         page.updated_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         creator_profile.username AS created_by_username,
         creator_profile.display_name AS created_by_display_name,
         COALESCE(entry_counts.registered_entry_count, 0)::int AS registered_entry_count,
         COALESCE(entry_counts.checked_in_entry_count, 0)::int AS checked_in_entry_count,
         COALESCE(contribution_sums.approved_prize_contribution_minor, 0)::int AS approved_prize_contribution_minor
       FROM page
       INNER JOIN games g ON g.id = page.game_id
       LEFT JOIN match_rulesets r ON r.id = page.ruleset_id
       LEFT JOIN player_profiles creator_profile
         ON creator_profile.user_id = page.created_by_user_id
        AND creator_profile.visibility = 'public'
       LEFT JOIN entry_counts ON entry_counts.tournament_id = page.id
       LEFT JOIN contribution_sums ON contribution_sums.tournament_id = page.id
       ORDER BY page.created_at DESC, page.id DESC`,
      [
        filters.status ?? null,
        filters.format ?? null,
        filters.gameId ?? null,
        cursor?.created_at ?? null,
        cursor?.id ?? null,
        limit + 1
      ]
    );

    const rows = result.rows.slice(0, limit);
    const nextRow = result.rows.length > limit ? rows.at(-1) : null;
    return { tournaments: rows, next_cursor: nextRow ? encodeTournamentCursor(nextRow) : null };
  },

  create: async (input: CreateTournamentInput, db: Queryable = dbPool): Promise<Tournament> => {
    const result = await db.query<Tournament>(
      `INSERT INTO tournaments (
         slug,
         title,
         description,
         game_id,
         ruleset_id,
         created_by_user_id,
         format,
         entry_type,
         fee_mode,
         scoring_mode,
         prize_distribution_mode,
         currency,
         entry_fee_amount_minor,
         sponsored_prize_pool_minor,
         guaranteed_prize_pool_minor,
         commission_bps,
         min_entries,
         max_entries,
         team_size_min,
         team_size_max,
         registration_opens_at,
         registration_closes_at,
         starts_at,
         ends_at,
         settings,
         metadata
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15, $16, $17, $18,
         $19, $20, $21, $22, $23, $24, $25::jsonb, $26::jsonb
       )
       RETURNING *`,
      [
        input.slug,
        input.title,
        input.description ?? null,
        input.gameId,
        input.rulesetId ?? null,
        input.createdByUserId,
        input.format,
        input.entryType,
        input.feeMode,
        input.scoringMode,
        input.prizeDistributionMode,
        input.currency,
        input.entryFeeAmountMinor,
        input.sponsoredPrizePoolMinor,
        input.guaranteedPrizePoolMinor,
        input.commissionBps,
        input.minEntries,
        input.maxEntries,
        input.teamSizeMin,
        input.teamSizeMax,
        input.registrationOpensAt ?? null,
        input.registrationClosesAt ?? null,
        input.startsAt ?? null,
        input.endsAt ?? null,
        JSON.stringify(input.settings ?? {}),
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament creation failed.");
    return row;
  },

  findByIdForUpdate: async (id: string, db: Queryable): Promise<Tournament | null> => {
    const result = await db.query<Tournament>("SELECT * FROM tournaments WHERE id = $1 FOR UPDATE", [id]);
    return result.rows[0] ?? null;
  },

  findById: async (id: string, db: Queryable = dbPool): Promise<Tournament | null> => {
    const result = await db.query<Tournament>("SELECT * FROM tournaments WHERE id = $1", [id]);
    return result.rows[0] ?? null;
  },

  findSummaryById: async (id: string, db: Queryable = dbPool): Promise<TournamentSummaryRow | null> => {
    const result = await db.query<TournamentSummaryRow>(
      `SELECT
         t.id,
         t.slug,
         t.title,
         t.description,
         t.game_id,
         t.ruleset_id,
         t.created_by_user_id,
         t.format,
         t.entry_type,
         t.fee_mode,
         t.scoring_mode,
         t.prize_distribution_mode,
         t.currency,
         t.entry_fee_amount_minor,
         t.sponsored_prize_pool_minor,
         t.guaranteed_prize_pool_minor,
         t.commission_bps,
         t.min_entries,
         t.max_entries,
         t.team_size_min,
         t.team_size_max,
         t.status,
         t.registration_opens_at,
         t.registration_closes_at,
         t.starts_at,
         t.ends_at,
         t.created_at,
         t.updated_at,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         creator_profile.username AS created_by_username,
         creator_profile.display_name AS created_by_display_name,
         (
           SELECT COUNT(*)::int
           FROM tournament_entries te
           WHERE te.tournament_id = t.id
             AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated')
         ) AS registered_entry_count,
         (
           SELECT COUNT(*)::int
           FROM tournament_entries te
           WHERE te.tournament_id = t.id
             AND te.status IN ('checked_in', 'seeded', 'active', 'eliminated')
         ) AS checked_in_entry_count,
         (
           SELECT COALESCE(SUM(tpc.amount_minor), 0)::int
           FROM tournament_prize_contributions tpc
           WHERE tpc.tournament_id = t.id
             AND tpc.status = 'approved'
         ) AS approved_prize_contribution_minor
       FROM tournaments t
       INNER JOIN games g ON g.id = t.game_id
       LEFT JOIN match_rulesets r ON r.id = t.ruleset_id
       LEFT JOIN player_profiles creator_profile
         ON creator_profile.user_id = t.created_by_user_id
        AND creator_profile.visibility = 'public'
       WHERE t.id = $1`,
      [id]
    );
    return result.rows[0] ?? null;
  },

  listEntries: async (tournamentId: string, db: Queryable = dbPool): Promise<Array<TournamentEntry & { captain_username: string | null; captain_display_name: string | null }>> => {
    const result = await db.query<TournamentEntry & { captain_username: string | null; captain_display_name: string | null }>(
      `SELECT te.*, pp.username AS captain_username, pp.display_name AS captain_display_name
       FROM tournament_entries te
       LEFT JOIN player_profiles pp ON pp.user_id = te.captain_user_id
       WHERE te.tournament_id = $1
       ORDER BY te.seed NULLS LAST, te.created_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listEntriesForUser: async (tournamentId: string, userId: string, db: Queryable = dbPool): Promise<Array<TournamentEntry & { captain_username: string | null; captain_display_name: string | null }>> => {
    const result = await db.query<TournamentEntry & { captain_username: string | null; captain_display_name: string | null }>(
      `SELECT DISTINCT te.*, pp.username AS captain_username, pp.display_name AS captain_display_name
       FROM tournament_entries te
       LEFT JOIN player_profiles pp ON pp.user_id = te.captain_user_id
       LEFT JOIN tournament_entry_members tem ON tem.entry_id = te.id
       WHERE te.tournament_id = $1
         AND (te.captain_user_id = $2 OR tem.user_id = $2)
       ORDER BY te.seed NULLS LAST, te.created_at ASC`,
      [tournamentId, userId]
    );
    return result.rows;
  },

  listEntryMembers: async (tournamentId: string, db: Queryable = dbPool): Promise<Array<TournamentEntryMember & { username: string | null; display_name: string | null; game_handle: string | null; game_account_status: string | null }>> => {
    const result = await db.query<TournamentEntryMember & { username: string | null; display_name: string | null; game_handle: string | null; game_account_status: string | null }>(
      `SELECT tem.*, pp.username, pp.display_name, uga.handle AS game_handle, uga.status AS game_account_status
       FROM tournament_entry_members tem
       LEFT JOIN player_profiles pp ON pp.user_id = tem.user_id
       LEFT JOIN user_game_accounts uga ON uga.id = tem.game_account_id
       WHERE tem.tournament_id = $1
       ORDER BY tem.joined_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listEntryMembersForEntries: async (tournamentId: string, entryIds: string[], db: Queryable = dbPool): Promise<Array<TournamentEntryMember & { username: string | null; display_name: string | null; game_handle: string | null; game_account_status: string | null }>> => {
    if (!entryIds.length) return [];
    const result = await db.query<TournamentEntryMember & { username: string | null; display_name: string | null; game_handle: string | null; game_account_status: string | null }>(
      `SELECT tem.*, pp.username, pp.display_name, uga.handle AS game_handle, uga.status AS game_account_status
       FROM tournament_entry_members tem
       LEFT JOIN player_profiles pp ON pp.user_id = tem.user_id
       LEFT JOIN user_game_accounts uga ON uga.id = tem.game_account_id
       WHERE tem.tournament_id = $1
         AND tem.entry_id = ANY($2::uuid[])
       ORDER BY tem.joined_at ASC`,
      [tournamentId, entryIds]
    );
    return result.rows;
  },

  listStages: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentStage[]> => {
    const result = await db.query<TournamentStage>(
      `SELECT * FROM tournament_stages WHERE tournament_id = $1 ORDER BY stage_order ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listStageSummaries: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentStageSummaryRow[]> => {
    const result = await db.query<TournamentStageSummaryRow>(
      `WITH round_counts AS (
         SELECT stage_id, COUNT(*)::int AS round_count
         FROM tournament_rounds
         WHERE tournament_id = $1
         GROUP BY stage_id
       ),
       match_counts AS (
         SELECT
           stage_id,
           COUNT(*)::int AS match_count,
           COUNT(*) FILTER (WHERE status IN ('completed', 'voided', 'cancelled'))::int AS completed_match_count
         FROM tournament_matches
         WHERE tournament_id = $1
         GROUP BY stage_id
       )
       SELECT
         ts.id,
         ts.tournament_id,
         ts.stage_order,
         ts.stage_type,
         ts.status,
         ts.name,
         ts.starts_at,
         ts.completed_at,
         ts.created_at,
         COALESCE(round_counts.round_count, 0)::int AS round_count,
         COALESCE(match_counts.match_count, 0)::int AS match_count,
         COALESCE(match_counts.completed_match_count, 0)::int AS completed_match_count
       FROM tournament_stages ts
       LEFT JOIN round_counts ON round_counts.stage_id = ts.id
       LEFT JOIN match_counts ON match_counts.stage_id = ts.id
       WHERE ts.tournament_id = $1
       ORDER BY ts.stage_order ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listRounds: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentRound[]> => {
    const result = await db.query<TournamentRound>(
      `SELECT * FROM tournament_rounds WHERE tournament_id = $1 ORDER BY round_number ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listMatches: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentMatch[]> => {
    const result = await db.query<TournamentMatch>(
      `SELECT * FROM tournament_matches WHERE tournament_id = $1 ORDER BY created_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listMatchSides: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentMatchSide[]> => {
    const result = await db.query<TournamentMatchSide>(
      `SELECT * FROM tournament_match_sides WHERE tournament_id = $1 ORDER BY created_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listMatchCheckIns: async (tournamentId: string, db: Queryable = dbPool): Promise<Array<Record<string, unknown>>> => {
    const result = await db.query<Record<string, unknown>>(
      `SELECT * FROM tournament_match_check_ins WHERE tournament_id = $1 ORDER BY checked_in_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listResultReviews: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentMatchResultReview[]> => {
    const result = await db.query<TournamentMatchResultReview>(
      `SELECT * FROM tournament_match_result_reviews WHERE tournament_id = $1 ORDER BY created_at DESC`,
      [tournamentId]
    );
    return result.rows;
  },

  listPrizeContributionsForTournament: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentPrizeContribution[]> => {
    const result = await db.query<TournamentPrizeContribution>(
      `SELECT * FROM tournament_prize_contributions WHERE tournament_id = $1 ORDER BY created_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  listPrizeAllocations: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentPrizeAllocation[]> => {
    const result = await db.query<TournamentPrizeAllocation>(
      `SELECT * FROM tournament_prize_allocations WHERE tournament_id = $1 ORDER BY rank NULLS LAST, created_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  getFundingSummary: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentFundingSummary> => {
    const result = await db.query<TournamentFundingSummary>(
      `SELECT
         (
           SELECT COUNT(*)::int
           FROM tournament_prize_contributions
           WHERE tournament_id = $1
         ) AS contribution_count,
         (
           SELECT COUNT(*)::int
           FROM tournament_prize_allocations
           WHERE tournament_id = $1
         ) AS allocation_count,
         (
           SELECT COALESCE(SUM(amount_minor), 0)::int
           FROM tournament_prize_contributions
           WHERE tournament_id = $1
             AND status = 'approved'
         ) AS approved_contribution_minor,
         (
           SELECT COALESCE(SUM(amount_minor), 0)::int
           FROM tournament_prize_allocations
           WHERE tournament_id = $1
             AND status IN ('planned', 'reserved')
         ) AS planned_allocation_minor,
         (
           SELECT COALESCE(SUM(amount_minor), 0)::int
           FROM tournament_prize_allocations
           WHERE tournament_id = $1
             AND status = 'paid'
         ) AS paid_allocation_minor`,
      [tournamentId]
    );
    return result.rows[0] ?? {
      contribution_count: 0,
      allocation_count: 0,
      approved_contribution_minor: 0,
      planned_allocation_minor: 0,
      paid_allocation_minor: 0
    };
  },

  upsertHost: async (
    input: {
      tournamentId: string;
      userId: string;
      role: TournamentHostRole;
      status?: TournamentHostStatus;
      permissions?: JsonRecord;
      invitedByUserId?: string;
      approvedByUserId?: string;
      notes?: string;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<TournamentHost> => {
    const result = await db.query<TournamentHost>(
      `INSERT INTO tournament_hosts (
         tournament_id,
         user_id,
         role,
         status,
         permissions,
         invited_by_user_id,
         approved_by_user_id,
         approved_at,
         notes,
         metadata
       )
       VALUES ($1, $2, $3, COALESCE($4::tournament_host_status, 'active'), $5::jsonb, $6, $7, NOW(), $8, $9::jsonb)
       ON CONFLICT (tournament_id, user_id, role)
       DO UPDATE SET
         status = EXCLUDED.status,
         permissions = EXCLUDED.permissions,
         approved_by_user_id = EXCLUDED.approved_by_user_id,
         approved_at = NOW(),
         notes = COALESCE(EXCLUDED.notes, tournament_hosts.notes),
         metadata = tournament_hosts.metadata || EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [
        input.tournamentId,
        input.userId,
        input.role,
        input.status ?? "active",
        JSON.stringify(input.permissions ?? {}),
        input.invitedByUserId ?? null,
        input.approvedByUserId ?? null,
        input.notes ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament host grant failed.");
    return row;
  },

  listHosts: async (
    tournamentId: string,
    db: Queryable = dbPool
  ): Promise<Array<TournamentHost & { username: string | null; display_name: string | null; email: string | null }>> => {
    const result = await db.query<TournamentHost & { username: string | null; display_name: string | null; email: string | null }>(
      `SELECT th.*, pp.username, pp.display_name, au.email
       FROM tournament_hosts th
       INNER JOIN app_users au ON au.id = th.user_id
       LEFT JOIN player_profiles pp ON pp.user_id = th.user_id
       WHERE th.tournament_id = $1
       ORDER BY th.created_at ASC`,
      [tournamentId]
    );
    return result.rows;
  },

  findActiveHostForUser: async (
    tournamentId: string,
    userId: string,
    db: Queryable = dbPool
  ): Promise<TournamentHost | null> => {
    const result = await db.query<TournamentHost>(
      `SELECT *
       FROM tournament_hosts
       WHERE tournament_id = $1
         AND user_id = $2
         AND status = 'active'
       ORDER BY created_at ASC
       LIMIT 1`,
      [tournamentId, userId]
    );
    return result.rows[0] ?? null;
  },

  updateHostEventFields: async (
    input: {
      id: string;
      title?: string;
      description?: string | null;
      registrationOpensAt?: Date | null;
      registrationClosesAt?: Date | null;
      startsAt?: Date | null;
      endsAt?: Date | null;
      settings?: JsonRecord;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<Tournament> => {
    const result = await db.query<Tournament>(
      `UPDATE tournaments
       SET title = COALESCE($2, title),
           description = COALESCE($3, description),
           registration_opens_at = COALESCE($4, registration_opens_at),
           registration_closes_at = COALESCE($5, registration_closes_at),
           starts_at = COALESCE($6, starts_at),
           ends_at = COALESCE($7, ends_at),
           settings = settings || COALESCE($8::jsonb, '{}'::jsonb),
           metadata = metadata || COALESCE($9::jsonb, '{}'::jsonb),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.title ?? null,
        input.description ?? null,
        input.registrationOpensAt ?? null,
        input.registrationClosesAt ?? null,
        input.startsAt ?? null,
        input.endsAt ?? null,
        input.settings ? JSON.stringify(input.settings) : null,
        input.metadata ? JSON.stringify(input.metadata) : null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament event update failed.");
    return row;
  },

  findEntryForUser: async (
    tournamentId: string,
    userId: string,
    db: Queryable = dbPool
  ): Promise<TournamentEntry | null> => {
    const result = await db.query<TournamentEntry>(
      `SELECT te.*
       FROM tournament_entries te
       INNER JOIN tournament_entry_members tem ON tem.entry_id = te.id
       WHERE te.tournament_id = $1
         AND tem.user_id = $2
         AND te.status NOT IN ('withdrawn', 'disqualified', 'refunded')
         AND tem.status = 'active'
       LIMIT 1`,
      [tournamentId, userId]
    );

    return result.rows[0] ?? null;
  },

  findEntryForCaptainForUpdate: async (
    tournamentId: string,
    userId: string,
    db: Queryable
  ): Promise<TournamentEntry | null> => {
    const result = await db.query<TournamentEntry>(
      `SELECT *
       FROM tournament_entries
       WHERE tournament_id = $1
         AND captain_user_id = $2
         AND status NOT IN ('withdrawn', 'disqualified', 'refunded')
       LIMIT 1
       FOR UPDATE`,
      [tournamentId, userId]
    );

    return result.rows[0] ?? null;
  },

  findEntryForUserForUpdate: async (
    tournamentId: string,
    userId: string,
    db: Queryable
  ): Promise<TournamentEntry | null> => {
    const result = await db.query<TournamentEntry>(
      `SELECT te.*
       FROM tournament_entries te
       INNER JOIN tournament_entry_members tem ON tem.entry_id = te.id
       WHERE te.tournament_id = $1
         AND tem.user_id = $2
         AND te.status NOT IN ('withdrawn', 'disqualified', 'refunded')
         AND tem.status = 'active'
       LIMIT 1
       FOR UPDATE OF te`,
      [tournamentId, userId]
    );

    return result.rows[0] ?? null;
  },

  countActiveEntries: async (tournamentId: string, db: Queryable = dbPool): Promise<number> => {
    const result = await db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM tournament_entries
       WHERE tournament_id = $1
         AND status IN ('registered', 'waitlisted', 'checked_in', 'seeded', 'active')`,
      [tournamentId]
    );

    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  },

  listApprovedBalanceFundedEntriesForUpdate: async (
    tournamentId: string,
    db: Queryable
  ): Promise<TournamentEntry[]> => {
    const result = await db.query<TournamentEntry>(
      `SELECT te.*
       FROM tournament_entries te
       INNER JOIN wallet_holds wh
         ON wh.source_type = 'tournament'
        AND wh.source_id = te.id
        AND wh.status = 'active'
       WHERE te.tournament_id = $1
         AND te.funding_status = 'approved'
         AND te.status NOT IN ('withdrawn', 'disqualified', 'refunded')
       ORDER BY te.created_at ASC
       FOR UPDATE OF te`,
      [tournamentId]
    );

    return result.rows;
  },

  createEntry: async (
    input: {
      tournamentId: string;
      captainUserId: string;
      communityClanId?: string;
      displayName: string;
      teamName?: string;
      status: TournamentEntry["status"];
      fundingStatus: TournamentEntry["funding_status"];
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<TournamentEntry> => {
    const result = await db.query<TournamentEntry>(
      `INSERT INTO tournament_entries (
         tournament_id,
         captain_user_id,
         community_clan_id,
         display_name,
         team_name,
         status,
         funding_status,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.captainUserId,
        input.communityClanId ?? null,
        input.displayName,
        input.teamName ?? null,
        input.status,
        input.fundingStatus,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament entry creation failed.");
    return row;
  },

  createEntryMember: async (
    input: {
      entryId: string;
      tournamentId: string;
      userId: string;
      gameAccountId?: string;
      memberRole: TournamentEntryMember["member_role"];
      status?: TournamentEntryMember["status"];
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<TournamentEntryMember> => {
    const result = await db.query<TournamentEntryMember>(
      `INSERT INTO tournament_entry_members (
         entry_id,
         tournament_id,
         user_id,
         game_account_id,
         member_role,
         status,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'active'::tournament_member_status), $7::jsonb)
       RETURNING *`,
      [
        input.entryId,
        input.tournamentId,
        input.userId,
        input.gameAccountId ?? null,
        input.memberRole,
        input.status ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament entry member creation failed.");
    return row;
  },

  createPrizeContribution: async (
    input: {
      tournamentId: string;
      source: TournamentPrizeSource;
      contributorUserId?: string;
      tournamentEntryId?: string;
      currency: string;
      amountMinor: number;
      externalReference?: string;
      proofUrl?: string;
      payoutRecipientName?: string;
      payoutBankName?: string;
      payoutAccountNumber?: string;
      payoutAccountNumberMasked?: string;
      payoutBankCode?: string;
      payoutNote?: string;
      notes?: string;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<TournamentPrizeContribution> => {
    const result = await db.query<TournamentPrizeContribution>(
      `INSERT INTO tournament_prize_contributions (
         tournament_id,
         source,
         status,
         contributor_user_id,
         tournament_entry_id,
         currency,
         amount_minor,
         external_reference,
         proof_url,
         payout_recipient_name,
         payout_bank_name,
         payout_account_number,
         payout_account_number_masked,
         payout_bank_code,
         payout_note,
         notes,
         metadata
       )
       VALUES ($1, $2, 'submitted', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.source,
        input.contributorUserId ?? null,
        input.tournamentEntryId ?? null,
        input.currency,
        input.amountMinor,
        input.externalReference ?? null,
        input.proofUrl ?? null,
        input.payoutRecipientName ?? null,
        input.payoutBankName ?? null,
        input.payoutAccountNumber ?? null,
        input.payoutAccountNumberMasked ?? null,
        input.payoutBankCode ?? null,
        input.payoutNote ?? null,
        input.notes ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament prize contribution creation failed.");
    return row;
  },

  findActiveEntryContributionForUpdate: async (
    input: { tournamentId: string; entryId: string },
    db: Queryable
  ): Promise<TournamentPrizeContribution | null> => {
    const result = await db.query<TournamentPrizeContribution>(
      `SELECT *
       FROM tournament_prize_contributions
       WHERE tournament_id = $1
         AND tournament_entry_id = $2
         AND source = 'participant_entries'
         AND status IN ('submitted', 'approved')
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [input.tournamentId, input.entryId]
    );
    return result.rows[0] ?? null;
  },

  listPrizeContributions: async (
    status?: TournamentContributionStatus,
    limit = 25,
    db: Queryable = dbPool
  ): Promise<Array<TournamentPrizeContribution & { tournament_title: string; entry_display_name: string | null }>> => {
    const result = await db.query<TournamentPrizeContribution & { tournament_title: string; entry_display_name: string | null }>(
      `SELECT tpc.*, t.title AS tournament_title, te.display_name AS entry_display_name
       FROM tournament_prize_contributions tpc
       INNER JOIN tournaments t ON t.id = tpc.tournament_id
       LEFT JOIN tournament_entries te ON te.id = tpc.tournament_entry_id
       WHERE ($1::tournament_contribution_status IS NULL OR tpc.status = $1)
       ORDER BY tpc.created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  findPrizeContributionForUpdate: async (
    id: string,
    db: Queryable
  ): Promise<TournamentPrizeContribution | null> => {
    const result = await db.query<TournamentPrizeContribution>(
      "SELECT * FROM tournament_prize_contributions WHERE id = $1 FOR UPDATE",
      [id]
    );
    return result.rows[0] ?? null;
  },

  updatePrizeContributionStatus: async (
    input: {
      id: string;
      status: TournamentContributionStatus;
      reviewedByUserId: string;
      notes?: string;
    },
    db: Queryable
  ): Promise<TournamentPrizeContribution> => {
    const result = await db.query<TournamentPrizeContribution>(
      `UPDATE tournament_prize_contributions
       SET status = $2,
           reviewed_by_user_id = $3,
           reviewed_at = NOW(),
           notes = COALESCE($4, notes),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.status, input.reviewedByUserId, input.notes ?? null]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament prize contribution update failed.");
    return row;
  },

  listApprovedPrizeContributionsForUpdate: async (
    tournamentId: string,
    db: Queryable
  ): Promise<TournamentPrizeContribution[]> => {
    const result = await db.query<TournamentPrizeContribution>(
      `SELECT *
       FROM tournament_prize_contributions
       WHERE tournament_id = $1
         AND status = 'approved'
       ORDER BY created_at ASC
       FOR UPDATE`,
      [tournamentId]
    );
    return result.rows;
  },

  findLatestApprovedEntryContributionForUpdate: async (
    input: { tournamentId: string; entryId: string; userId?: string | null },
    db: Queryable
  ): Promise<TournamentPrizeContribution | null> => {
    const result = await db.query<TournamentPrizeContribution>(
      `SELECT *
       FROM tournament_prize_contributions
       WHERE tournament_id = $1
         AND tournament_entry_id = $2
         AND status = 'approved'
         AND ($3::text IS NULL OR contributor_user_id = $3::text)
       ORDER BY reviewed_at DESC NULLS LAST, created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [input.tournamentId, input.entryId, input.userId ?? null]
    );
    return result.rows[0] ?? null;
  },

  listPrizeAllocationsForUpdate: async (
    tournamentId: string,
    db: Queryable
  ) => {
    const result = await db.query<
      {
        id: string;
        tournament_id: string;
        entry_id: string | null;
        rank: number | null;
        currency: string;
        amount_minor: number;
        status: TournamentPrizeStatus;
        reserved_by_user_id: string | null;
        reserved_at: string | null;
        paid_by_user_id: string | null;
        paid_at: string | null;
        external_reference: string | null;
        notes: string | null;
        metadata: JsonRecord;
        created_at: string;
        updated_at: string;
        entry_captain_user_id: string | null;
      }
    >(
      `SELECT tpa.*, te.captain_user_id AS entry_captain_user_id
       FROM tournament_prize_allocations tpa
       LEFT JOIN tournament_entries te ON te.id = tpa.entry_id
       WHERE tpa.tournament_id = $1
       ORDER BY tpa.rank NULLS LAST, tpa.amount_minor DESC
       FOR UPDATE OF tpa`,
      [tournamentId]
    );
    return result.rows;
  },

  createPrizeAllocation: async (
    input: {
      tournamentId: string;
      entryId?: string | null;
      rank: number;
      currency: string;
      amountMinor: number;
      status?: TournamentPrizeStatus;
      reservedByUserId?: string;
      notes?: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ) => {
    const result = await db.query(
      `INSERT INTO tournament_prize_allocations (
         tournament_id, entry_id, rank, currency, amount_minor, status, reserved_by_user_id, reserved_at, notes, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 IS NULL THEN NULL ELSE NOW() END, $8, $9::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.entryId ?? null,
        input.rank,
        input.currency,
        input.amountMinor,
        input.status ?? "planned",
        input.reservedByUserId ?? null,
        input.notes ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament prize allocation creation failed.");
    return row;
  },

  updatePrizeAllocationStatus: async (
    input: {
      id: string;
      status: TournamentPrizeStatus;
      actorUserId: string;
      externalReference?: string;
      notes?: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ) => {
    const result = await db.query(
      `UPDATE tournament_prize_allocations
       SET status = $2,
           reserved_by_user_id = CASE WHEN $2 IN ('reserved', 'queued') THEN COALESCE(reserved_by_user_id, $3) ELSE reserved_by_user_id END,
           reserved_at = CASE WHEN $2 IN ('reserved', 'queued') THEN COALESCE(reserved_at, NOW()) ELSE reserved_at END,
           paid_by_user_id = CASE WHEN $2 = 'paid' THEN $3 ELSE paid_by_user_id END,
           paid_at = CASE WHEN $2 = 'paid' THEN NOW() ELSE paid_at END,
           external_reference = COALESCE($4, external_reference),
           notes = COALESCE($5, notes),
           metadata = metadata || $6::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.status, input.actorUserId, input.externalReference ?? null, input.notes ?? null, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament prize allocation status update failed.");
    return row;
  },

  updateEntryFundingStatus: async (
    entryId: string,
    fundingStatus: TournamentEntry["funding_status"],
    db: Queryable
  ): Promise<TournamentEntry> => {
    const result = await db.query<TournamentEntry>(
      `UPDATE tournament_entries
       SET funding_status = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [entryId, fundingStatus]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament entry funding update failed.");
    return row;
  },

  updateEntryStatus: async (
    input: {
      entryId: string;
      status: TournamentEntry["status"];
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentEntry> => {
    const result = await db.query<TournamentEntry>(
      `UPDATE tournament_entries
       SET status = $2,
           metadata = metadata || $3::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.entryId, input.status, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament entry status update failed.");
    return row;
  },

  listSeedEligibleEntriesForUpdate: async (
    tournamentId: string,
    db: Queryable
  ): Promise<Array<TournamentEntry & { reputation_score: number; captain_username: string | null }>> => {
    const result = await db.query<TournamentEntry & { reputation_score: number; captain_username: string | null }>(
      `SELECT
         te.*,
         COALESCE(pp.reputation_score, 1000)::int AS reputation_score,
         pp.username AS captain_username
       FROM tournament_entries te
       LEFT JOIN player_profiles pp ON pp.user_id = te.captain_user_id
       WHERE te.tournament_id = $1
         AND te.status IN ('checked_in', 'seeded')
       ORDER BY te.created_at ASC
       FOR UPDATE OF te`,
      [tournamentId]
    );
    return result.rows;
  },

  listSeededEntriesForUpdate: async (
    tournamentId: string,
    db: Queryable
  ): Promise<Array<TournamentEntry & { seed: number }>> => {
    const result = await db.query<TournamentEntry & { seed: number }>(
      `SELECT *
       FROM tournament_entries
       WHERE tournament_id = $1
         AND status = 'seeded'
         AND seed IS NOT NULL
       ORDER BY seed ASC
       FOR UPDATE`,
      [tournamentId]
    );
    return result.rows;
  },

  countStages: async (tournamentId: string, db: Queryable = dbPool): Promise<number> => {
    const result = await db.query<{ count: string }>(
      "SELECT COUNT(*) AS count FROM tournament_stages WHERE tournament_id = $1",
      [tournamentId]
    );
    return Number.parseInt(result.rows[0]?.count ?? "0", 10);
  },

  deleteGeneratedStructure: async (tournamentId: string, db: Queryable): Promise<void> => {
    await db.query("DELETE FROM tournament_standings WHERE tournament_id = $1", [tournamentId]);
    await db.query("DELETE FROM tournament_stages WHERE tournament_id = $1", [tournamentId]);
  },

  createStage: async (
    input: {
      tournamentId: string;
      stageOrder: number;
      stageType: TournamentStageType;
      status?: TournamentStage["status"];
      name: string;
      settings?: JsonRecord;
      startsAt?: Date;
    },
    db: Queryable
  ): Promise<TournamentStage> => {
    const result = await db.query<TournamentStage>(
      `INSERT INTO tournament_stages (
         tournament_id,
         stage_order,
         stage_type,
         status,
         name,
         settings,
         starts_at
       )
       VALUES ($1, $2, $3, COALESCE($4, 'ready'::tournament_stage_status), $5, $6::jsonb, $7)
       RETURNING *`,
      [
        input.tournamentId,
        input.stageOrder,
        input.stageType,
        input.status ?? null,
        input.name,
        JSON.stringify(input.settings ?? {}),
        input.startsAt ?? null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament stage creation failed.");
    return row;
  },

  findStageForUpdate: async (
    stageId: string,
    db: Queryable
  ): Promise<TournamentStage | null> => {
    const result = await db.query<TournamentStage>("SELECT * FROM tournament_stages WHERE id = $1 FOR UPDATE", [stageId]);
    return result.rows[0] ?? null;
  },

  listStagesForTournamentForUpdate: async (
    tournamentId: string,
    db: Queryable
  ): Promise<TournamentStage[]> => {
    const result = await db.query<TournamentStage>(
      `SELECT *
       FROM tournament_stages
       WHERE tournament_id = $1
       ORDER BY stage_order ASC
       FOR UPDATE`,
      [tournamentId]
    );
    return result.rows;
  },

  createRound: async (
    input: {
      tournamentId: string;
      stageId: string;
      roundNumber: number;
      status?: TournamentRound["status"];
      name: string;
      bracketSide?: string;
      groupKey?: string;
      startsAt?: Date;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentRound> => {
    const result = await db.query<TournamentRound>(
      `INSERT INTO tournament_rounds (
         tournament_id,
         stage_id,
         round_number,
         status,
         name,
         bracket_side,
         group_key,
         starts_at,
         metadata
       )
       VALUES ($1, $2, $3, COALESCE($4, 'ready'::tournament_round_status), $5, $6, $7, $8, $9::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.stageId,
        input.roundNumber,
        input.status ?? null,
        input.name,
        input.bracketSide ?? null,
        input.groupKey ?? null,
        input.startsAt ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament round creation failed.");
    return row;
  },

  createMatch: async (
    input: {
      tournamentId: string;
      stageId: string;
      roundId: string;
      matchNumber: number;
      status?: TournamentMatch["status"];
      bracketPath?: string;
      scheduledAt?: Date;
      resultSummary?: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentMatch> => {
    const result = await db.query<TournamentMatch>(
      `INSERT INTO tournament_matches (
         tournament_id,
         stage_id,
         round_id,
         status,
         match_number,
         bracket_path,
         scheduled_at,
         result_summary,
         metadata
       )
       VALUES ($1, $2, $3, COALESCE($4, 'scheduled'::tournament_match_status), $5, $6, $7, $8, $9::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.stageId,
        input.roundId,
        input.status ?? null,
        input.matchNumber,
        input.bracketPath ?? null,
        input.scheduledAt ?? null,
        input.resultSummary ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament match creation failed.");
    return row;
  },

  createMatchSide: async (
    input: {
      tournamentId: string;
      matchId: string;
      entryId?: string;
      sideIndex: number;
      seed?: number;
      result?: TournamentMatchSide["result"];
      isWinner?: boolean;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentMatchSide> => {
    const result = await db.query<TournamentMatchSide>(
      `INSERT INTO tournament_match_sides (
         tournament_match_id,
         tournament_id,
         entry_id,
         side_index,
         seed,
         result,
         is_winner,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'pending'::tournament_side_result), COALESCE($7, FALSE), $8::jsonb)
       RETURNING *`,
      [
        input.matchId,
        input.tournamentId,
        input.entryId ?? null,
        input.sideIndex,
        input.seed ?? null,
        input.result ?? null,
        input.isWinner ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament match side creation failed.");
    return row;
  },

  createStanding: async (
    input: {
      tournamentId: string;
      stageId?: string;
      entryId: string;
      rank?: number;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentStanding> => {
    const result = await db.query<TournamentStanding>(
      `INSERT INTO tournament_standings (
         tournament_id,
         stage_id,
         entry_id,
         rank,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5::jsonb)
       ON CONFLICT (tournament_id, stage_id, entry_id)
       DO UPDATE SET rank = EXCLUDED.rank, metadata = EXCLUDED.metadata, updated_at = NOW()
       RETURNING *`,
      [input.tournamentId, input.stageId ?? null, input.entryId, input.rank ?? null, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament standing creation failed.");
    return row;
  },

  listMatchRoomLinkCandidatesForUpdate: async (
    input: {
      tournamentId: string;
      roundId?: string;
      matchId?: string;
    },
    db: Queryable
  ): Promise<TournamentMatchLinkCandidate[]> => {
    const result = await db.query<TournamentMatchLinkCandidate>(
      `SELECT
         tm.*,
         ts.name AS stage_name,
         tr.name AS round_name,
         tr.round_number,
         mr.room_code AS linked_room_code
       FROM tournament_matches tm
       INNER JOIN tournament_stages ts ON ts.id = tm.stage_id
       INNER JOIN tournament_rounds tr ON tr.id = tm.round_id
       LEFT JOIN match_rooms mr ON mr.id = tm.match_room_id
       WHERE tm.tournament_id = $1
         AND (
           (
             $3::uuid IS NOT NULL
             AND tm.id = $3
           )
           OR (
             $3::uuid IS NULL
             AND tm.match_room_id IS NULL
             AND tm.status = 'scheduled'
             AND ($2::uuid IS NULL OR tm.round_id = $2)
           )
         )
       ORDER BY ts.stage_order ASC, tr.round_number ASC, tm.match_number ASC
       FOR UPDATE OF tm`,
      [input.tournamentId, input.roundId ?? null, input.matchId ?? null]
    );
    return result.rows;
  },

  listMatchSidesWithEntries: async (
    matchId: string,
    db: Queryable
  ): Promise<TournamentMatchSideWithEntry[]> => {
    const result = await db.query<TournamentMatchSideWithEntry>(
      `SELECT
         tms.*,
         te.display_name AS entry_display_name,
         te.team_name AS entry_team_name,
         te.captain_user_id
       FROM tournament_match_sides tms
       LEFT JOIN tournament_entries te ON te.id = tms.entry_id
       WHERE tms.tournament_match_id = $1
       ORDER BY tms.side_index ASC`,
      [matchId]
    );
    return result.rows;
  },

  listRoundsForStageForUpdate: async (
    stageId: string,
    db: Queryable
  ): Promise<TournamentRound[]> => {
    const result = await db.query<TournamentRound>(
      `SELECT *
       FROM tournament_rounds
       WHERE stage_id = $1
       ORDER BY round_number ASC
       FOR UPDATE`,
      [stageId]
    );
    return result.rows;
  },

  listMatchesForRoundForUpdate: async (
    roundId: string,
    db: Queryable
  ): Promise<TournamentMatch[]> => {
    const result = await db.query<TournamentMatch>(
      `SELECT *
       FROM tournament_matches
       WHERE round_id = $1
       ORDER BY match_number ASC
       FOR UPDATE`,
      [roundId]
    );
    return result.rows;
  },

  updateRoundStatus: async (
    input: {
      id: string;
      status: TournamentRound["status"];
      completedAt?: Date;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentRound> => {
    const result = await db.query<TournamentRound>(
      `UPDATE tournament_rounds
       SET status = $2,
           completed_at = COALESCE($3, completed_at),
           metadata = metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.status, input.completedAt ?? null, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament round status update failed.");
    return row;
  },

  updateStageStatus: async (
    input: {
      id: string;
      status: TournamentStage["status"];
      completedAt?: Date;
      settings?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentStage> => {
    const result = await db.query<TournamentStage>(
      `UPDATE tournament_stages
       SET status = $2,
           completed_at = COALESCE($3, completed_at),
           settings = settings || $4::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.status, input.completedAt ?? null, JSON.stringify(input.settings ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament stage status update failed.");
    return row;
  },

  listStageMatchSidesWithEntries: async (
    input: {
      tournamentId: string;
      stageId: string;
    },
    db: Queryable
  ): Promise<TournamentMatchSideForStage[]> => {
    const result = await db.query<TournamentMatchSideForStage>(
      `SELECT
         tms.*,
         te.display_name AS entry_display_name,
         te.team_name AS entry_team_name,
         te.captain_user_id,
         tm.status AS tournament_match_status,
         tm.round_id,
         tr.round_number,
         tm.bracket_path
       FROM tournament_match_sides tms
       INNER JOIN tournament_matches tm ON tm.id = tms.tournament_match_id
       INNER JOIN tournament_rounds tr ON tr.id = tm.round_id
       LEFT JOIN tournament_entries te ON te.id = tms.entry_id
       WHERE tms.tournament_id = $1
         AND tm.stage_id = $2
       ORDER BY tr.round_number ASC, tm.match_number ASC, tms.side_index ASC`,
      [input.tournamentId, input.stageId]
    );
    return result.rows;
  },

  findMatchByRoomForUpdate: async (
    matchRoomId: string,
    db: Queryable
  ): Promise<TournamentMatch | null> => {
    const result = await db.query<TournamentMatch>(
      "SELECT * FROM tournament_matches WHERE match_room_id = $1 FOR UPDATE",
      [matchRoomId]
    );
    return result.rows[0] ?? null;
  },

  findMatchByIdForUpdate: async (
    matchId: string,
    db: Queryable
  ): Promise<TournamentMatch | null> => {
    const result = await db.query<TournamentMatch>("SELECT * FROM tournament_matches WHERE id = $1 FOR UPDATE", [matchId]);
    return result.rows[0] ?? null;
  },

  findMatchByBracketPathForUpdate: async (
    input: {
      tournamentId: string;
      bracketPath: string;
    },
    db: Queryable
  ): Promise<TournamentMatch | null> => {
    const result = await db.query<TournamentMatch>(
      `SELECT *
       FROM tournament_matches
       WHERE tournament_id = $1
         AND bracket_path = $2
       FOR UPDATE`,
      [input.tournamentId, input.bracketPath]
    );
    return result.rows[0] ?? null;
  },

  updateMatchStatus: async (
    input: {
      id: string;
      status: TournamentMatch["status"];
      resultSummary?: string;
      completedAt?: Date;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentMatch> => {
    const result = await db.query<TournamentMatch>(
      `UPDATE tournament_matches
       SET status = $2,
           result_summary = COALESCE($3, result_summary),
           completed_at = COALESCE($4, completed_at),
           metadata = metadata || $5::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.status,
        input.resultSummary ?? null,
        input.completedAt ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament match status update failed.");
    return row;
  },

  updateMatchSideResult: async (
    input: {
      id: string;
      result: TournamentMatchSide["result"];
      isWinner: boolean;
      score?: number;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentMatchSide> => {
    const result = await db.query<TournamentMatchSide>(
      `UPDATE tournament_match_sides
       SET result = $2,
           is_winner = $3,
           score = COALESCE($4, score),
           metadata = metadata || $5::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.result, input.isWinner, input.score ?? null, JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament match side update failed.");
    return row;
  },

  createMatchResultReview: async (
    input: {
      tournamentId: string;
      tournamentMatchId: string;
      matchRoomId?: string | null;
      resultClaimId?: string | null;
      decision: TournamentResultReviewDecision;
      winningEntryId?: string | null;
      penalizedEntryId?: string | null;
      actorUserId: string;
      scoreSummary?: string | null;
      note?: string | null;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentMatchResultReview> => {
    const result = await db.query<TournamentMatchResultReview>(
      `INSERT INTO tournament_match_result_reviews (
         tournament_id,
         tournament_match_id,
         match_room_id,
         result_claim_id,
         decision,
         winning_entry_id,
         penalized_entry_id,
         actor_user_id,
         score_summary,
         note,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.tournamentMatchId,
        input.matchRoomId ?? null,
        input.resultClaimId ?? null,
        input.decision,
        input.winningEntryId ?? null,
        input.penalizedEntryId ?? null,
        input.actorUserId,
        input.scoreSummary ?? null,
        input.note ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament match result review creation failed.");
    return row;
  },

  findTournamentSettlementForUpdate: async (tournamentId: string, db: Queryable): Promise<TournamentSettlement | null> => {
    const result = await db.query<TournamentSettlement>(
      "SELECT * FROM tournament_settlements WHERE tournament_id = $1 FOR UPDATE",
      [tournamentId]
    );
    return result.rows[0] ?? null;
  },

  findTournamentSettlementByIdForUpdate: async (settlementId: string, db: Queryable): Promise<TournamentSettlement | null> => {
    const result = await db.query<TournamentSettlement>(
      "SELECT * FROM tournament_settlements WHERE id = $1 FOR UPDATE",
      [settlementId]
    );
    return result.rows[0] ?? null;
  },

  updateTournamentSettlementStatus: async (
    settlementId: string,
    status: TournamentSettlement["status"],
    actorUserId: string,
    db: Queryable
  ): Promise<TournamentSettlement> => {
    const result = await db.query<TournamentSettlement>(
      `UPDATE tournament_settlements
       SET status = $2::tournament_settlement_status,
           completed_by_user_id = CASE WHEN $2::tournament_settlement_status = 'completed'::tournament_settlement_status THEN $3::text ELSE completed_by_user_id END,
           completed_at = CASE WHEN $2::tournament_settlement_status = 'completed'::tournament_settlement_status THEN NOW() ELSE completed_at END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [settlementId, status, actorUserId]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament settlement status update failed.");
    return row;
  },

  createTournamentSettlement: async (
    input: {
      tournamentId: string;
      currency: string;
      grossPoolMinor: number;
      commissionBps: number;
      commissionMinor: number;
      payoutPoolMinor: number;
      reservedByUserId: string;
      notes?: string;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentSettlement> => {
    const result = await db.query<TournamentSettlement>(
      `INSERT INTO tournament_settlements (
         tournament_id, currency, gross_pool_minor, commission_bps, commission_minor, payout_pool_minor,
         reserved_by_user_id, notes, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.currency,
        input.grossPoolMinor,
        input.commissionBps,
        input.commissionMinor,
        input.payoutPoolMinor,
        input.reservedByUserId,
        input.notes ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament settlement creation failed.");
    return row;
  },

  createTournamentPayout: async (
    input: {
      settlementId: string;
      tournamentId: string;
      prizeAllocationId?: string | null;
      entryId?: string | null;
      userId: string;
      currency: string;
      amountMinor: number;
      queuedByUserId: string;
      recipientName?: string | null;
      bankName?: string | null;
      accountNumber?: string | null;
      accountNumberMasked?: string | null;
      bankCode?: string | null;
      payoutNote?: string | null;
      instructionStatus: "ready" | "missing";
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentPayout> => {
    const result = await db.query<TournamentPayout>(
      `INSERT INTO tournament_payouts (
         settlement_id, tournament_id, prize_allocation_id, entry_id, user_id, currency, amount_minor, queued_by_user_id,
         recipient_name, bank_name, account_number, account_number_masked, bank_code, payout_note, instruction_status, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)
       RETURNING *`,
      [
        input.settlementId,
        input.tournamentId,
        input.prizeAllocationId ?? null,
        input.entryId ?? null,
        input.userId,
        input.currency,
        input.amountMinor,
        input.queuedByUserId,
        input.recipientName ?? null,
        input.bankName ?? null,
        input.accountNumber ?? null,
        input.accountNumberMasked ?? null,
        input.bankCode ?? null,
        input.payoutNote ?? null,
        input.instructionStatus,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament payout creation failed.");
    return row;
  },

  createTournamentRefund: async (
    input: {
      tournamentId: string;
      contributionId?: string | null;
      entryId?: string | null;
      userId: string;
      currency: string;
      amountMinor: number;
      reason: string;
      queuedByUserId: string;
      recipientName?: string | null;
      bankName?: string | null;
      accountNumber?: string | null;
      accountNumberMasked?: string | null;
      bankCode?: string | null;
      payoutNote?: string | null;
      instructionStatus: "ready" | "missing";
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentRefund> => {
    const result = await db.query<TournamentRefund>(
      `INSERT INTO tournament_refunds (
         tournament_id, contribution_id, entry_id, user_id, currency, amount_minor, reason, queued_by_user_id,
         recipient_name, bank_name, account_number, account_number_masked, bank_code, payout_note, instruction_status, metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.contributionId ?? null,
        input.entryId ?? null,
        input.userId,
        input.currency,
        input.amountMinor,
        input.reason,
        input.queuedByUserId,
        input.recipientName ?? null,
        input.bankName ?? null,
        input.accountNumber ?? null,
        input.accountNumberMasked ?? null,
        input.bankCode ?? null,
        input.payoutNote ?? null,
        input.instructionStatus,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament refund creation failed.");
    return row;
  },

  findTournamentPayoutForUpdate: async (payoutId: string, db: Queryable): Promise<TournamentPayout | null> => {
    const result = await db.query<TournamentPayout>(
      "SELECT * FROM tournament_payouts WHERE id = $1 FOR UPDATE",
      [payoutId]
    );
    return result.rows[0] ?? null;
  },

  updateTournamentPayoutStatus: async (
    payoutId: string,
    status: TournamentPayout["status"],
    actorUserId: string,
    payoutReference: string | undefined,
    completionProofUrl: string | undefined,
    db: Queryable
  ): Promise<TournamentPayout> => {
    const result = await db.query<TournamentPayout>(
      `UPDATE tournament_payouts
       SET status = $2::tournament_payout_status,
           completed_by_user_id = CASE WHEN $2::tournament_payout_status = 'completed'::tournament_payout_status THEN $3::text ELSE completed_by_user_id END,
           completed_at = CASE WHEN $2::tournament_payout_status = 'completed'::tournament_payout_status THEN NOW() ELSE completed_at END,
           payout_reference = COALESCE($4::text, payout_reference),
           completion_proof_url = COALESCE($5::text, completion_proof_url),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [payoutId, status, actorUserId, payoutReference ?? null, completionProofUrl ?? null]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament payout status update failed.");
    return row;
  },

  updateTournamentPayoutInstructions: async (
    input: {
      payoutId: string;
      recipientName: string;
      bankName: string;
      accountNumber: string;
      accountNumberMasked: string;
      bankCode?: string | null;
      payoutNote?: string | null;
    },
    db: Queryable
  ): Promise<TournamentPayout> => {
    const result = await db.query<TournamentPayout>(
      `UPDATE tournament_payouts
       SET recipient_name = $2,
           bank_name = $3,
           account_number = $4,
           account_number_masked = $5,
           bank_code = $6,
           payout_note = $7,
           instruction_status = 'ready',
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.payoutId,
        input.recipientName,
        input.bankName,
        input.accountNumber,
        input.accountNumberMasked,
        input.bankCode ?? null,
        input.payoutNote ?? null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament payout instruction update failed.");
    return row;
  },

  listTournamentPayouts: async (
    status?: TournamentPayout["status"],
    limit = 25,
    db: Queryable = dbPool
  ): Promise<Array<TournamentPayout & {
    tournament_title?: string | null;
    entry_display_name?: string | null;
    username?: string | null;
    display_name?: string | null;
    primary_game_handle?: string | null;
    primary_game_external_uid?: string | null;
    settlement_status?: TournamentSettlement["status"] | null;
  }>> => {
    const result = await db.query<
      TournamentPayout & {
        tournament_title?: string | null;
        entry_display_name?: string | null;
        username?: string | null;
        display_name?: string | null;
        primary_game_handle?: string | null;
        primary_game_external_uid?: string | null;
        settlement_status?: TournamentSettlement["status"] | null;
      }
    >(
      `SELECT
         tp.*,
         ts.status AS settlement_status,
         t.title AS tournament_title,
         te.display_name AS entry_display_name,
         prof.username,
         prof.display_name,
         ga.handle AS primary_game_handle,
         ga.external_uid AS primary_game_external_uid
       FROM tournament_payouts tp
       JOIN tournaments t ON t.id = tp.tournament_id
       LEFT JOIN tournament_settlements ts ON ts.id = tp.settlement_id
       LEFT JOIN tournament_entries te ON te.id = tp.entry_id
       LEFT JOIN player_profiles prof ON prof.user_id = tp.user_id
       LEFT JOIN LATERAL (
         SELECT handle, external_uid
         FROM user_game_accounts
         WHERE user_id = tp.user_id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       WHERE ($1::tournament_payout_status IS NULL OR tp.status = $1)
       ORDER BY tp.created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  findTournamentRefundForUpdate: async (refundId: string, db: Queryable): Promise<TournamentRefund | null> => {
    const result = await db.query<TournamentRefund>(
      "SELECT * FROM tournament_refunds WHERE id = $1 FOR UPDATE",
      [refundId]
    );
    return result.rows[0] ?? null;
  },

  updateTournamentRefundStatus: async (
    refundId: string,
    status: TournamentRefund["status"],
    actorUserId: string,
    refundReference: string | undefined,
    completionProofUrl: string | undefined,
    db: Queryable
  ): Promise<TournamentRefund> => {
    const result = await db.query<TournamentRefund>(
      `UPDATE tournament_refunds
       SET status = $2::tournament_refund_status,
           completed_by_user_id = CASE WHEN $2::tournament_refund_status = 'completed'::tournament_refund_status THEN $3::text ELSE completed_by_user_id END,
           completed_at = CASE WHEN $2::tournament_refund_status = 'completed'::tournament_refund_status THEN NOW() ELSE completed_at END,
           refund_reference = COALESCE($4::text, refund_reference),
           completion_proof_url = COALESCE($5::text, completion_proof_url),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [refundId, status, actorUserId, refundReference ?? null, completionProofUrl ?? null]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament refund status update failed.");
    return row;
  },

  updateTournamentRefundInstructions: async (
    input: {
      refundId: string;
      recipientName: string;
      bankName: string;
      accountNumber: string;
      accountNumberMasked: string;
      bankCode?: string | null;
      payoutNote?: string | null;
    },
    db: Queryable
  ): Promise<TournamentRefund> => {
    const result = await db.query<TournamentRefund>(
      `UPDATE tournament_refunds
       SET recipient_name = $2,
           bank_name = $3,
           account_number = $4,
           account_number_masked = $5,
           bank_code = $6,
           payout_note = $7,
           instruction_status = 'ready',
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.refundId,
        input.recipientName,
        input.bankName,
        input.accountNumber,
        input.accountNumberMasked,
        input.bankCode ?? null,
        input.payoutNote ?? null
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament refund instruction update failed.");
    return row;
  },

  listTournamentRefunds: async (
    status?: TournamentRefund["status"],
    limit = 25,
    db: Queryable = dbPool
  ): Promise<Array<TournamentRefund & {
    tournament_title?: string | null;
    entry_display_name?: string | null;
    username?: string | null;
    display_name?: string | null;
    primary_game_handle?: string | null;
    primary_game_external_uid?: string | null;
  }>> => {
    const result = await db.query<
      TournamentRefund & {
        tournament_title?: string | null;
        entry_display_name?: string | null;
        username?: string | null;
        display_name?: string | null;
        primary_game_handle?: string | null;
        primary_game_external_uid?: string | null;
      }
    >(
      `SELECT
         tr.*,
         t.title AS tournament_title,
         te.display_name AS entry_display_name,
         prof.username,
         prof.display_name,
         ga.handle AS primary_game_handle,
         ga.external_uid AS primary_game_external_uid
       FROM tournament_refunds tr
       JOIN tournaments t ON t.id = tr.tournament_id
       LEFT JOIN tournament_entries te ON te.id = tr.entry_id
       LEFT JOIN player_profiles prof ON prof.user_id = tr.user_id
       LEFT JOIN LATERAL (
         SELECT handle, external_uid
         FROM user_game_accounts
         WHERE user_id = tr.user_id
           AND is_primary = TRUE
           AND status <> 'disabled'
         ORDER BY created_at DESC
         LIMIT 1
       ) ga ON TRUE
       WHERE ($1::tournament_refund_status IS NULL OR tr.status = $1)
       ORDER BY tr.created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  listTournamentSettlements: async (
    status?: TournamentSettlement["status"],
    limit = 25,
    db: Queryable = dbPool
  ): Promise<Array<TournamentSettlement & { tournament_title?: string | null }>> => {
    const result = await db.query<TournamentSettlement & { tournament_title?: string | null }>(
      `SELECT ts.*, t.title AS tournament_title
       FROM tournament_settlements ts
       JOIN tournaments t ON t.id = ts.tournament_id
       WHERE ($1::tournament_settlement_status IS NULL OR ts.status = $1)
       ORDER BY ts.created_at DESC
       LIMIT $2`,
      [status ?? null, limit]
    );
    return result.rows;
  },

  assignEntryToMatchSide: async (
    input: {
      matchId: string;
      sideIndex: number;
      entryId: string;
      seed?: number;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentMatchSide> => {
    const result = await db.query<TournamentMatchSide>(
      `UPDATE tournament_match_sides
       SET entry_id = $3,
           seed = $4,
           result = 'pending',
           is_winner = FALSE,
           metadata = metadata || $5::jsonb,
           updated_at = NOW()
       WHERE tournament_match_id = $1
         AND side_index = $2
       RETURNING *`,
      [
        input.matchId,
        input.sideIndex,
        input.entryId,
        input.seed ?? null,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament match side assignment failed.");
    return row;
  },

  updateStandingRecord: async (
    input: {
      tournamentId: string;
      stageId: string;
      entryId: string;
      winsDelta?: number;
      lossesDelta?: number;
      drawsDelta?: number;
      pointsDelta?: number;
      tiebreakers?: JsonRecord;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentStanding> => {
    const result = await db.query<TournamentStanding>(
      `INSERT INTO tournament_standings (
         tournament_id,
         stage_id,
         entry_id,
         wins,
         losses,
         draws,
         points,
         tiebreakers,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)
       ON CONFLICT (tournament_id, stage_id, entry_id)
       DO UPDATE SET
         wins = tournament_standings.wins + EXCLUDED.wins,
         losses = tournament_standings.losses + EXCLUDED.losses,
         draws = tournament_standings.draws + EXCLUDED.draws,
         points = tournament_standings.points + EXCLUDED.points,
         tiebreakers = tournament_standings.tiebreakers || EXCLUDED.tiebreakers,
         metadata = tournament_standings.metadata || EXCLUDED.metadata,
         updated_at = NOW()
       RETURNING *`,
      [
        input.tournamentId,
        input.stageId,
        input.entryId,
        input.winsDelta ?? 0,
        input.lossesDelta ?? 0,
        input.drawsDelta ?? 0,
        input.pointsDelta ?? 0,
        JSON.stringify(input.tiebreakers ?? {}),
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament standing update failed.");
    return row;
  },

  listStageStandingsForUpdate: async (
    input: {
      tournamentId: string;
      stageId: string;
    },
    db: Queryable
  ): Promise<TournamentStanding[]> => {
    const result = await db.query<TournamentStanding>(
      `SELECT *
       FROM tournament_standings
       WHERE tournament_id = $1
         AND stage_id = $2
       ORDER BY points DESC, wins DESC, losses ASC, rank ASC NULLS LAST
       FOR UPDATE`,
      [input.tournamentId, input.stageId]
    );
    return result.rows;
  },

  listTournamentStandings: async (tournamentId: string, db: Queryable = dbPool, limit?: number): Promise<TournamentStanding[]> => {
    const safeLimit = limit ? Math.min(Math.max(limit, 1), 100) : null;
    const result = await db.query<TournamentStanding>(
      `SELECT *
       FROM tournament_standings
       WHERE tournament_id = $1
       ORDER BY rank NULLS LAST, points DESC, wins DESC, losses ASC
       LIMIT COALESCE($2::int, 2147483647)`,
      [tournamentId, safeLimit]
    );
    return result.rows;
  },

  listTournamentStandingsForUpdate: async (tournamentId: string, db: Queryable): Promise<TournamentStanding[]> => {
    const result = await db.query<TournamentStanding>(
      `SELECT *
       FROM tournament_standings
       WHERE tournament_id = $1
       ORDER BY rank NULLS LAST, points DESC, wins DESC, losses ASC
       FOR UPDATE`,
      [tournamentId]
    );
    return result.rows;
  },

  updateStandingRankAndTiebreakers: async (
    input: {
      id: string;
      rank: number;
      tiebreakers?: JsonRecord;
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentStanding> => {
    const result = await db.query<TournamentStanding>(
      `UPDATE tournament_standings
       SET rank = $2,
           tiebreakers = tiebreakers || $3::jsonb,
           metadata = metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.rank, JSON.stringify(input.tiebreakers ?? {}), JSON.stringify(input.metadata ?? {})]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament standing rank update failed.");
    return row;
  },

  linkMatchRoom: async (
    input: {
      tournamentMatchId: string;
      matchRoomId: string;
      status: TournamentMatch["status"];
      metadata?: JsonRecord;
    },
    db: Queryable
  ): Promise<TournamentMatch> => {
    const result = await db.query<TournamentMatch>(
      `UPDATE tournament_matches
       SET match_room_id = $2,
           status = $3,
           metadata = metadata || $4::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.tournamentMatchId,
        input.matchRoomId,
        input.status,
        JSON.stringify(input.metadata ?? {})
      ]
    );
    const row = result.rows[0];
    if (!row) throw new Error("Tournament match room link failed.");
    return row;
  },

  clearEntrySeeds: async (tournamentId: string, db: Queryable): Promise<void> => {
    await db.query(
      `UPDATE tournament_entries
       SET seed = NULL,
           updated_at = NOW()
       WHERE tournament_id = $1
         AND seed IS NOT NULL`,
      [tournamentId]
    );
  },

  assignEntrySeeds: async (
    seeds: Array<{ entryId: string; seed: number }>,
    db: Queryable
  ): Promise<TournamentEntry[]> => {
    const rows: TournamentEntry[] = [];
    for (const item of seeds) {
      const result = await db.query<TournamentEntry>(
        `UPDATE tournament_entries
         SET seed = $2,
             status = 'seeded',
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [item.entryId, item.seed]
      );
      const row = result.rows[0];
      if (!row) throw new Error("Tournament seed assignment failed.");
      rows.push(row);
    }
    return rows;
  },

  findEntryByIdForUpdate: async (
    entryId: string,
    db: Queryable
  ): Promise<TournamentEntry | null> => {
    const result = await db.query<TournamentEntry>("SELECT * FROM tournament_entries WHERE id = $1 FOR UPDATE", [entryId]);
    return result.rows[0] ?? null;
  },

  checkInEntry: async (
    entryId: string,
    db: Queryable
  ): Promise<TournamentEntry> => {
    const result = await db.query<TournamentEntry>(
      `UPDATE tournament_entries
       SET status = 'checked_in',
           checked_in_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [entryId]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament check-in failed.");
    return row;
  },

  findDetailById: async (id: string, db: Queryable = dbPool): Promise<TournamentDetail | null> => {
    const result = await db.query<TournamentDetail>(
      `SELECT
         t.*,
         g.slug AS game_slug,
         g.name AS game_name,
         r.slug AS ruleset_slug,
         creator_profile.username AS created_by_username,
         creator_profile.display_name AS created_by_display_name,
         (
           SELECT COUNT(*)::int
           FROM tournament_entries te
           WHERE te.tournament_id = t.id
             AND te.status IN ('registered', 'checked_in', 'seeded', 'active', 'eliminated')
         ) AS registered_entry_count,
         (
           SELECT COUNT(*)::int
           FROM tournament_entries te
           WHERE te.tournament_id = t.id
             AND te.status IN ('checked_in', 'seeded', 'active', 'eliminated')
         ) AS checked_in_entry_count,
         (
           SELECT COALESCE(SUM(tpc.amount_minor), 0)::int
           FROM tournament_prize_contributions tpc
           WHERE tpc.tournament_id = t.id
             AND tpc.status = 'approved'
         )
         AS approved_prize_contribution_minor,
         COALESCE(
           (
             SELECT jsonb_agg(
               jsonb_build_object(
                 'id', te.id,
                 'tournament_id', te.tournament_id,
                 'captain_user_id', te.captain_user_id,
                 'display_name', te.display_name,
                 'team_name', te.team_name,
                 'status', te.status,
                 'funding_status', te.funding_status,
                 'seed', te.seed,
                 'checked_in_at', te.checked_in_at,
                 'created_at', te.created_at,
                 'updated_at', te.updated_at,
                 'captain_username', pp.username,
                 'captain_display_name', pp.display_name
               )
               ORDER BY te.seed NULLS LAST, te.created_at ASC
             )
             FROM tournament_entries te
             LEFT JOIN player_profiles pp ON pp.user_id = te.captain_user_id
             WHERE te.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS entries,
         COALESCE(
           (
             SELECT jsonb_agg(
               jsonb_build_object(
                 'id', tem.id,
                 'entry_id', tem.entry_id,
                 'tournament_id', tem.tournament_id,
                 'user_id', tem.user_id,
                 'game_account_id', tem.game_account_id,
                 'member_role', tem.member_role,
                 'status', tem.status,
                 'joined_at', tem.joined_at,
                 'removed_at', tem.removed_at,
                 'username', pp.username,
                 'display_name', pp.display_name,
                 'game_handle', uga.handle,
                 'game_account_status', uga.status
               )
               ORDER BY tem.joined_at ASC
             )
             FROM tournament_entry_members tem
             LEFT JOIN player_profiles pp ON pp.user_id = tem.user_id
             LEFT JOIN user_game_accounts uga ON uga.id = tem.game_account_id
             WHERE tem.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS entry_members,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(ts) ORDER BY ts.stage_order ASC)
             FROM tournament_stages ts
             WHERE ts.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS stages,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tr) ORDER BY tr.round_number ASC)
             FROM tournament_rounds tr
             WHERE tr.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS rounds,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tm) ORDER BY tm.created_at ASC)
             FROM tournament_matches tm
             WHERE tm.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS matches,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tms) ORDER BY tms.created_at ASC)
             FROM tournament_match_sides tms
             WHERE tms.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS match_sides,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tmci) ORDER BY tmci.checked_in_at ASC)
             FROM tournament_match_check_ins tmci
             WHERE tmci.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS match_check_ins,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tmrr) ORDER BY tmrr.created_at DESC)
             FROM tournament_match_result_reviews tmrr
             WHERE tmrr.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS result_reviews,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tst) ORDER BY tst.rank NULLS LAST, tst.points DESC, tst.wins DESC, tst.losses ASC)
             FROM tournament_standings tst
             WHERE tst.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS standings,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tpa) ORDER BY tpa.rank NULLS LAST, tpa.created_at ASC)
             FROM tournament_prize_allocations tpa
             WHERE tpa.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS prize_allocations,
         COALESCE(
           (
             SELECT jsonb_agg(to_jsonb(tpc2) ORDER BY tpc2.created_at ASC)
             FROM tournament_prize_contributions tpc2
             WHERE tpc2.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS prize_contributions,
         COALESCE(
           (
             SELECT jsonb_agg(
               jsonb_build_object(
                 'id', th.id,
                 'tournament_id', th.tournament_id,
                 'user_id', th.user_id,
                 'role', th.role,
                 'status', th.status,
                 'permissions', th.permissions,
                 'invited_by_user_id', th.invited_by_user_id,
                 'approved_by_user_id', th.approved_by_user_id,
                 'approved_at', th.approved_at,
                 'notes', th.notes,
                 'metadata', th.metadata,
                 'created_at', th.created_at,
                 'updated_at', th.updated_at,
                 'username', pp.username,
                 'display_name', pp.display_name,
                 'email', au.email
               )
               ORDER BY th.created_at ASC
             )
             FROM tournament_hosts th
             INNER JOIN app_users au ON au.id = th.user_id
             LEFT JOIN player_profiles pp ON pp.user_id = th.user_id
             WHERE th.tournament_id = t.id
           ),
           '[]'::jsonb
         ) AS hosts
       FROM tournaments t
       INNER JOIN games g ON g.id = t.game_id
       LEFT JOIN match_rulesets r ON r.id = t.ruleset_id
       LEFT JOIN player_profiles creator_profile
         ON creator_profile.user_id = t.created_by_user_id
        AND creator_profile.visibility = 'public'
       WHERE t.id = $1`,
      [id]
    );

    return result.rows[0] ?? null;
  },

  updateStatus: async (id: string, toStatus: TournamentStatus, db: Queryable): Promise<Tournament> => {
    const result = await db.query<Tournament>(
      `UPDATE tournaments
       SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, toStatus]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament status update failed.");
    return row;
  },

  createStateEvent: async (
    input: {
      tournamentId: string;
      fromStatus: TournamentStatus | null;
      toStatus: TournamentStatus;
      actorUserId?: string;
      reason: string;
      metadata?: JsonRecord;
    },
    db: Queryable = dbPool
  ): Promise<TournamentStateEvent> => {
    const result = await db.query<TournamentStateEvent>(
      `INSERT INTO tournament_state_events (
         tournament_id,
         from_status,
         to_status,
         actor_user_id,
         reason,
         metadata
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [
        input.tournamentId,
        input.fromStatus,
        input.toStatus,
        input.actorUserId ?? null,
        input.reason,
        JSON.stringify(input.metadata ?? {})
      ]
    );

    const row = result.rows[0];
    if (!row) throw new Error("Tournament state event creation failed.");
    return row;
  },

  listRecentStateEvents: async (tournamentId: string, limit = 12, db: Queryable = dbPool): Promise<TournamentStateEvent[]> => {
    const safeLimit = Math.min(Math.max(limit, 1), 50);
    const result = await db.query<TournamentStateEvent>(
      `SELECT *
       FROM tournament_state_events
       WHERE tournament_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [tournamentId, safeLimit]
    );
    return [...result.rows].reverse();
  },

  listStateEvents: async (tournamentId: string, db: Queryable = dbPool): Promise<TournamentStateEvent[]> => {
    const result = await db.query<TournamentStateEvent>(
      "SELECT * FROM tournament_state_events WHERE tournament_id = $1 ORDER BY created_at ASC",
      [tournamentId]
    );
    return result.rows;
  }
};
