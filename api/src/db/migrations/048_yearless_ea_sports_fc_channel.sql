DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM games WHERE slug = 'ea-sports-fc') THEN
    UPDATE games
    SET slug = 'ea-sports-fc',
        name = 'EA SPORTS FC',
        updated_at = NOW()
    WHERE slug = 'ea-sports-fc-25';
  ELSE
    UPDATE games
    SET name = 'EA SPORTS FC',
        updated_at = NOW()
    WHERE slug IN ('ea-sports-fc', 'ea-sports-fc-25');
  END IF;
END $$;

UPDATE match_rulesets mr
SET slug = 'ea-sports-fc-head-to-head-starter',
    title = 'EA SPORTS FC Head-to-Head Starter',
    summary = 'Console and PC head-to-head starter flow for current EA SPORTS FC seasons with screenshot-backed score review.',
    updated_at = NOW()
FROM games g
WHERE mr.game_id = g.id
  AND g.slug = 'ea-sports-fc'
  AND mr.slug = 'ea-sports-fc-25-head-to-head-starter';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM chat_channels WHERE slug = 'game_ea-sports-fc') THEN
    UPDATE chat_channels
    SET slug = 'game_ea-sports-fc',
        title = 'EA SPORTS FC',
        description = 'One community channel for EA SPORTS FC players across current seasons.',
        metadata = metadata || jsonb_build_object('game_slug', 'ea-sports-fc', 'yearless_channel', true),
        updated_at = NOW()
    WHERE slug = 'game_ea-sports-fc-25';
  ELSE
    UPDATE chat_channels
    SET title = 'EA SPORTS FC',
        description = 'One community channel for EA SPORTS FC players across current seasons.',
        metadata = metadata || jsonb_build_object('game_slug', 'ea-sports-fc', 'yearless_channel', true),
        updated_at = NOW()
    WHERE slug IN ('game_ea-sports-fc', 'game_ea-sports-fc-25');
  END IF;
END $$;
