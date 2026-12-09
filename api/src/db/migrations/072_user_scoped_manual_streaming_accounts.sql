UPDATE streaming_connected_accounts
SET provider_account_id = 'manual:' || user_id || ':' || substring(provider_account_id FROM 8),
    metadata = metadata || jsonb_build_object('manual_identity_scope', 'user'),
    updated_at = NOW()
WHERE status = 'manual'
  AND provider_account_id LIKE 'manual:%'
  AND provider_account_id NOT LIKE 'manual:' || user_id || ':%';
