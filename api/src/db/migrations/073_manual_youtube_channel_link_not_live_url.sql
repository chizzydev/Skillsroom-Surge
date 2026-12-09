UPDATE streaming_connected_accounts
SET live_stream_url = NULL,
    live_embed_url = NULL,
    metadata = metadata || jsonb_build_object('manual_youtube_channel_link', true),
    updated_at = NOW()
WHERE provider = 'youtube'
  AND status = 'manual'
  AND live_stream_url = channel_url;
