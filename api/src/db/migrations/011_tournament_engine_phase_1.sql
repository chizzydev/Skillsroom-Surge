-- Tournament Engine Phase 1: first-class tournament domain schema.

DO $$ BEGIN
  CREATE TYPE tournament_format AS ENUM (
    'single_elimination',
    'double_elimination',
    'round_robin',
    'swiss',
    'league',
    'season'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_status AS ENUM (
    'draft',
    'published',
    'registration_open',
    'registration_locked',
    'seeding',
    'in_progress',
    'awaiting_results',
    'under_review',
    'disputed',
    'settlement_pending',
    'completed',
    'cancelled',
    'voided'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_entry_type AS ENUM ('solo', 'team');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_fee_mode AS ENUM ('free', 'paid', 'sponsored');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_entry_status AS ENUM (
    'draft',
    'registered',
    'waitlisted',
    'checked_in',
    'seeded',
    'active',
    'eliminated',
    'withdrawn',
    'disqualified',
    'refunded'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_member_role AS ENUM ('captain', 'member', 'substitute');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_member_status AS ENUM ('invited', 'active', 'removed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_stage_type AS ENUM (
    'bracket',
    'group',
    'swiss',
    'league',
    'finals'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_stage_status AS ENUM ('draft', 'ready', 'in_progress', 'completed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_round_status AS ENUM ('draft', 'ready', 'in_progress', 'completed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_match_status AS ENUM (
    'scheduled',
    'room_open',
    'awaiting_funding',
    'active',
    'awaiting_results',
    'under_review',
    'completed',
    'cancelled',
    'voided'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_side_result AS ENUM (
    'pending',
    'won',
    'lost',
    'draw',
    'bye',
    'forfeit',
    'no_show',
    'disqualified'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE tournament_prize_status AS ENUM ('planned', 'reserved', 'queued', 'paid', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS tournaments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  game_id UUID NOT NULL REFERENCES games(id),
  ruleset_id UUID REFERENCES match_rulesets(id),
  created_by_user_id TEXT NOT NULL REFERENCES app_users(id),
  format tournament_format NOT NULL,
  entry_type tournament_entry_type NOT NULL DEFAULT 'solo',
  fee_mode tournament_fee_mode NOT NULL DEFAULT 'free',
  status tournament_status NOT NULL DEFAULT 'draft',
  currency TEXT NOT NULL DEFAULT 'NGN',
  entry_fee_amount_minor INTEGER NOT NULL DEFAULT 0 CHECK (entry_fee_amount_minor >= 0),
  sponsored_prize_pool_minor INTEGER NOT NULL DEFAULT 0 CHECK (sponsored_prize_pool_minor >= 0),
  guaranteed_prize_pool_minor INTEGER NOT NULL DEFAULT 0 CHECK (guaranteed_prize_pool_minor >= 0),
  commission_bps INTEGER NOT NULL DEFAULT 1000 CHECK (commission_bps >= 0 AND commission_bps <= 3000),
  min_entries INTEGER NOT NULL DEFAULT 2 CHECK (min_entries >= 2),
  max_entries INTEGER NOT NULL CHECK (max_entries >= 2),
  team_size_min INTEGER NOT NULL DEFAULT 1 CHECK (team_size_min >= 1),
  team_size_max INTEGER NOT NULL DEFAULT 1 CHECK (team_size_max >= 1),
  registration_opens_at TIMESTAMPTZ,
  registration_closes_at TIMESTAMPTZ,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tournament_team_size_check CHECK (team_size_max >= team_size_min),
  CONSTRAINT tournament_team_entry_check CHECK (
    (entry_type = 'solo' AND team_size_min = 1 AND team_size_max = 1)
    OR (entry_type = 'team' AND team_size_max >= 2)
  ),
  CONSTRAINT tournament_fee_policy_check CHECK (
    (fee_mode = 'free' AND entry_fee_amount_minor = 0)
    OR (fee_mode IN ('paid', 'sponsored'))
  ),
  CONSTRAINT tournament_registration_window_check CHECK (
    registration_opens_at IS NULL
    OR registration_closes_at IS NULL
    OR registration_closes_at >= registration_opens_at
  )
);

CREATE INDEX IF NOT EXISTS idx_tournaments_status_starts
  ON tournaments(status, starts_at NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournaments_game_status
  ON tournaments(game_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS tournament_state_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  from_status tournament_status,
  to_status tournament_status NOT NULL,
  actor_user_id TEXT REFERENCES app_users(id),
  reason TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournament_state_events_tournament
  ON tournament_state_events(tournament_id, created_at ASC);

CREATE TABLE IF NOT EXISTS tournament_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  captain_user_id TEXT NOT NULL REFERENCES app_users(id),
  display_name TEXT NOT NULL,
  team_name TEXT,
  status tournament_entry_status NOT NULL DEFAULT 'registered',
  funding_status funding_status NOT NULL DEFAULT 'not_required',
  seed INTEGER CHECK (seed IS NULL OR seed > 0),
  checked_in_at TIMESTAMPTZ,
  disqualified_by_user_id TEXT REFERENCES app_users(id),
  disqualified_at TIMESTAMPTZ,
  disqualification_reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_entries_seed_unique
  ON tournament_entries(tournament_id, seed)
  WHERE seed IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_entries_solo_captain_unique
  ON tournament_entries(tournament_id, captain_user_id);

CREATE INDEX IF NOT EXISTS idx_tournament_entries_status
  ON tournament_entries(tournament_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS tournament_entry_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id UUID NOT NULL REFERENCES tournament_entries(id) ON DELETE CASCADE,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  game_account_id UUID REFERENCES user_game_accounts(id) ON DELETE SET NULL,
  member_role tournament_member_role NOT NULL DEFAULT 'member',
  status tournament_member_status NOT NULL DEFAULT 'active',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (entry_id, user_id),
  UNIQUE (tournament_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_entry_members_user
  ON tournament_entry_members(user_id, joined_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_entry_single_captain
  ON tournament_entry_members(entry_id)
  WHERE member_role = 'captain' AND status = 'active';

CREATE TABLE IF NOT EXISTS tournament_stages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage_order INTEGER NOT NULL CHECK (stage_order > 0),
  stage_type tournament_stage_type NOT NULL,
  status tournament_stage_status NOT NULL DEFAULT 'draft',
  name TEXT NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  starts_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, stage_order)
);

CREATE INDEX IF NOT EXISTS idx_tournament_stages_tournament
  ON tournament_stages(tournament_id, stage_order ASC);

CREATE TABLE IF NOT EXISTS tournament_rounds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage_id UUID NOT NULL REFERENCES tournament_stages(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL CHECK (round_number > 0),
  status tournament_round_status NOT NULL DEFAULT 'draft',
  name TEXT NOT NULL,
  bracket_side TEXT,
  group_key TEXT,
  starts_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournament_rounds_stage
  ON tournament_rounds(stage_id, round_number ASC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_rounds_unique_position
  ON tournament_rounds(stage_id, round_number, COALESCE(bracket_side, ''), COALESCE(group_key, ''));

CREATE TABLE IF NOT EXISTS tournament_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage_id UUID NOT NULL REFERENCES tournament_stages(id) ON DELETE CASCADE,
  round_id UUID NOT NULL REFERENCES tournament_rounds(id) ON DELETE CASCADE,
  match_room_id UUID REFERENCES match_rooms(id) ON DELETE SET NULL,
  status tournament_match_status NOT NULL DEFAULT 'scheduled',
  match_number INTEGER NOT NULL CHECK (match_number > 0),
  bracket_path TEXT,
  scheduled_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  result_summary TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (round_id, match_number),
  UNIQUE (match_room_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_matches_status
  ON tournament_matches(tournament_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournament_matches_room
  ON tournament_matches(match_room_id)
  WHERE match_room_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS tournament_match_sides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_match_id UUID NOT NULL REFERENCES tournament_matches(id) ON DELETE CASCADE,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
  side_index INTEGER NOT NULL CHECK (side_index > 0),
  seed INTEGER CHECK (seed IS NULL OR seed > 0),
  score NUMERIC(10, 2),
  result tournament_side_result NOT NULL DEFAULT 'pending',
  is_winner BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_match_id, side_index),
  UNIQUE (tournament_match_id, entry_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_match_sides_entry
  ON tournament_match_sides(entry_id, created_at DESC)
  WHERE entry_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_match_single_winner
  ON tournament_match_sides(tournament_match_id)
  WHERE is_winner = TRUE;

CREATE TABLE IF NOT EXISTS tournament_standings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage_id UUID REFERENCES tournament_stages(id) ON DELETE CASCADE,
  entry_id UUID NOT NULL REFERENCES tournament_entries(id) ON DELETE CASCADE,
  rank INTEGER CHECK (rank IS NULL OR rank > 0),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  draws INTEGER NOT NULL DEFAULT 0 CHECK (draws >= 0),
  points NUMERIC(10, 2) NOT NULL DEFAULT 0,
  tiebreakers JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, stage_id, entry_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_standings_rank
  ON tournament_standings(tournament_id, stage_id, rank NULLS LAST, points DESC);

CREATE TABLE IF NOT EXISTS tournament_prize_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  entry_id UUID REFERENCES tournament_entries(id) ON DELETE SET NULL,
  rank INTEGER CHECK (rank IS NULL OR rank > 0),
  currency TEXT NOT NULL DEFAULT 'NGN',
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  status tournament_prize_status NOT NULL DEFAULT 'planned',
  reserved_by_user_id TEXT REFERENCES app_users(id),
  reserved_at TIMESTAMPTZ,
  paid_by_user_id TEXT REFERENCES app_users(id),
  paid_at TIMESTAMPTZ,
  external_reference TEXT,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tournament_prizes_status
  ON tournament_prize_allocations(tournament_id, status, rank NULLS LAST);
