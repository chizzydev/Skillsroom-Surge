INSERT INTO chat_channels (
  slug,
  channel_type,
  visibility,
  status,
  title,
  description,
  metadata
)
VALUES (
  'feedback',
  'group',
  'public',
  'active',
  'Feedback',
  'Share product ideas, bug reports, and suggestions for Skillsroom.',
  '{"seeded": true, "source": "product_feedback_channel", "purpose": "product_feedback"}'::jsonb
)
ON CONFLICT (slug) DO UPDATE
  SET channel_type = EXCLUDED.channel_type,
      visibility = CASE WHEN chat_channels.visibility = 'private' THEN chat_channels.visibility ELSE EXCLUDED.visibility END,
      status = CASE WHEN chat_channels.status = 'archived' THEN chat_channels.status ELSE EXCLUDED.status END,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      metadata = chat_channels.metadata || EXCLUDED.metadata,
      updated_at = NOW();
