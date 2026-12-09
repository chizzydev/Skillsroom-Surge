-- Add wallet ledger entry types used when approved winnings are moved into
-- Skillsroom Balance. Kept as a separate migration so existing dev databases
-- that already ran 045 can be upgraded safely.

ALTER TYPE wallet_ledger_entry_type ADD VALUE IF NOT EXISTS 'match_winnings_credited';
ALTER TYPE wallet_ledger_entry_type ADD VALUE IF NOT EXISTS 'tournament_winnings_credited';
