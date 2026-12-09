INSERT INTO chat_channels (
  slug,
  channel_type,
  visibility,
  status,
  title,
  description,
  game_id,
  metadata
)
SELECT
  'game_' || regexp_replace(g.slug, '[^a-z0-9_-]+', '_', 'g') AS slug,
  'game'::chat_channel_type,
  'public'::chat_channel_visibility,
  'active'::chat_channel_status,
  g.name,
  'Community channel for ' || g.name || ' players.',
  g.id,
  jsonb_build_object('seeded', true, 'source', 'active_game_catalog', 'game_slug', g.slug)
FROM games g
WHERE g.status = 'active'
ON CONFLICT (slug) DO UPDATE
  SET game_id = EXCLUDED.game_id,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      visibility = CASE WHEN chat_channels.visibility = 'private' THEN chat_channels.visibility ELSE EXCLUDED.visibility END,
      status = CASE WHEN chat_channels.status = 'archived' THEN chat_channels.status ELSE EXCLUDED.status END,
      metadata = chat_channels.metadata || EXCLUDED.metadata,
      updated_at = NOW();
