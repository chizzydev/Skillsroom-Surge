-- Tournament Engine format expansion for broad gaming competitions.

ALTER TYPE tournament_format ADD VALUE IF NOT EXISTS 'group_stage_playoffs';
ALTER TYPE tournament_format ADD VALUE IF NOT EXISTS 'free_for_all';
ALTER TYPE tournament_format ADD VALUE IF NOT EXISTS 'leaderboard';
ALTER TYPE tournament_format ADD VALUE IF NOT EXISTS 'race';
ALTER TYPE tournament_format ADD VALUE IF NOT EXISTS 'time_trial';
ALTER TYPE tournament_format ADD VALUE IF NOT EXISTS 'grand_prix';
ALTER TYPE tournament_fee_mode ADD VALUE IF NOT EXISTS 'hybrid';
ALTER TYPE tournament_stage_type ADD VALUE IF NOT EXISTS 'race';
ALTER TYPE tournament_stage_type ADD VALUE IF NOT EXISTS 'leaderboard';
