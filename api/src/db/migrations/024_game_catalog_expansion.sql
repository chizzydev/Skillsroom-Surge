ALTER TABLE games
  ADD COLUMN IF NOT EXISTS catalog_order INTEGER NOT NULL DEFAULT 1000;

CREATE INDEX IF NOT EXISTS idx_games_active_catalog_order
  ON games(status, catalog_order ASC, name ASC);
