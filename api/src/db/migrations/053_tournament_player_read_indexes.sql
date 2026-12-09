CREATE INDEX IF NOT EXISTS idx_tournament_rounds_tournament_order
  ON tournament_rounds(tournament_id, stage_id, round_number ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_matches_tournament_created
  ON tournament_matches(tournament_id, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_match_sides_tournament_created
  ON tournament_match_sides(tournament_id, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_match_check_ins_tournament_checked
  ON tournament_match_check_ins(tournament_id, checked_in_at ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_prize_contributions_tournament_created
  ON tournament_prize_contributions(tournament_id, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_prize_allocations_tournament_rank_created
  ON tournament_prize_allocations(tournament_id, rank NULLS LAST, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_tournament_state_events_tournament_recent
  ON tournament_state_events(tournament_id, created_at DESC, id DESC);
