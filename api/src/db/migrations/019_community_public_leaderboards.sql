-- Community + Virality C2: public leaderboard filters and campus identity.

ALTER TABLE player_profiles
  ADD COLUMN IF NOT EXISTS campus TEXT;

CREATE INDEX IF NOT EXISTS idx_player_profiles_public_location_rank
  ON player_profiles(visibility, region, city, campus, reputation_score DESC, wins DESC, completed_matches DESC);

CREATE INDEX IF NOT EXISTS idx_user_game_accounts_leaderboard_game
  ON user_game_accounts(game_id, user_id, is_primary, status);

CREATE INDEX IF NOT EXISTS idx_tournament_entries_captain_status
  ON tournament_entries(captain_user_id, status, tournament_id);
