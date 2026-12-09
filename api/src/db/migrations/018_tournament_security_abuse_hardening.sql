DROP INDEX IF EXISTS idx_tournament_entries_solo_captain_unique;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_entries_active_captain_unique
  ON tournament_entries(tournament_id, captain_user_id)
  WHERE status NOT IN ('withdrawn', 'disqualified', 'refunded');

ALTER TABLE tournament_entry_members
  DROP CONSTRAINT IF EXISTS tournament_entry_members_tournament_id_user_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_entry_members_active_user_unique
  ON tournament_entry_members(tournament_id, user_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_entry_active_funding_unique
  ON tournament_prize_contributions(tournament_id, tournament_entry_id)
  WHERE source = 'participant_entries'
    AND status IN ('submitted', 'approved')
    AND tournament_entry_id IS NOT NULL;
